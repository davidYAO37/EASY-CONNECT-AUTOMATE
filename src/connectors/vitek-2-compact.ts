import { AstmGeneriqueConnector } from "./astm-generique";

/**
 * bioMérieux VITEK 2 Compact — identification bactérienne + antibiogramme
 * (bactériologie).
 *
 * Protocole documenté : liaison hôte ASTM E1381/E1394 bidirectionnelle
 * (l'automate est piloté par un PC embarqué ; la sortie LIS s'y configure).
 * Attention : les résultats bactériologie incluent identification + CMI/CLSI
 * par antibiotique — le mapping vers le contrat EM devra décider quels OBX
 * sont exportés (paramétrage via la table mappings).
 *
 * Phase 6 : réutilise le décodage ASTM générique. Surcharger le décodage ici
 * une fois la doc LIS bioMérieux ("VITEK 2 Host Interface") en main.
 *
 * Statut : 🧪 hérite de la validation simulateur du générique — à valider
 * sur automate réel.
 */
export class Vitek2CompactConnector extends AstmGeneriqueConnector {}
