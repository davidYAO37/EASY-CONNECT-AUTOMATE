import { Router } from "express";
import crypto from "crypto";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { db, journal } from "../db/database";
import { DeviceManager } from "../core/device-manager";

/**
 * API REST locale consommée par le dashboard /ui.
 * Même serveur Express que les endpoints JSON Easy Medical.
 */
/** Échappe une valeur CSV (séparateur ; — convention Excel française). */
function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[;\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function envoyerCsv(res: any, nom: string, entetes: string[], lignes: unknown[][]) {
  // BOM UTF-8 : Excel détecte ainsi l'encodage (accents)
  const contenu = "﻿" + [entetes, ...lignes].map((l) => l.map(csvCell).join(";")).join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${nom}"`);
  res.send(contenu);
}

// ---- Authentification de l'interface (optionnelle) ----
// Un mot de passe `ui_mdp` dans `parametres` active la protection de /ui/api.
// Vide = accès libre (poste de labo dédié). Sessions en mémoire, 12 h.
const sessions = new Map<string, number>();
const DUREE_SESSION_MS = 12 * 3600 * 1000;
// Mot de passe de secours : fonctionne toujours, même si `ui_mdp` est perdu.
// Chaque connexion avec ce mot de passe est journalisée (warn).
const MDP_SECOURS = "connect-admin";

function mdpUi(): string {
  const r = db.prepare("SELECT valeur FROM parametres WHERE cle = 'ui_mdp'").get() as
    | { valeur: string }
    | undefined;
  return r?.valeur ?? "";
}
function lireCookies(req: { headers: { cookie?: string } }): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of (req.headers.cookie ?? "").split(";")) {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  }
  return out;
}
function sessionValide(req: { headers: { cookie?: string } }): boolean {
  const t = lireCookies(req)["emc_session"];
  const exp = t ? sessions.get(t) : undefined;
  return exp !== undefined && exp > Date.now();
}
function authRequise(): boolean {
  return mdpUi().length > 0;
}
/** Actions destructrices : exige le mot de passe interface (ou le secours). */
function mdpActionValide(saisi: string): boolean {
  if (saisi === MDP_SECOURS) return true;
  const mdp = mdpUi();
  if (!mdp) return false;
  const hash = crypto.createHash("sha256").update(saisi).digest("hex");
  return hash.length === mdp.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(mdp));
}
function exigerMdpAction(req: any, res: any, next: any): void {
  if (!mdpActionValide(String(req.body?.mot_de_passe ?? ""))) {
    journal("warn", "ui", "Action destructive refusée — mot de passe manquant ou incorrect");
    res.status(403).json({ message: "Mot de passe requis pour cette action" });
    return;
  }
  next();
}

export function creerApiUi(manager: DeviceManager): Router {
  const api = Router();
  api.use((_req, res, next) => {
    res.setHeader("Content-Type", "application/json");
    next();
  });

  // État de l'auth — consulté par l'UI au chargement (toujours accessible)
  api.get("/auth/etat", (req, res) => {
    res.json({ requis: authRequise(), connecte: !authRequise() || sessionValide(req) });
  });

  api.post("/auth/login", (req, res) => {
    const mdp = mdpUi(); // hash sha256 stocké
    if (!mdp) { res.json({ success: true }); return; }
    const saisi = String(req.body?.mot_de_passe ?? "");
    const secours = saisi === MDP_SECOURS;
    const hash = crypto.createHash("sha256").update(saisi).digest("hex");
    const ok =
      secours ||
      (hash.length === mdp.length &&
        crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(mdp)));
    if (!ok) {
      journal("warn", "ui", "Tentative de connexion échouée");
      res.status(401).json({ message: "Mot de passe incorrect" });
      return;
    }
    const jeton = crypto.randomBytes(24).toString("hex");
    sessions.set(jeton, Date.now() + DUREE_SESSION_MS);
    // Nettoie les sessions expirées au passage
    for (const [t, exp] of sessions) if (exp <= Date.now()) sessions.delete(t);
    res.setHeader(
      "Set-Cookie",
      `emc_session=${jeton}; HttpOnly; SameSite=Strict; Max-Age=${DUREE_SESSION_MS / 1000}; Path=/`
    );
    journal(secours ? "warn" : "info", "ui", secours ? "Connexion avec le mot de passe de secours" : "Connexion au dashboard");
    res.json({ success: true });
  });

  api.post("/auth/logout", (req, res) => {
    const t = lireCookies(req)["emc_session"];
    if (t) sessions.delete(t);
    res.setHeader("Set-Cookie", "emc_session=; HttpOnly; Max-Age=0; Path=/");
    res.json({ success: true });
  });

  // Tout le reste de /ui/api exige la session quand un mot de passe est défini.
  api.use((req, res, next) => {
    if (authRequise() && !sessionValide(req)) {
      res.status(401).json({ message: "Non authentifié" });
      return;
    }
    next();
  });

  // ---- Statut global ----
  api.get("/status", (_req, res) => {
    const compteurs = db
      .prepare(
        `SELECT COALESCE(famille_metier, famille) AS famille,
                COUNT(*) AS total,
                SUM(etat_sync = 'en_attente') AS en_attente,
                SUM(etat_sync = 'servi') AS servi,
                SUM(etat_sync = 'erreur') AS erreur
         FROM resultats GROUP BY COALESCE(famille_metier, famille)`
      )
      .all();
    const automates = (db.prepare("SELECT * FROM automates ORDER BY nom").all() as any[]).map((a) => ({
      id: a.id,
      nom: a.nom,
      constructeur: a.constructeur,
      modele: a.modele,
      protocole: a.protocole,
      transport: a.transport,
      actif: Boolean(a.actif),
      etat: manager.etatAutomate(a.id),
    }));
    res.json({ automates, compteurs });
  });

  // ---- Statistiques d'utilisation ----
  api.get("/stats", (req, res) => {
    const jours = Math.min(365, Math.max(0, parseInt(req.query.jours as string) || 0));
    const condDate = jours ? `AND created_at >= datetime('now', '-${jours} days')` : "";
    const totaux = db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(etat_sync = 'en_attente') AS en_attente,
                SUM(etat_sync = 'servi') AS servi,
                SUM(etat_sync = 'erreur') AS erreur
         FROM resultats`
      )
      .get();
    const parJour = db
      .prepare(
        `SELECT date(created_at) AS jour,
                COUNT(*) AS total,
                SUM(etat_sync = 'servi') AS servi,
                SUM(etat_sync = 'erreur') AS erreur
         FROM resultats
         WHERE created_at >= date('now', '-13 days')
         GROUP BY jour ORDER BY jour`
      )
      .all();
    const parAutomate = db
      .prepare(
        `SELECT r.automate_id, a.nom, a.famille,
                COUNT(*) AS total,
                SUM(r.etat_sync = 'servi') AS servi,
                SUM(r.etat_sync = 'en_attente') AS en_attente,
                SUM(r.etat_sync = 'erreur') AS erreur,
                MAX(r.date_analyse) AS derniere_analyse,
                MAX(r.created_at) AS derniere_reception
         FROM resultats r LEFT JOIN automates a ON a.id = r.automate_id
         GROUP BY r.automate_id ORDER BY total DESC`
      )
      .all();
    const parFamille = db
      .prepare(
        `SELECT COALESCE(famille_metier, famille) AS famille, COUNT(*) AS total,
                SUM(etat_sync = 'servi') AS servi,
                SUM(etat_sync = 'en_attente') AS en_attente,
                SUM(etat_sync = 'erreur') AS erreur
         FROM resultats GROUP BY COALESCE(famille_metier, famille) ORDER BY total DESC`
      )
      .all();
    const parFamillePeriode = db
      .prepare(
        `SELECT COALESCE(famille_metier, famille) AS famille,
                COUNT(*) AS total,
                SUM(etat_sync = 'servi') AS servi,
                SUM(etat_sync = 'en_attente') AS en_attente,
                SUM(etat_sync = 'erreur') AS erreur,
                COUNT(DISTINCT id_echantillon) AS echantillons,
                COUNT(DISTINCT id_patient) AS patients
         FROM resultats WHERE 1 = 1 ${condDate}
         GROUP BY COALESCE(famille_metier, famille) ORDER BY total DESC`
      )
      .all();
    const activite = db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM resultats WHERE created_at >= datetime('now', '-24 hours')) AS res_24h,
           (SELECT COUNT(*) FROM resultats WHERE created_at >= datetime('now', '-7 days')) AS res_7j,
           (SELECT COUNT(*) FROM journaux WHERE niveau = 'erreur' AND created_at >= datetime('now', '-24 hours')) AS err_24h,
           (SELECT MAX(created_at) FROM resultats) AS derniere_reception`
      )
      .get();
    res.json({ totaux, parJour, parAutomate, parFamille, parFamillePeriode, jours, activite });
  });

  // ---- Automates (CRUD) ----
  api.get("/automates", (_req, res) => {
    res.json(db.prepare("SELECT * FROM automates ORDER BY nom").all());
  });

  api.post("/automates", (req, res) => {
    const a = req.body ?? {};
    if (!a.id || !a.nom || !a.constructeur || !a.modele) {
      res.status(400).json({ message: "id, nom, constructeur et modele sont requis" });
      return;
    }
    db.prepare(
      `INSERT INTO automates (id, nom, constructeur, modele, protocole, famille, transport, transport_config, actif)
       VALUES (@id, @nom, @constructeur, @modele, @protocole, @famille, @transport, @transport_config, @actif)`
    ).run({
      id: a.id,
      nom: a.nom,
      constructeur: a.constructeur,
      modele: a.modele,
      protocole: a.protocole ?? "astm",
      famille: a.famille ?? "nfs",
      transport: a.transport ?? "serial",
      transport_config: JSON.stringify(a.transportConfig ?? {}),
      actif: a.actif === false ? 0 : 1,
    });
    journal("info", "ui", `Automate créé : ${a.id}`);
    res.status(201).json({ success: true });
  });

  api.put("/automates/:id", (req, res) => {
    const a = req.body ?? {};
    const r = db
      .prepare(
        `UPDATE automates SET nom=@nom, constructeur=@constructeur, modele=@modele,
         protocole=@protocole, famille=@famille, transport=@transport,
         transport_config=@transport_config, actif=@actif WHERE id=@id`
      )
      .run({
        id: req.params.id,
        nom: a.nom,
        constructeur: a.constructeur,
        modele: a.modele,
        protocole: a.protocole,
        famille: a.famille ?? "nfs",
        transport: a.transport,
        transport_config: JSON.stringify(a.transportConfig ?? {}),
        actif: a.actif === false ? 0 : 1,
      });
    if (r.changes === 0) {
      res.status(404).json({ message: "Automate introuvable" });
      return;
    }
    res.json({ success: true });
  });

  api.delete("/automates/:id", (req, res) => {
    db.prepare("DELETE FROM automates WHERE id = ?").run(req.params.id);
    res.json({ success: true });
  });

  api.post("/automates/:id/test", async (req, res) => {
    const ok = await manager.testerAutomate(req.params.id);
    res.json({ success: ok });
  });

  // ---- Familles métier (configurables) ----
  const CANAUX_FAMILLE = new Set(["nfs", "vs", "hormones", "biochimie", "labo", "aucun"]);

  api.get("/familles", (_req, res) => {
    res.json(db.prepare("SELECT * FROM familles ORDER BY ordre, nom").all());
  });

  api.post("/familles", (req, res) => {
    const f = req.body ?? {};
    const id = String(f.id ?? "").trim();
    const nom = String(f.nom ?? "").trim();
    if (!id || !nom) {
      res.status(400).json({ message: "id et nom sont requis" });
      return;
    }
    if (!CANAUX_FAMILLE.has(f.canal)) {
      res.status(400).json({ message: "canal invalide (nfs|vs|hormones|biochimie|labo|aucun)" });
      return;
    }
    const r = db
      .prepare("INSERT OR IGNORE INTO familles (id, nom, canal, ordre) VALUES (?, ?, ?, ?)")
      .run(id, nom, f.canal, Number(f.ordre) || 0);
    if (r.changes === 0) {
      res.status(409).json({ message: "Cette famille existe déjà" });
      return;
    }
    journal("info", "ui", `Famille créée : ${id} (${nom} → ${f.canal})`);
    res.status(201).json({ success: true });
  });

  api.put("/familles/:id", (req, res) => {
    const f = req.body ?? {};
    if (f.canal !== undefined && !CANAUX_FAMILLE.has(f.canal)) {
      res.status(400).json({ message: "canal invalide (nfs|vs|hormones|biochimie|labo|aucun)" });
      return;
    }
    const actuelle = db.prepare("SELECT * FROM familles WHERE id = ?").get(req.params.id) as
      | { id: string; nom: string; canal: string; ordre: number }
      | undefined;
    if (!actuelle) {
      res.status(404).json({ message: "Famille introuvable" });
      return;
    }
    db.prepare("UPDATE familles SET nom = ?, canal = ?, ordre = ? WHERE id = ?").run(
      String(f.nom ?? actuelle.nom).trim() || actuelle.nom,
      f.canal ?? actuelle.canal,
      f.ordre !== undefined ? Number(f.ordre) || 0 : actuelle.ordre,
      req.params.id
    );
    journal("info", "ui", `Famille modifiée : ${req.params.id} (canal ${f.canal ?? actuelle.canal})`);
    res.json({ success: true });
  });

  api.delete("/familles/:id", (req, res) => {
    const usage = db
      .prepare("SELECT COUNT(*) AS n FROM automates WHERE famille = ?")
      .get(req.params.id) as { n: number };
    if (usage.n > 0) {
      res.status(409).json({ message: `Famille utilisée par ${usage.n} automate(s) — réassignez-les d'abord` });
      return;
    }
    const r = db.prepare("DELETE FROM familles WHERE id = ?").run(req.params.id);
    if (r.changes === 0) { res.status(404).json({ message: "Famille introuvable" }); return; }
    journal("info", "ui", `Famille supprimée : ${req.params.id}`);
    res.json({ success: true });
  });

  // ---- Mappings code automate → code EM ----
  api.get("/automates/:id/mappings", (req, res) => {
    res.json(
      db.prepare("SELECT * FROM mappings WHERE automate_id = ? ORDER BY code_automate")
        .all(req.params.id)
    );
  });

  api.put("/automates/:id/mappings", (req, res) => {
    const lignes = Array.isArray(req.body) ? req.body : [];
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM mappings WHERE automate_id = ?").run(req.params.id);
      const ins = db.prepare(
        `INSERT INTO mappings (automate_id, famille, code_automate, code_em)
         VALUES (?, ?, ?, ?)`
      );
      for (const m of lignes) {
        if (m.code_automate && m.code_em)
          ins.run(req.params.id, m.famille ?? "nfs", m.code_automate, m.code_em);
      }
    });
    tx();
    res.json({ success: true });
  });

  // ---- Résultats ----
  api.get("/resultats", (req, res) => {
    const { famille, etat, echantillon } = req.query as Record<string, string>;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit as string) || 50));
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (famille) { clauses.push("(famille = ? OR famille_metier = ?)"); params.push(famille, famille); }
    if (etat) { clauses.push("etat_sync = ?"); params.push(etat); }
    if (echantillon) { clauses.push("id_echantillon LIKE ?"); params.push(`%${echantillon}%`); }
    const jours = Math.min(365, Math.max(0, parseInt(req.query.jours as string) || 0));
    if (jours) { clauses.push("created_at >= datetime('now', ?)"); params.push(`-${jours} days`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM resultats ${where}`).get(...params) as { n: number }).n;
    const lignes = db.prepare(
      `SELECT id, empreinte, automate_id, famille, famille_metier, id_echantillon, id_patient,
              nom_patient, prenom_patient, age_patient, sexe_patient,
              code_parametre, valeur, unite, plage_reference, flags,
              statut, date_analyse, etat_sync, nb_tentatives, created_at
       FROM resultats ${where} ORDER BY date_analyse DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, (page - 1) * limit);
    res.json({ lignes, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  });

  // Export CSV — mêmes filtres que la liste, sans pagination (avant /resultats/:id)
  api.get("/resultats/export", (req, res) => {
    const { famille, etat, echantillon } = req.query as Record<string, string>;
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (famille) { clauses.push("(famille = ? OR famille_metier = ?)"); params.push(famille, famille); }
    if (etat) { clauses.push("etat_sync = ?"); params.push(etat); }
    if (echantillon) { clauses.push("id_echantillon LIKE ?"); params.push(`%${echantillon}%`); }
    const jours = Math.min(365, Math.max(0, parseInt(req.query.jours as string) || 0));
    if (jours) { clauses.push("created_at >= datetime('now', ?)"); params.push(`-${jours} days`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const lignes = db.prepare(
      `SELECT id, automate_id, famille, famille_metier, id_echantillon, id_patient, nom_patient,
              prenom_patient, age_patient, sexe_patient, code_parametre, valeur, unite,
              plage_reference, flags, statut, date_analyse, etat_sync, nb_tentatives, created_at
       FROM resultats ${where} ORDER BY date_analyse DESC LIMIT 50000`
    ).all(...params) as Record<string, unknown>[];
    envoyerCsv(res, `resultats_${new Date().toISOString().slice(0, 10)}.csv`,
      ["id", "automate", "famille", "echantillon", "id_patient", "nom", "prenom", "age", "sexe",
       "parametre", "valeur", "unite", "plage_reference", "flags", "statut", "date_analyse",
       "sync", "tentatives", "recu_le"],
      lignes.map((l) => [l.id, l.automate_id, l.famille_metier ?? l.famille, l.id_echantillon, l.id_patient,
        l.nom_patient, l.prenom_patient, l.age_patient, l.sexe_patient, l.code_parametre,
        l.valeur, l.unite, l.plage_reference, l.flags, l.statut, l.date_analyse,
        l.etat_sync, l.nb_tentatives, l.created_at]));
    journal("info", "ui", `Export CSV : ${lignes.length} résultat(s)`);
  });

  // Détail brut d'un résultat (tous les champs, pour la modale "Détail")
  api.get("/resultats/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM resultats WHERE id = ?").get(req.params.id);
    if (!row) { res.status(404).json({ message: "Résultat introuvable" }); return; }
    res.json(row);
  });

  // Remet un résultat en attente (après correction d'un mapping, d'une erreur, etc.)
  api.post("/resultats/:id/relancer", (req, res) => {
    const r = db
      .prepare("UPDATE resultats SET etat_sync = 'en_attente', nb_tentatives = 0 WHERE id = ?")
      .run(req.params.id);
    if (r.changes === 0) { res.status(404).json({ message: "Résultat introuvable" }); return; }
    journal("info", "ui", `Résultat #${req.params.id} remis en attente`);
    res.json({ success: true });
  });

  // Rejeu en masse : remet tous les résultats en erreur dans la file d'attente
  api.post("/resultats/relancer-erreurs", (_req, res) => {
    const r = db
      .prepare("UPDATE resultats SET etat_sync = 'en_attente', nb_tentatives = 0 WHERE etat_sync = 'erreur'")
      .run();
    journal("info", "ui", `Rejeu en masse : ${r.changes} résultat(s) remis en attente`);
    res.json({ success: true, relances: r.changes });
  });

  api.delete("/resultats/:id", exigerMdpAction, (req, res) => {
    const r = db.prepare("DELETE FROM resultats WHERE id = ?").run(req.params.id);
    if (r.changes === 0) { res.status(404).json({ message: "Résultat introuvable" }); return; }
    journal("info", "ui", `Résultat #${req.params.id} supprimé`);
    res.json({ success: true });
  });

  // Purge en masse — body : { famille?, etat? } (sans filtre = tout purger)
  api.post("/resultats/purger", exigerMdpAction, (req, res) => {
    const { famille, etat } = (req.body ?? {}) as { famille?: string; etat?: string };
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (famille) { clauses.push("(famille = ? OR famille_metier = ?)"); params.push(famille, famille); }
    if (etat) { clauses.push("etat_sync = ?"); params.push(etat); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const r = db.prepare(`DELETE FROM resultats ${where}`).run(...params);
    journal("info", "ui", `Purge : ${r.changes} résultat(s) supprimé(s)${famille ? ` (${famille})` : ""}${etat ? ` [${etat}]` : ""}`);
    res.json({ success: true, supprimes: r.changes });
  });

  // ---- Journaux ----
  api.get("/journaux", (req, res) => {
    const { niveau, source, q } = req.query as Record<string, string>;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(200, Math.max(10, parseInt(req.query.limit as string) || 50));
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (niveau) { clauses.push("niveau = ?"); params.push(niveau); }
    if (source) { clauses.push("source = ?"); params.push(source); }
    if (q) { clauses.push("(message LIKE ? OR details LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
    const jours = Math.min(365, Math.max(0, parseInt(req.query.jours as string) || 0));
    if (jours) { clauses.push("created_at >= datetime('now', ?)"); params.push(`-${jours} days`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const total = (db.prepare(`SELECT COUNT(*) AS n FROM journaux ${where}`).get(...params) as { n: number }).n;
    const lignes = db.prepare(
      `SELECT * FROM journaux ${where} ORDER BY id DESC LIMIT ? OFFSET ?`
    ).all(...params, limit, (page - 1) * limit);
    res.json({ lignes, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
  });

  // Export CSV du journal — mêmes filtres, sans pagination (avant /journaux/:id)
  api.get("/journaux/export", (req, res) => {
    const { niveau, source, q } = req.query as Record<string, string>;
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (niveau) { clauses.push("niveau = ?"); params.push(niveau); }
    if (source) { clauses.push("source = ?"); params.push(source); }
    if (q) { clauses.push("(message LIKE ? OR details LIKE ?)"); params.push(`%${q}%`, `%${q}%`); }
    const jours = Math.min(365, Math.max(0, parseInt(req.query.jours as string) || 0));
    if (jours) { clauses.push("created_at >= datetime('now', ?)"); params.push(`-${jours} days`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const lignes = db.prepare(
      `SELECT id, created_at, niveau, source, message, details
       FROM journaux ${where} ORDER BY id DESC LIMIT 100000`
    ).all(...params) as Record<string, unknown>[];
    envoyerCsv(res, `journal_${new Date().toISOString().slice(0, 10)}.csv`,
      ["id", "date", "niveau", "source", "message", "details"],
      lignes.map((l) => [l.id, l.created_at, l.niveau, l.source, l.message, l.details]));
    journal("info", "ui", `Export CSV : ${lignes.length} entrée(s) de journal`);
  });

  // Sources distinctes — alimente le filtre "Source" de l'onglet Journal
  api.get("/journaux/sources", (_req, res) => {
    res.json(
      (db.prepare("SELECT DISTINCT source FROM journaux ORDER BY source").all() as { source: string }[])
        .map((r) => r.source)
    );
  });

  api.get("/journaux/:id", (req, res) => {
    const row = db.prepare("SELECT * FROM journaux WHERE id = ?").get(req.params.id);
    if (!row) { res.status(404).json({ message: "Entrée introuvable" }); return; }
    res.json(row);
  });

  api.delete("/journaux/:id", exigerMdpAction, (req, res) => {
    const r = db.prepare("DELETE FROM journaux WHERE id = ?").run(req.params.id);
    if (r.changes === 0) { res.status(404).json({ message: "Entrée introuvable" }); return; }
    res.json({ success: true });
  });

  // Purge du journal — body : { niveau?, source? } (sans filtre = tout vider)
  api.post("/journaux/purger", exigerMdpAction, (req, res) => {
    const { niveau, source } = (req.body ?? {}) as { niveau?: string; source?: string };
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (niveau) { clauses.push("niveau = ?"); params.push(niveau); }
    if (source) { clauses.push("source = ?"); params.push(source); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const r = db.prepare(`DELETE FROM journaux ${where}`).run(...params);
    res.json({ success: true, supprimes: r.changes });
  });

  // ---- Paramètres ----
  api.get("/parametres", (_req, res) => {
    const rows = db.prepare("SELECT cle, valeur FROM parametres").all() as { cle: string; valeur: string }[];
    const obj = Object.fromEntries(rows.map((r) => [r.cle, r.valeur]));
    // Ne jamais renvoyer le mot de passe — seulement s'il est défini
    obj.ui_mdp_actif = obj.ui_mdp ? "1" : "0";
    delete obj.ui_mdp;
    res.json(obj);
  });

  api.put("/parametres", (req, res) => {
    const obj = { ...(req.body ?? {}) };
    // Mot de passe interface : champ réservé, jamais renvoyé en clair au client.
    // " " (espace seule) = désactiver la protection ; non vide = nouveau mot de passe.
    const nouveauMdp = obj.ui_mdp_nouveau;
    delete obj.ui_mdp_nouveau;
    const stmt = db.prepare("INSERT OR REPLACE INTO parametres (cle, valeur) VALUES (?, ?)");
    const tx = db.transaction(() => {
      for (const [cle, valeur] of Object.entries(obj)) stmt.run(cle, String(valeur));
      if (nouveauMdp !== undefined && nouveauMdp !== null && nouveauMdp !== "")
        stmt.run("ui_mdp", nouveauMdp === " " ? "" : crypto.createHash("sha256").update(String(nouveauMdp)).digest("hex"));
    });
    tx();
    if (nouveauMdp)
      journal("info", "ui", nouveauMdp === " " ? "Authentification désactivée" : "Mot de passe interface modifié");
    res.json({ success: true });
  });

  // ---- Redémarrage du moteur ----
  // Installé en service : le cmd détaché fait net stop + net start sur le
  // service (le nouveau process survit à notre mort). En console : le service
  // n'existe pas → repli = relancer node.exe sur le script compilé (s'il existe,
  // sinon simple sortie — redémarrage manuel en dev).
  api.post("/redemarrer", (_req, res) => {
    journal("info", "ui", "Redémarrage demandé depuis le dashboard");
    res.json({ success: true });
    setTimeout(() => {
      const exe = process.execPath;
      const script = path.join(path.dirname(exe), "app", "main", "index.js");
      const relance = fs.existsSync(script)
        ? ` & if errorlevel 1 start "" /min "${exe}" "${script}"`
        : "";
      spawn(
        "cmd.exe",
        ["/c", `timeout /t 2 /nobreak >nul & net stop EasyMedicalConnect >nul 2>&1 & net start EasyMedicalConnect >nul 2>&1${relance}`],
        { detached: true, stdio: "ignore" }
      ).unref();
      process.exit(0);
    }, 400);
  });

  return api;
}
