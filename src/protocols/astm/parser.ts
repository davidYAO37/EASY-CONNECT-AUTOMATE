/**
 * Parseur ASTM E1394 / E1381 (couche message).
 *
 * La couche basse E1381 (ENQ/ACK/EOT, trames STX/checksum) est gérée par
 * src/transport — ce module ne reçoit que des enregistrements E1394 complets.
 *
 * Structure E1394 : H (header), P (patient), O (order), R (result), C (comment),
 * Q (query), L (terminator). Champs séparés par "|", composants par "^".
 *
 * R|seq|^testId|valeur|unite|plage|normal/abnormal|...
 */

export interface AstmRecord {
  type: string;
  champs: string[];
}

export interface AstmResultat {
  codeParametre: string;
  valeur: string;
  unite?: string;
  plageReference?: string;
  flag?: string;
  /** Date/heure d'analyse si présente dans la trame (format constructeur). */
  dateAnalyse?: string;
  idEchantillon?: string;
  idPatient?: string;
  nomPatient?: string;
  prenomPatient?: string;
  agePatient?: string;
  sexePatient?: string;
}

/** Âge en années à partir d'une date de naissance AAAAMMJJ (E1394). */
function ageDepuisNaissance(naissance?: string): string | undefined {
  const d = (naissance ?? "").replace(/\D/g, "").slice(0, 8);
  if (d.length !== 8) return undefined;
  const n = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  if (isNaN(n.getTime())) return undefined;
  const an = Math.abs(new Date(Date.now() - n.getTime()).getUTCFullYear() - 1970);
  return String(an);
}

export function decouperEnregistrements(message: string): AstmRecord[] {
  return message
    // E1394 : les enregistrements peuvent être séparés par CR, LF ou CRLF
    // (Mindray BS-240 utilise CR seul — un split sur \n uniquement fusionnait
    // tout le message en un seul enregistrement et donnait 0 résultat).
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((ligne) => {
      const champs = ligne.split("|");
      return { type: champs[0], champs };
    });
}

/**
 * Extraction générique des records R. Le mapping précis des positions des
 * champs varie selon le constructeur (à valider avec sa doc LIS) — les
 * connecteurs concrets surchargent ce mapping.
 */
export function extraireResultats(records: AstmRecord[]): AstmResultat[] {
  const resultats: AstmResultat[] = [];
  let echantillonCourant = "";
  let idPatient = "";
  let nomPatient = "";
  let prenomPatient = "";
  let agePatient = "";
  let sexePatient = "";

  for (const rec of records) {
    if (rec.type === "P") {
      // P|seq|idPratique|idLabo|id3|nom|nomJeuneFille|naissance|sexe|...
      // best-effort, à confirmer par constructeur
      idPatient = rec.champs[3] || rec.champs[2] || idPatient;
      const [n, p] = (rec.champs[5] ?? "").split("^");
      nomPatient = n || nomPatient;
      prenomPatient = p || prenomPatient;
      agePatient = ageDepuisNaissance(rec.champs[7]) ?? agePatient;
      sexePatient = rec.champs[8] || sexePatient;
    }
    if (rec.type === "O") {
      // O|seq|sampleId|... — position à confirmer par constructeur
      echantillonCourant = rec.champs[2] ?? echantillonCourant;
    }
    if (rec.type === "R") {
      // R|seq|^^^testId|valeur|unite|plage|flag|...
      const testId = rec.champs[2] ?? "";
      resultats.push({
        codeParametre: testId.split("^").pop() ?? testId,
        valeur: rec.champs[3] ?? "",
        unite: rec.champs[4],
        plageReference: rec.champs[5],
        flag: rec.champs[6],
        idEchantillon: echantillonCourant,
        idPatient,
        nomPatient,
        prenomPatient,
        agePatient: agePatient || undefined,
        sexePatient: sexePatient || undefined,
      });
    }
  }
  return resultats;
}
