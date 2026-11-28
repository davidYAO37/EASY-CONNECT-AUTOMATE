import { BaseConnector, ConfigAutomate } from "./base-connector";
import { AstmGeneriqueConnector } from "./astm-generique";
import { Hl7GeneriqueConnector } from "./hl7-generique";
import { fabriquerMindrayBs240 } from "./mindray-bs240";
import { HumaCount5DConnector } from "./humacount-5d";
import { IChroma2Connector } from "./ichroma-ii";
import { ChorusTrioConnector } from "./chorus-trio";
import { HumaSRate24PtConnector } from "./humasrate-24pt";
import { GenruiSa50Connector } from "./genrui-sa50";
import { Vitek2CompactConnector } from "./vitek-2-compact";
import { Vidas3Connector } from "./vidas-3";
import { journal } from "../db/database";

export type FabriqueConnecteur = (config: ConfigAutomate) => BaseConnector;

/**
 * Registre des connecteurs par "constructeur:modele".
 * 🧪 = décodage générique validé sur simulateur, à confirmer sur machine réelle.
 * 📋 = mode CAPTURE uniquement (trames brutes journalisées) — le décodage
 *      sera écrit une fois la doc LIS constructeur obtenue.
 */
const REGISTRE = new Map<string, FabriqueConnecteur>([
  // 🧪 Mindray BS-240 — HL7 ou ASTM selon config.protocole (biochimie)
  ["mindray:bs240", (c) => fabriquerMindrayBs240(c)],
  // 🧪 HUMAN HumaCount 5D — HL7 v2.3.1 TCP (nfs)
  ["human:humacount5d", (c) => new HumaCount5DConnector(c)],
  // 🧪 Boditech iChroma II — HL7 v2 TCP (hormones)
  ["boditech:ichromaii", (c) => new IChroma2Connector(c)],
  // 🧪 bioMérieux VITEK 2 Compact — ASTM (bactériologie)
  ["biomerieux:vitek2compact", (c) => new Vitek2CompactConnector(c)],
  // 🧪 bioMérieux VIDAS 3 — ASTM (hormones/immunoanalyse)
  ["biomerieux:vidas3", (c) => new Vidas3Connector(c)],
  // 📋 Propriétaires — capture brute en attendant la doc LIS :
  ["diesse:chorustrio", (c) => new ChorusTrioConnector(c)],   // hormones, RS-232
  ["human:humasrate24pt", (c) => new HumaSRate24PtConnector(c)], // vs, série
  ["genrui:sa50", (c) => new GenruiSa50Connector(c)],          // protéines spécifiques
  // 📋 Genrui FA50 — variante/alias du SA50 observée sur plaque signalétique
  ["genrui:fa50", (c) => new GenruiSa50Connector(c)],
]);

/** Normalise un nom pour la clé : minuscules, sans accents ni séparateurs. */
function normaliser(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function cleConnecteur(constructeur: string, modele: string): string {
  return `${normaliser(constructeur)}:${normaliser(modele)}`;
}

/**
 * Fabrique un connecteur. Ordre :
 * 1. connecteur enregistré pour ce modèle exact (spécifique ou capture) ;
 * 2. repli : générique ASTM ou HL7 selon le protocole déclaré ;
 * 3. null sinon.
 */
export function fabriquerConnecteur(config: ConfigAutomate): BaseConnector | null {
  const specifique = REGISTRE.get(cleConnecteur(config.constructeur, config.modele));
  if (specifique) return specifique(config);

  if (config.protocole === "astm") {
    journal(
      "warn",
      config.id,
      `Pas de connecteur spécifique pour ${config.constructeur} ${config.modele} — connecteur ASTM générique utilisé (à valider)`
    );
    return new AstmGeneriqueConnector(config);
  }
  if (config.protocole === "hl7") {
    journal(
      "warn",
      config.id,
      `Pas de connecteur spécifique pour ${config.constructeur} ${config.modele} — connecteur HL7 générique utilisé (à valider)`
    );
    return new Hl7GeneriqueConnector(config);
  }
  return null;
}
