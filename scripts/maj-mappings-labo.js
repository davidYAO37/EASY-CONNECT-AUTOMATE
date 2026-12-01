// Mise à jour des mappings automates pour le labo réel :
// - hc5d-01   : codes LOINC / 99MRC du HumaCount 5D -> codes ParametreNfs EM
// - mindray-01: noms de tests longs du BS-240 -> codes ParamBiochimie EM
// - humasrate : déjà correct (ESR->Vs(18°), KATZ->KATZ) ; 2HESR filtré en code
//
// Usage : node scripts/maj-mappings-labo.js [chemin connect.sqlite]
// Par défaut met à jour data/connect.sqlite ET release/data/connect.sqlite.
// REDEMARRER le service CONNECT ensuite (mappings chargés au démarrage).

const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

const MAPPINGS = {
  "hc5d-01": {
    famille: "nfs",
    rows: [
      // --- Paramètres principaux : codes ParametreNfs par défaut d'EM ---
      ["6690-2", "WBC"], ["770-8", "NEU%"], ["736-9", "LYM%"],
      ["5905-5", "MON%"], ["713-8", "EOS%"], ["706-2", "BAS%"],
      ["751-8", "NEU#"], ["731-0", "LYM#"], ["742-7", "MON#"],
      ["711-2", "EOS#"], ["704-7", "BAS#"],
      ["789-8", "RBC"], ["718-7", "HGB"], ["4544-3", "HCT"],
      ["787-2", "MCV"], ["785-6", "MCH"], ["786-4", "MCHC"],
      ["777-3", "PLT"],
      // --- Paramètres complémentaires : exigent un ParametreNfs EM du même code_em ---
      ["26477-0", "ALY#"], ["13046-8", "ALY%"], ["11001", "LIC#"], ["11002", "LIC%"],
      ["788-0", "RDW-CV"], ["21000-5", "RDW-SD"],
      ["32623-1", "MPV"], ["32207-3", "PDW"], ["11003", "PCT"],
      ["48386-7", "P-LCR"], ["34167-7", "P-LCC"],
      // NB : 02001/02002/02003/03001/09001/30525-0 (métadonnées) et
      // 13102/13106/13302/13401/34165-1 (commentaires patho) sont
      // filtrés dans humacount-5d.ts — jamais envoyés.
    ],
  },
  "mindray-01": {
    famille: "biochimie",
    rows: [
      // Noms de tests réels observés (journal) -> CodeB dont le LibelleB EM
      // correspond exactement (bd_easy_medical : chim stocke le LibelleB,
      // joint à acteparambiochimies.param_designb).
      ["Glucose (GOD-POD Method)", "Glu-G"],
      ["Creatinine (Sarcosine Oxidase Method)", "CREA-S"],
      ["Urea", "UREA"], ["UREA", "UREA"],
      ["Triglycerides", "TG"],
      ["Total Cholesterol", "TC"],
      ["HDL-Cholesterol", "HDL-C"],
      ["LDL-Cholesterol", "LDL-C"],
      ["Alanine Aminotransferase", "ALT"],
      ["Aspartate Aminotransferase", "AST"],
      ["C-Reactive Protein", "CRP II"],
      ["a-Amylase", "a-AMY"],
      ["Bilirubin Direct (VOX Method)", "D-Bil-V"],
      ["Bilirubin Total (VOX Method)", "T-Bil-V"],
      // "AST/ALT" et "IBIL-V" restent bruts : pas de CodeB EM connu pour l'instant.
    ],
  },
};

const racine = path.resolve(__dirname, "..");
const cibles = process.argv[2]
  ? [process.argv[2]]
  : [path.join(racine, "data", "connect.sqlite"), path.join(racine, "release", "data", "connect.sqlite")];

for (const cible of cibles) {
  if (!fs.existsSync(cible)) { console.log(`Ignore (absent) : ${cible}`); continue; }
  const db = new Database(cible);
  const upsert = db.prepare(
    `INSERT INTO mappings (automate_id, famille, code_automate, code_em)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (automate_id, code_automate) DO UPDATE SET code_em = excluded.code_em`
  );
  const tx = db.transaction(() => {
    for (const [automateId, { famille, rows }] of Object.entries(MAPPINGS)) {
      for (const [codeAutomate, codeEm] of rows) upsert.run(automateId, famille, codeAutomate, codeEm);
      console.log(`${cible} : ${rows.length} mapping(s) appliqué(s) pour ${automateId}`);
    }
  });
  tx();
  db.close();
}
console.log("Terminé — redémarrer le service CONNECT pour recharger les mappings.");
