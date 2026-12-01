import { AstmGeneriqueConnector } from "./astm-generique";
import { Hl7GeneriqueConnector } from "./hl7-generique";
import { BaseConnector, ConfigAutomate } from "./base-connector";
import { AstmRecord, AstmResultat } from "../protocols/astm/parser";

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
/**
 * Mapping des champs E1394 propres au BS-240 (observé sur trames réelles) :
 *
 *   O|seq|echantillon^^|nomPatient|^test1^test2…|R|date|date|…|typeEchantillon|…
 *   R|seq|^NomTest^^F|valeur^^^^|unite|plageRef|flag|…|dateHeure|…|operateur^
 *
 * - echantillon : 1er composant ^ du champ 2 du record O (ex. "KIKI01^^")
 * - patient     : champ 3 du record O (ex. "KIKI")
 * - code        : nom du test dans le record R, sans le flag final "F"
 * - valeur      : 1er composant ^ du champ 3 (les "^^^^" sont des sous-champs vides)
 * - flag        : champ 6 ("N" = normal, "L"/"H" = hors limites…)
 * - dateAnalyse : champ 11 du record R, AAAAMMJJHHMMSS → ISO local
 */
function premierComposant(s?: string): string {
  return (s ?? "").split("^")[0].trim();
}

/** Extrait le nom du test depuis "^Nom^^F" → "Nom" (ignore les flags finaux). */
function codeTestMindray(champ?: string): string {
  const composantes = (champ ?? "").split("^").filter((c) => c.trim().length > 0);
  // Le dernier composant est un flag mono-lettre (F = final, P = préliminaire…)
  const nom = composantes.length > 1 ? composantes.slice(0, -1) : composantes;
  return nom.join("^").trim();
}

/** AAAAMMJJHHMMSS → "YYYY-MM-DDTHH:MM:SS" (undefined si invalide). */
function dateIso(d?: string): string | undefined {
  const chiffres = (d ?? "").replace(/\D/g, "");
  if (chiffres.length < 14) return undefined;
  const iso = `${chiffres.slice(0, 4)}-${chiffres.slice(4, 6)}-${chiffres.slice(6, 8)}T${chiffres.slice(8, 10)}:${chiffres.slice(10, 12)}:${chiffres.slice(12, 14)}`;
  return isNaN(new Date(iso).getTime()) ? undefined : iso;
}

export class MindrayBs240Connector extends AstmGeneriqueConnector {
  protected decoderResultats(records: AstmRecord[]): AstmResultat[] {
    const resultats: AstmResultat[] = [];
    let echantillon = "";
    let patient = "";

    for (const rec of records) {
      if (rec.type === "O") {
        echantillon = premierComposant(rec.champs[2]);
        patient = (rec.champs[3] ?? "").trim();
        continue;
      }
      if (rec.type !== "R") continue;

      resultats.push({
        codeParametre: codeTestMindray(rec.champs[2]),
        valeur: premierComposant(rec.champs[3]),
        unite: rec.champs[4],
        plageReference: rec.champs[5],
        flag: rec.champs[6] || undefined,
        idEchantillon: echantillon,
        nomPatient: patient || undefined,
        dateAnalyse: dateIso(rec.champs[11]),
      });
    }
    return resultats;
  }
}

/** Variante HL7/MLLP du BS-240 (champ "Protoc." = HL7 sur l'automate). */
export class MindrayBs240Hl7Connector extends Hl7GeneriqueConnector {}

/** Fabrique la variante correspondant au protocole configuré. */
export function fabriquerMindrayBs240(config: ConfigAutomate): BaseConnector {
  return config.protocole === "hl7"
    ? new MindrayBs240Hl7Connector(config)
    : new MindrayBs240Connector(config);
}
