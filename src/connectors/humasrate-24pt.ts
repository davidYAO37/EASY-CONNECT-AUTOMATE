import { Hl7GeneriqueConnector } from "./hl7-generique";
import { decouperSegments } from "../protocols/hl7/parser";
import { journal } from "../db/database";
import { FamilleAutomate } from "../types/easyMedicalContract";

/**
 * HUMAN HumaSRate 24 PT — analyseur de vitesse de sédimentation (VS).
 *
 * Protocole réel observé sur machine (trames capturées terrain) : HL7 v2.3.1
 * sur MLLP — VT MSH…PID…OBR…OBX… FS CR — mais avec un layout OBX décalé
 * par rapport au standard :
 *
 *   OBR|1||<idEchantillon>|Human^900298|Y||||<temp>|1|...
 *   OBX|1|BOTH|1|ESR|<valeur>|mm/h|<plage>||<interne>|<n>|F|||<horodatage>||||
 *   OBX|2|BOTH|2|KATZ|<valeur>|mm/h|||<interne>||F|||<horodatage>||||
 *   OBX|3|BOTH|4|2HESR|<valeur>|mm/2h|||<interne>||F|||<horodatage>||||
 *
 * → le code paramètre est en OBX-4 (pas OBX-3), la valeur reste en OBX-5,
 *   le statut en OBX-11. Codes émis : ESR, KATZ, 2HESR — la table mappings
 *   traduit : ESR→Vs(18°) (1ère heure EM), KATZ→KATZ (2ème heure EM).
 *   2HESR est ignoré : comme dans le traitement WinDev d'origine, la
 *   "2EME HEURE" d'Easy Medical = l'index de Katz. Envoyer aussi 2HESR
 *   produirait deux lignes "2EME HEURE" avec des valeurs différentes.
 */
export class HumaSRate24PtConnector extends Hl7GeneriqueConnector {
  protected override traiterMessage(message: string): void {
    this.emettreMessageBrut(message);
    try {
      const segments = decouperSegments(message);
      let echantillon = "";
      let idPatient = "";
      const famille = this.config.famille as FamilleAutomate;
      let nb = 0;

      for (const seg of segments) {
        if (seg.nom === "PID") {
          idPatient = (seg.champs[2] ?? "").split("^")[0] || idPatient;
        }
        if (seg.nom === "OBR") {
          echantillon = seg.champs[2] ?? echantillon;
        }
        if (seg.nom === "OBX") {
          const codeAutomate = seg.champs[3] ?? "";
          if (!codeAutomate || codeAutomate.toUpperCase() === "2HESR") continue;
          const codeEm =
            this.mappings.get(codeAutomate.toUpperCase()) ?? codeAutomate;
          this.emettreResultat({
            empreinte: "",
            automateId: this.config.id,
            famille,
            idEchantillon: echantillon,
            idPatient,
            codeParametre: codeEm,
            valeur: seg.champs[4] ?? "",
            unite: seg.champs[5],
            plageReference: seg.champs[6],
            flags: seg.champs[10],
            dateAnalyse: new Date(),
            messageBrut: message,
          });
          nb++;
        }
      }
      journal("info", this.config.id, `Message HL7 : ${nb} résultat(s)`);
    } catch (e) {
      journal("erreur", this.config.id, `Décodage HumaSRate échoué : ${String(e)}`, message);
    }
  }
}
