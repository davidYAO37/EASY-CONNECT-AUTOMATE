import express from "express";
import fs from "fs";
import path from "path";
import { DeviceManager } from "../core/device-manager";
import { creerServeurJson } from "../server/json-endpoints";
import { creerApiUi } from "../ui/api";
import { db, journal } from "../db/database";
import { EmPush } from "../sync/em-push";
import { EmPushHttp } from "../sync/em-push-http";

/**
 * Point d'entrée du moteur EASY-MEDICAL CONNECT.
 *
 * Phase 2 : serveur d'endpoints JSON (mode pull Easy Medical) + API locale +
 * dashboard web (/ui) + chargement des automates configurés en SQLite.
 * Le moteur tourne en continu (service Windows) : la réception des résultats
 * ne dépend pas de l'interface.
 */

function parametre(cle: string, defaut: string): string {
  const row = db.prepare("SELECT valeur FROM parametres WHERE cle = ?").get(cle) as
    | { valeur: string }
    | undefined;
  return row?.valeur ?? defaut;
}

async function main(): Promise<void> {
  const portJson = Number(process.env.CONNECT_PORT ?? parametre("port_json", "9100"));

  const manager = new DeviceManager();
  manager.chargerAutomates();

  // Push vers EM — paramètres éditables à chaud dans l'UI.
  // push_mode = "tcp"   : trames vers lis_server (push_hote + push_port_*).
  // push_mode = "https" : POST batch vers EM cloud (em_url + em_cle + entreprise_id).
  const push = new EmPush();
  manager.on("resultat", (r) => push.pousser(r));
  new EmPushHttp().demarrer();

  const app = creerServeurJson(portJson);
  const dossierUi = [
    path.join(__dirname, "../ui/public"),
    path.join(path.dirname(process.execPath), "ui/public"),
    path.join(process.cwd(), "src/ui/public"),
  ].find((p) => fs.existsSync(p));
  app.use("/ui/api", express.json(), creerApiUi(manager));
  if (dossierUi) app.use("/ui", express.static(dossierUi));
  app.get("/", (_req, res) => res.redirect("/ui/"));

  app.listen(portJson, "0.0.0.0", () => {
    journal("info", "serveur", `Moteur démarré sur le port ${portJson}`);
    console.log(`[CONNECT] Dashboard      : http://localhost:${portJson}/ui/`);
    console.log(`[CONNECT] Endpoints JSON : http://0.0.0.0:${portJson}`);
    console.log("[CONNECT] À configurer dans Easy Medical → Liens automates :");
    console.log(`  NFS       : http://<ce-pc>:${portJson}/nfs/data.json`);
    console.log(`  Hormones  : http://<ce-pc>:${portJson}/hormones/data.json`);
    console.log(`  VS        : http://<ce-pc>:${portJson}/vs/data.json`);
    console.log(`  Biochimie : http://<ce-pc>:${portJson}/biochimie/data.json`);
    console.log(`  Labo      : http://<ce-pc>:${portJson}/labo/data.json`);
  });

  // Rétention automatique : purge les journaux plus vieux que `retention_jours`
  // (paramètre éditable dans l'UI, 30 jours par défaut). Au démarrage puis toutes
  // les 6 h — évite une croissance infinie de la base sur un poste toujours allumé.
  const purgerAnciens = () => {
    const jours = Math.max(1, Number(parametre("retention_jours", "30")) || 30);
    const r = db
      .prepare("DELETE FROM journaux WHERE created_at < datetime('now', ?)")
      .run(`-${jours} days`);
    if (r.changes > 0) journal("info", "main", `Rétention : ${r.changes} entrée(s) de journal purgée(s) (> ${jours} j)`);
  };
  purgerAnciens();
  setInterval(purgerAnciens, 6 * 3600 * 1000).unref();

  await manager.demarrer();

  process.on("SIGINT", () => {
    journal("info", "main", "Arrêt demandé");
    db.close();
    process.exit(0);
  });
}

main().catch((e) => {
  console.error("[CONNECT] Erreur fatale :", e);
  process.exit(1);
});
