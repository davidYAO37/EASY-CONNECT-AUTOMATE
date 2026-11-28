import { CaptureBrutConnector } from "./capture-brut";

/**
 * DIESSE Chorus Trio — immunoanalyse (ELISA) — hormones.
 *
 * Protocole propriétaire bidirectionnel sur RS-232 (manuel opérateur §5.6) :
 *  1. avant les runs : l'automate envoie une Sample-List au LIS et attend
 *     la Job-List en retour ;
 *  2. après les runs : il transmet les résultats.
 * Doc : "Chorus Trio LIS Connection Guide" (DIESSE) — à obtenir pour
 * implémenter les trames Job-List/Results.
 *
 * Phase actuelle : CAPTURE des trames brutes uniquement. Le décodage et la
 * réponse Job-List seront écrits à partir de la doc et de trames réelles.
 *
 * Statut : 📋 non opérationnel — capture terrain uniquement.
 */
export class ChorusTrioConnector extends CaptureBrutConnector {}
