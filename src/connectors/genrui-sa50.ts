import { CaptureBrutConnector } from "./capture-brut";

/**
 * Genrui SA50 — analyseur de protéines spécifiques (CRP, HbA1c, microalbumine...).
 *
 * Protocole non confirmé — probablement série, ASTM ou propriétaire.
 * Doc LIS à demander à Genrui.
 *
 * Phase actuelle : CAPTURE des trames brutes uniquement. Si la capture montre
 * de l'ASTM (ENQ/STX/ETX) ou du HL7 (MSH|), reconfigurer l'automate en
 * protocole correspondant — le générique prendra le relais immédiatement.
 *
 * Statut : 📋 non opérationnel — capture terrain uniquement.
 */
export class GenruiSa50Connector extends CaptureBrutConnector {}
