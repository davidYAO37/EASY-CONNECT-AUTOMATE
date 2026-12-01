import { Hl7GeneriqueConnector } from "./hl7-generique";

/**
 * HUMAN HumaCount 5D — analyseur d'hématologie 5 populations.
 *
 * Protocole documenté (HumaCount 5D LIS Interface Manual) : HL7 v2.3.1
 * bidirectionnel sur TCP/IP.
 *
 * Trames réelles observées : l'automate envoie ses codes LOINC / 99MRC en
 * OBX-3 (ex. "6690-2^WBC^LN") — la table mappings traduit le code automate
 * vers le code Easy Medical (ex. 6690-2 → WBC).
 *
 * Il envoie aussi des OBX qui ne sont PAS des résultats biologiques :
 * - métadonnées : 02001 Take Mode, 02002 Blood Mode, 02003 Test Mode,
 *   03001 Ref Group, 09001 Remark, 30525-0 Age ;
 * - commentaires pathologiques : 13102 Leucopenia, 13106 Lymphopenia,
 *   13302 Anemia, 13401 PLT Abnormal Distribution, 34165-1 Imm Granulocytes?
 *
 * Ces codes sont ignorés ici : les envoyer ferait croire à Easy Medical
 * qu'ils sont des paramètres de NFS et gonflerait le bulletin.
 */
const CODES_NON_RESULTATS = new Set([
  "02001", "02002", "02003", "03001", "09001", "30525-0",
  "13102", "13106", "13302", "13401", "34165-1",
]);

export class HumaCount5DConnector extends Hl7GeneriqueConnector {
  protected override filtrerResultat(r: { codeParametre: string }): boolean {
    return !CODES_NON_RESULTATS.has(r.codeParametre.toUpperCase());
  }
}
