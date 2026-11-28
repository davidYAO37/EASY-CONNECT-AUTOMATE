import { Hl7GeneriqueConnector } from "./hl7-generique";

/**
 * Boditech iChroma II — lecteur d'immunofluorescence (hormones, cardiaque,
 * infectieux...).
 *
 * Protocole documenté : HL7 v2 ("iChroma II HL7 Protocol", segments
 * MSH/PID/OBR/OBX) sur LAN/TCP. Une variante série propriétaire
 * ("LIS Protocol For iChroma2", enregistrements "|" délimités) existe aussi
 * — si la machine est câblée en RS-232, basculer en mode capture pour vérifier
 * le format réel avant de coder le décodeur série.
 *
 * Phase 6 : décodage ORU^R01 générique. Les codes tests Boditech (ex. TSH,
 * HbA1c, CRP) se mappent vers Article côté EM via la table mappings.
 *
 * Statut : 🧪 décodage générique validé sur simulateur — à valider sur machine.
 */
export class IChroma2Connector extends Hl7GeneriqueConnector {}
