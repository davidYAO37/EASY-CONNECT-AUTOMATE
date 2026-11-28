import { AstmGeneriqueConnector } from "./astm-generique";

/**
 * bioMérieux VIDAS 3 — immunoanalyseur (hormones, marqueurs cardiaques,
 * infectieux...).
 *
 * Protocole documenté (famille VIDAS/mini VIDAS) : interface LIS ASTM
 * bidirectionnelle sur RS-232 ou TCP selon la configuration de l'automate.
 *
 * Phase 6 : réutilise le décodage ASTM générique. Les codes tests bioMérieux
 * (ex. TSH, T4, PCT, NT-proBNP) se mappent vers Article côté EM via la table
 * mappings. Surcharger le décodage ici si la doc LIS VIDAS 3 révèle des
 * positions de champs spécifiques.
 *
 * Statut : 🧪 hérite de la validation simulateur du générique — à valider
 * sur automate réel.
 */
export class Vidas3Connector extends AstmGeneriqueConnector {}
