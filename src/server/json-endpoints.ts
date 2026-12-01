import express from "express";
import { db, journal } from "../db/database";
import {
  NfsResultatJson,
  VsResultatJson,
  HormoneResultatJson,
  BiochimieResultatJson,
  LaboResultatJson,
} from "../types/easyMedicalContract";

/**
 * SERVEUR DE PULL — mode de fonctionnement par défaut.
 *
 * CONNECT expose ici les 4 endpoints JSON qu'EASY-MEDICAL interroge via les
 * URLs configurées dans LienAutomate :
 *   nLienNFS      → http://<pc-labo>:9100/nfs/data.json
 *   LienHormone   → http://<pc-labo>:9100/hormones/data.json
 *   LienVS        → http://<pc-labo>:9100/vs/data.json
 *   LienBiochimie → http://<pc-labo>:9100/biochimie/data.json
 *   LienLabo      → http://<pc-labo>:9100/labo/data.json
 *
 * Chaque endpoint renvoie un tableau JSON au contrat EXACT attendu par les
 * routes /api/automates/*\/import d'EASY-MEDICAL — aucune modification du code
 * d'Easy Medical n'est nécessaire.
 *
 * Note : les routes EM font deleteMany + réinsert à chaque import, donc ces
 * endpoints renvoient les résultats encore "en_attente"/"servi" — et marquent
 * les lignes servies pour suivi.
 */

interface LigneResultat {
  id: number;
  id_echantillon: string;
  id_patient: string | null;
  nom_patient: string | null;
  prenom_patient: string | null;
  age_patient: string | null;
  sexe_patient: string | null;
  code_parametre: string;
  valeur: string;
  unite: string | null;
  plage_reference: string | null;
  statut: string | null;
  date_analyse: string | null;
  automate_id: string;
}

function lignesFamille(famille: string): LigneResultat[] {
  return db
    .prepare(
      `SELECT * FROM resultats
       WHERE famille = ? AND etat_sync != 'erreur'
       ORDER BY date_analyse DESC`
    )
    .all(famille) as unknown as LigneResultat[];
}

/** Marque "servi" les lignes renvoyées (suivi uniquement — elles restent servies aux pulls suivants). */
function marquerServis(lignes: LigneResultat[]): void {
  const stmt = db.prepare(
    "UPDATE resultats SET etat_sync = 'servi' WHERE id = ? AND etat_sync = 'en_attente'"
  );
  const tx = db.transaction(() => lignes.forEach((l) => stmt.run(l.id)));
  tx();
}

export function creerServeurJson(port = 9100): express.Express {
  const app = express();

  // Santé — utilisé par le test de communication dans l'UI et par EM.
  app.get("/health", (_req, res) => res.json({ status: "ok", service: "easy-medical-connect" }));

  app.get("/nfs/data.json", (_req, res) => {
    const lignes = lignesFamille("nfs");
    const out: NfsResultatJson[] = lignes.map((l) => ({
      parametres: l.code_parametre,
      plageRef: l.plage_reference ?? "",
      nom: l.nom_patient ?? "",
      prenom: l.prenom_patient ?? "",
      ages: l.age_patient ?? "",
      sexe: l.sexe_patient ?? "",
      numDossier: l.id_patient ?? "",
      idNfs: String(l.id),
      dateAnalyse: l.date_analyse ?? "",
      service: "",
      idEchantillon: l.id_echantillon,
      diagnostic: "",
      status: l.statut ?? "",
      unite: l.unite ?? "",
      resultat: l.valeur,
      id: l.id,
    }));
    marquerServis(lignes);
    journal("info", "serveur", `NFS : ${out.length} résultat(s) servi(s)`);
    res.json(out);
  });

  app.get("/vs/data.json", (_req, res) => {
    const lignes = lignesFamille("vs");
    const out: VsResultatJson[] = lignes.map((l) => ({
      parametres: l.code_parametre, // "Vs(18°)" | "KATZ" selon automate DIESSE
      resultat: l.valeur,
      id: l.id,
      unite: l.unite ?? "",
      dateVitesse: l.date_analyse ?? "",
      numDossier: l.id_echantillon,
    }));
    marquerServis(lignes);
    journal("info", "serveur", `VS : ${out.length} résultat(s) servi(s)`);
    res.json(out);
  });

  app.get("/hormones/data.json", (_req, res) => {
    const lignes = lignesFamille("hormones");
    const out: HormoneResultatJson[] = lignes.map((l) => ({
      Status: l.statut ?? "",
      DateHormone: l.date_analyse ?? "",
      Id: l.id,
      NumPatient: l.id_echantillon,
      Article: l.code_parametre,
      Echantillon: l.id_echantillon,
      Resultat: l.valeur,
      Unite: l.unite ?? "",
      Plage: l.plage_reference ?? "",
    }));
    marquerServis(lignes);
    journal("info", "serveur", `Hormones : ${out.length} résultat(s) servi(s)`);
    res.json(out);
  });

  app.get("/biochimie/data.json", (_req, res) => {
    const lignes = lignesFamille("biochimie");
    const out: BiochimieResultatJson[] = lignes.map((l) => ({
      service: "",
      sexe: l.sexe_patient ?? "",
      ages: l.age_patient ?? "",
      date_analyse: l.date_analyse ?? "",
      idPatient: l.id_patient ?? l.id_echantillon,
      chim: l.code_parametre, // doit correspondre à ParamBiochimie.CodeB côté EM
      resultat: l.valeur,
      unite: l.unite ?? "",
      plage: l.plage_reference ?? "",
      idBiochimie: l.id, // identifiant résultat exigé par l'import EM (anti-doublon)
      idEchantillon: l.id_echantillon,
    }));
    marquerServis(lignes);
    journal("info", "serveur", `Biochimie : ${out.length} résultat(s) servi(s)`);
    res.json(out);
  });

  // Canal générique : immunologie, bactériologie et toute famille d'actes
  // sans endpoint dédié — EM écrit directement dans ResultatLignePrestation.
  app.get("/labo/data.json", (_req, res) => {
    const lignes = lignesFamille("labo");
    const out: LaboResultatJson[] = lignes.map((l) => ({
      id: l.id,
      echantillon: l.id_echantillon,
      param: l.code_parametre,
      resultat: l.valeur,
      unite: l.unite ?? "",
      plage: l.plage_reference ?? "",
      dateAnalyse: l.date_analyse ?? "",
      statut: l.statut ?? "",
    }));
    marquerServis(lignes);
    journal("info", "serveur", `Labo : ${out.length} résultat(s) servi(s)`);
    res.json(out);
  });

  return app;
}
