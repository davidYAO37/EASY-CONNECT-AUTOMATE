import { AstmGeneriqueConnector } from "./astm-generique";
import { Hl7GeneriqueConnector } from "./hl7-generique";
import { BaseConnector, ConfigAutomate } from "./base-connector";

/**
 * Mindray BS-240 — analyseur de biochimie.
 *
 * Protocoles documentés (BS-240 LIS Interface Manual V3.0) : HL7 v2.3.1 et
 * ASTM E1381/E1394, bidirectionnel, série 9600-38400 ou socket TCP.
 * Le choix HL7/ASTM se fait dans l'écran "Paramètres communication hôte" de
 * l'automate (champ "Protoc.") — config.protocole doit refléter ce choix,
 * sinon les trames HL7/MLLP tombent sur le parseur ASTM et sont ignorées
 * (l'automate finit alors par réinitialiser la connexion, ECONNRESET).
 *
 * Phase 6 : réutilise le décodage ASTM/HL7 générique. Le manuel LIS Mindray
 * précise les positions exactes des champs propres à Mindray (ex. identification
 * de l'échantillon, flags) — surcharger traiterMessage ici une fois la doc
 * en main.
 *
 * Statut : 🧪 hérite de la validation simulateur du générique — à valider
 * sur automate réel.
 */
export class MindrayBs240Connector extends AstmGeneriqueConnector {}

/** Variante HL7/MLLP du BS-240 (champ "Protoc." = HL7 sur l'automate). */
export class MindrayBs240Hl7Connector extends Hl7GeneriqueConnector {}

/** Fabrique la variante correspondant au protocole configuré. */
export function fabriquerMindrayBs240(config: ConfigAutomate): BaseConnector {
  return config.protocole === "hl7"
    ? new MindrayBs240Hl7Connector(config)
    : new MindrayBs240Connector(config);
}
