/**
 * Parseur HL7 v2 minimal — messages ORU^R01 (résultats d'analyse).
 *
 * Segments utiles : MSH (en-tête), PID (patient), OBR (ordre/échantillon),
 * OBX (observation/résultat). Champs séparés par "|" (défini dans MSH-2),
 * composants par "^".
 */

export interface Hl7Segment {
  nom: string;
  champs: string[];
}

export interface Hl7Resultat {
  codeParametre: string; // OBX-3 (identifier)
  valeur: string;        // OBX-5
  unite?: string;        // OBX-6
  plageReference?: string; // OBX-7
  flag?: string;         // OBX-8
  idEchantillon?: string; // OBR-3 (filler order number) ou OBR-2
  idPatient?: string;    // PID-3
  nomPatient?: string;   // PID-5 (nom^prénom)
  prenomPatient?: string;// PID-5 composant 2
  agePatient?: string;   // calculé depuis PID-7 (naissance)
  sexePatient?: string;  // PID-8
}

/** Âge en années à partir d'un horodatage HL7 (AAAAMMJJ…). */
function ageDepuisNaissance(naissance?: string): string | undefined {
  const d = (naissance ?? "").replace(/\D/g, "").slice(0, 8);
  if (d.length !== 8) return undefined;
  const n = new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  if (isNaN(n.getTime())) return undefined;
  const an = Math.abs(new Date(Date.now() - n.getTime()).getUTCFullYear() - 1970);
  return String(an);
}

export function decouperSegments(message: string): Hl7Segment[] {
  return message
    .split(/[\r\n]+/)
    .filter((l) => l.trim().length > 0)
    .map((ligne) => {
      const champs = ligne.split("|");
      return { nom: champs[0], champs: champs.slice(1) };
    });
}

export function extraireResultats(segments: Hl7Segment[]): Hl7Resultat[] {
  const resultats: Hl7Resultat[] = [];
  let echantillonCourant = "";
  let idPatient = "";
  let nomPatient = "";
  let prenomPatient = "";
  let agePatient = "";
  let sexePatient = "";

  for (const seg of segments) {
    if (seg.nom === "PID") {
      // PID-3 = identifiant patient, PID-5 = nom^prénom, PID-7 = naissance, PID-8 = sexe
      idPatient = (seg.champs[2] ?? "").split("^")[0] || idPatient;
      const [n, p] = (seg.champs[4] ?? "").split("^");
      nomPatient = n || nomPatient;
      prenomPatient = p || prenomPatient;
      agePatient = ageDepuisNaissance(seg.champs[6]) ?? agePatient;
      sexePatient = seg.champs[7] || sexePatient;
    }
    if (seg.nom === "OBR") {
      // OBR-3 = numéro d'échantillon côté analyseur (à confirmer par constructeur)
      echantillonCourant = seg.champs[2] ?? echantillonCourant;
    }
    if (seg.nom === "OBX") {
      const idObservation = seg.champs[2] ?? ""; // OBX-3 : ^id^texte
      resultats.push({
        codeParametre: idObservation.split("^")[0] ?? idObservation,
        valeur: seg.champs[4] ?? "",
        unite: seg.champs[5],
        plageReference: seg.champs[6],
        flag: seg.champs[7],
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
