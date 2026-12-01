import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

/**
 * Base locale SQLite — file d'attente hors-ligne, historique, journaux.
 * CONNECT ne se connecte JAMAIS à MongoDB : cette base est son seul stockage.
 */

// Données sous la racine du code — stable quel que soit le cwd
// (le service Windows démarre avec cwd=C:\Windows\System32).
// CONNECT_DATA_DIR (installateur/service) déporte la base vers ProgramData.
const DOSSIER_DATA = path.resolve(process.env.CONNECT_DATA_DIR ?? path.resolve(__dirname, "../..", "data"));
fs.mkdirSync(DOSSIER_DATA, { recursive: true });

export const db = new Database(path.join(DOSSIER_DATA, "connect.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
-- Familles métier configurables : un automate est rattaché à une famille
-- (immunologie, bactériologie…), chaque famille déclare le canal d'import
-- Easy Medical utilisé pour ses résultats.
CREATE TABLE IF NOT EXISTS familles (
  id TEXT PRIMARY KEY,                      -- ex. 'immunologie'
  nom TEXT NOT NULL,                        -- ex. 'IMMUNOLOGIE'
  canal TEXT NOT NULL,                      -- nfs | vs | hormones | biochimie | labo | aucun
  ordre INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS automates (
  id TEXT PRIMARY KEY,
  nom TEXT NOT NULL,
  constructeur TEXT NOT NULL,
  modele TEXT NOT NULL,
  protocole TEXT NOT NULL,
  famille TEXT NOT NULL DEFAULT 'nfs',       -- id dans familles (ou canal historique nfs|vs|hormones|biochimie)
  transport TEXT NOT NULL,
  transport_config TEXT NOT NULL DEFAULT '{}',
  actif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS resultats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empreinte TEXT NOT NULL UNIQUE,          -- idempotence : jamais deux fois le même résultat
  automate_id TEXT NOT NULL,
  famille TEXT NOT NULL,                   -- nfs | vs | hormones | biochimie
  id_echantillon TEXT NOT NULL,            -- clé de jointure = CodePrestation EM
  id_patient TEXT,
  nom_patient TEXT,
  prenom_patient TEXT,
  age_patient TEXT,
  sexe_patient TEXT,
  code_parametre TEXT NOT NULL,
  valeur TEXT NOT NULL,
  unite TEXT,
  plage_reference TEXT,
  flags TEXT,
  statut TEXT,
  date_analyse TEXT,
  message_brut TEXT,
  etat_sync TEXT NOT NULL DEFAULT 'en_attente',  -- en_attente | servi | erreur
  famille_metier TEXT,                           -- id dans familles (affichage)
  nb_tentatives INTEGER NOT NULL DEFAULT 0,
  derniere_tentative TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (automate_id) REFERENCES automates(id)
);
CREATE INDEX IF NOT EXISTS idx_resultats_famille ON resultats(famille, etat_sync);
CREATE INDEX IF NOT EXISTS idx_resultats_echantillon ON resultats(id_echantillon);

CREATE TABLE IF NOT EXISTS journaux (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  niveau TEXT NOT NULL,                    -- info | warn | erreur
  source TEXT NOT NULL,                    -- automate_id | "sync" | "serveur"
  message TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parametres (
  cle TEXT PRIMARY KEY,
  valeur TEXT NOT NULL
);

-- Correspondance code automate → code attendu par Easy Medical.
-- Ex: "WBC" (automate) → "WBC" (ParametreNfs.PARAMETRE) ; "GLU" → "GLY" (ParamBiochimie.CodeB)
CREATE TABLE IF NOT EXISTS mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  automate_id TEXT NOT NULL,
  famille TEXT NOT NULL,                    -- nfs | vs | hormones | biochimie
  code_automate TEXT NOT NULL,
  code_em TEXT NOT NULL,
  UNIQUE (automate_id, code_automate),
  FOREIGN KEY (automate_id) REFERENCES automates(id)
);
`);

// Migration : colonne famille ajoutée après coup pour les bases existantes.
const colonnesAutomates = (db.prepare("PRAGMA table_info(automates)").all() as { name: string }[])
  .map((c) => c.name);
if (!colonnesAutomates.includes("famille")) {
  db.exec("ALTER TABLE automates ADD COLUMN famille TEXT NOT NULL DEFAULT 'nfs'");
}
const colonnesResultats = (db.prepare("PRAGMA table_info(resultats)").all() as { name: string }[])
  .map((c) => c.name);
if (!colonnesResultats.includes("famille_metier")) {
  db.exec("ALTER TABLE resultats ADD COLUMN famille_metier TEXT");
}

// Familles par défaut = familles d'actes d'Easy Medical. Le canal choisit la
// route d'import EM ; 'aucun' = famille non automatisée (saisie manuelle).
const FAMILLES_DEFAUT: [string, string, string][] = [
  ["hematologie", "HEMATOLOGIE", "nfs"],
  ["vs", "VITESSE DE SEDIMENTATION", "vs"],
  ["biochimie_sanguine", "BIOCHIMIE SANGUINE", "biochimie"],
  ["biochimie_urinaire", "BIOCHIMIE URINAIRE", "biochimie"],
  ["hormones", "HORMONES", "hormones"],
  ["immunologie", "IMMUNOLOGIE", "labo"],
  ["bacteriologie", "BACTERIOLOGIE", "labo"],
  ["parasitologie", "PARASITOLOGIE", "labo"],
  ["biologie_moleculaire", "BIOLOGIE MOLECULAIRE", "labo"],
  ["anatomopathologie", "ANATOMOPATHOLOGIE", "aucun"],
  ["cytogenetique", "CYTOGENETIQUE", "aucun"],
  ["spermiologie", "SPERMIOLOGIE", "aucun"],
  ["biochimie_du_sperme", "BIOCHIMIE DU SPERME", "aucun"],
];
const insFamille = db.prepare("INSERT OR IGNORE INTO familles (id, nom, canal, ordre) VALUES (?, ?, ?, ?)");
FAMILLES_DEFAUT.forEach(([id, nom, canal], i) => insFamille.run(id, nom, canal, i));

const CANAUX = new Set(["nfs", "vs", "hormones", "biochimie", "labo", "aucun"]);

/** Résout une valeur `automates.famille` en canal EM.
 *  Les anciennes configs contiennent directement un canal ; les nouvelles un id de famille. */
export function canalFamille(famille: string | null | undefined): string {
  const f = famille ?? "nfs";
  if (CANAUX.has(f)) return f;
  const row = db.prepare("SELECT canal FROM familles WHERE id = ?").get(f) as { canal: string } | undefined;
  return row?.canal ?? "nfs";
}

/** Nom d'affichage d'une famille (id ou canal). */
export function nomFamille(famille: string | null | undefined): string {
  const row = db.prepare("SELECT nom FROM familles WHERE id = ?").get(famille ?? "") as { nom: string } | undefined;
  return row?.nom ?? (famille ?? "nfs").toUpperCase();
}

/** Journalisation centralisée. */
export function journal(niveau: "info" | "warn" | "erreur", source: string, message: string, details?: string): void {
  db.prepare("INSERT INTO journaux (niveau, source, message, details) VALUES (?, ?, ?, ?)")
    .run(niveau, source, message, details ?? null);
}
