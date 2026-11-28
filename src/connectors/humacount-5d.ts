import { Hl7GeneriqueConnector } from "./hl7-generique";

/**
 * HUMAN HumaCount 5D — analyseur d'hématologie 5 populations.
 *
 * Protocole documenté (HumaCount 5D LIS Interface Manual) : HL7 v2.3.1
 * bidirectionnel sur TCP/IP.
 *
 * Phase 6 : réutilise le décodage ORU^R01 générique (OBX). Les mappings vers
 * ParametreNfs.PARAMETRE (GB→WBC, HGB, PLQ→PLT...) se configurent dans la
 * table mappings via l'UI. Surcharger le décodage ici quand le manuel LIS
 * HUMAN sera disponible (positions OBR/OBX spécifiques, codes paramètres 5D).
 *
 * Statut : 🧪 hérite de la validation simulateur du générique — à valider
 * sur automate réel.
 */
export class HumaCount5DConnector extends Hl7GeneriqueConnector {}
