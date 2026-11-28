import { FamilleAutomate } from "./easyMedicalContract";

/** Résultat normalisé interne à CONNECT, avant conversion vers le contrat Easy Medical. */
export interface ResultatNormalise {
  /** Empreinte unique pour l'idempotence (hash automate + échantillon + paramètre + valeur + date). */
  empreinte: string;
  automateId: string;
  famille: FamilleAutomate;
  /** Code-barres / numéro d'échantillon = clé de jointure avec CodePrestation EM. */
  idEchantillon: string;
  idPatient?: string;
  nomPatient?: string;
  prenomPatient?: string;
  agePatient?: string | number;
  sexePatient?: string;
  /** Code paramètre tel qu'émis par l'automate (avant mapping EM). */
  codeParametre: string;
  valeur: string;
  unite?: string;
  plageReference?: string;
  flags?: string;
  statut?: string;
  dateAnalyse: Date;
  /** Message brut conservé pour audit (ASTM/HL7/propriétaire). */
  messageBrut?: string;
}

export type EtatSync = "en_attente" | "servi" | "erreur";

export interface ResultatStocke extends ResultatNormalise {
  id: number;
  etatSync: EtatSync;
  nbTentatives: number;
  derniereTentative?: Date;
  createdAt: Date;
}
