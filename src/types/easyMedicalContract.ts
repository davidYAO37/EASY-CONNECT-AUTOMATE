/**
 * Contrat JSON exact attendu par les routes d'import d'EASY-MEDICAL.
 *
 * Source de vérité : app/api/automates/{nfs,vs,hormones,biochimies}/import/route.ts
 * du dépôt EASY-MEDICAL.
 *
 * CONNECT doit produire ces structures à l'identique — les clés, la casse et
 * les types sont consommés tels quels côté Easy Medical.
 */

/** GET {LienAutomate.nLienNFS} → tableau de ces objets. */
export interface NfsResultatJson {
  /** Doit correspondre à un code ParametreNfs.PARAMETRE (ex. "WBC", "HGB"). */
  parametres: string;
  /** Plage texte "min-max" (split sur "-" côté EM). */
  plageRef: string;
  nom: string;
  prenom: string;
  ages: string | number;
  sexe: string;
  numDossier: string;
  idNfs: string;
  dateAnalyse: string;
  service: string;
  /** IDENTIFIANT DE JOINTURE — doit égaler le CodePrestation / idEchantillon EM. */
  idEchantillon: string;
  diagnostic?: string;
  status?: string;
  unite: string;
  resultat: string | number;
  id: string | number;
}

/** GET {LienAutomate.LienVS} → tableau de ces objets. */
export interface VsResultatJson {
  /** "Vs(18°)" → "1ERE HEURE" ; "KATZ" → "2EME HEURE". Autres valeurs ignorées. */
  parametres: string;
  /** Peut contenir "valeur\\flag" — seul le préfixe avant \ est conservé. */
  resultat: string;
  id: string | number;
  unite: string;
  dateVitesse: string;
  /** IDENTIFIANT DE JOINTURE — devient CodePrestation côté EM. */
  numDossier: string;
}

/** GET {LienAutomate.LienHormone} → tableau de ces objets. */
export interface HormoneResultatJson {
  Status?: string;
  DateHormone?: string;
  Id: string | number;
  /** IDENTIFIANT DE JOINTURE — devient CodePrestation côté EM. */
  NumPatient: string;
  /** Mis en majuscules côté EM ; matché par nom (PSA, TSH, FSH, LH, AFP, TESTO, HBA1C, PLR, ??-HCG...). */
  Article: string;
  Echantillon?: string;
  Resultat: string | number;
  Unite: string;
  /** Plage texte "min-max". */
  Plage: string;
}

/** GET {LienAutomate.LienBiochimie} → tableau de ces objets. */
export interface BiochimieResultatJson {
  type_echantillon?: string;
  cdbar?: string;
  service?: string;
  sexe?: string;
  ages?: string | number;
  date_analyse?: string;
  diagnostic?: string;
  /** IDENTIFIANT DE JOINTURE patient. */
  idPatient: string;
  date_naissance?: string;
  medecins?: string;
  /** Code paramètre — matché contre ParamBiochimie.CodeB (insensible à la casse) → LibelleB. */
  chim: string;
  resultat: string | number;
  unite?: string;
  marque?: string;
  plage?: string;
  idBiochimie?: string | number;
  /** IDENTIFIANT DE JOINTURE — devient CodePrestation côté EM. */
  idEchantillon: string;
}

/** GET {LienAutomate.LienLabo} → tableau de ces objets. Canal générique :
 *  EM écrit directement dans ResultatLignePrestation (toutes familles d'actes). */
export interface LaboResultatJson {
  /** Identifiant unique du résultat côté CONNECT. */
  id: string | number;
  /** IDENTIFIANT DE JOINTURE — CodePrestation / prestation / idHospitalisation EM. */
  echantillon: string;
  /** Désignation du paramètre — matchée contre ActeParamLabo.Param_designation (accents/casse ignorés). */
  param: string;
  resultat: string | number;
  unite?: string;
  /** Plage texte "min-max". */
  plage?: string;
  dateAnalyse?: string;
  /** Interprétation/flag automate (ex. P/N/E Chorus, L/H). */
  statut?: string;
}

export type FamilleAutomate = "nfs" | "vs" | "hormones" | "biochimie" | "labo";
