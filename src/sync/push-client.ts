/**
 * MODE PUSH (optionnel — Phase 7+).
 *
 * Le mode par défaut est le PULL : Easy Medical interroge les endpoints
 * locaux de CONNECT (src/server/json-endpoints.ts) — zéro modification du
 * code d'Easy Medical, conforme à la règle absolue.
 *
 * Le PUSH nécessiterait une nouvelle route côté Easy Medical
 * (ex: POST /api/automates/{type}/push) sécurisée par un secret partagé,
 * sur le modèle du webhook Wave (lib/wave.ts, WAVE_WEBHOOK_SECRET).
 * À n'activer que si l'utilisateur accepte d'ajouter cette route.
 */
export {};
