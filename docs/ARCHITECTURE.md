# EASY-MEDICAL CONNECT — Architecture

Passerelle Windows autonome entre les automates de laboratoire et EASY-MEDICAL.
Dépôt, base de données, installateur et cycle de vie **totalement séparés** d'EASY-MEDICAL.

## Vue d'ensemble

```
┌─────────────┐  ASTM/HL7   ┌──────────────────────────┐   HTTP GET    ┌──────────────┐
│  AUTOMATES  │  série/TCP  │  EASY-MEDICAL CONNECT    │   (pull JSON) │ EASY-MEDICAL │
│             │────────────▶│  sur le poste du labo    │◀──────────────│  (Vercel/    │
│ Mindray     │             │  - connecteurs           │               │   on-prem)   │
│ Sysmex      │             │  - parseurs ASTM/HL7     │               │              │
│ SNIBE ...   │             │  - file SQLite           │               │  LienAutomate│
└─────────────┘             │  - endpoints JSON :9100  │               │  → imports   │
                            └──────────────────────────┘               └──────────────┘
```

- **Pull (défaut)** : CONNECT expose `GET /{nfs|vs|hormones|biochimie}/data.json` au
  contrat exact des routes `/api/automates/*/import`. **Zéro modification d'Easy Medical.**
- **Push (optionnel)** : nécessiterait une nouvelle route push côté Easy Medical
  (secret partagé, style webhook Wave). Non implémenté par défaut.
- CONNECT **ne se connecte jamais à MongoDB** et **ne valide jamais** un résultat :
  le biologiste valide dans Easy Medical comme aujourd'hui.

## Structure

```
easy-medical-connect/
├── src/
│   ├── main/index.ts            # entrée du moteur (tourne en continu)
│   ├── core/
│   │   └── device-manager.ts    # orchestration, idempotence, persistance
│   ├── protocols/
│   │   ├── astm/parser.ts       # enregistrements E1394 (H/P/O/R/L)
│   │   └── hl7/parser.ts        # segments ORU^R01 (MSH/PID/OBR/OBX)
│   ├── transport/
│   │   ├── serial.ts            # RS-232 + handshake E1381 (ENQ/ACK/EOT)
│   │   └── tcp.ts               # Ethernet + trames MLLP (VT/FS)
│   ├── connectors/
│   │   └── base-connector.ts    # contrat commun des connecteurs
│   ├── db/database.ts           # SQLite (resultats, journaux, parametres, mappings)
│   ├── server/json-endpoints.ts # endpoints GET consommés par Easy Medical
│   ├── sync/push-client.ts      # mode push (optionnel, non actif)
│   ├── types/                   # contrat JSON EM + résultat normalisé
│   └── ui/
│       ├── api.ts               # API REST locale /ui/api (CRUD automates, résultats…)
│       └── public/index.html    # dashboard web autonome (zéro dépendance externe)
├── docs/
│   ├── ARCHITECTURE.md
│   ├── API-EASY-MEDICAL.md      # contrat JSON exact des 4 endpoints
│   └── CONNECTEURS.md           # matrice automates / protocoles / statut
├── data/                        # SQLite (git-ignoré)
└── package.json
```

## Technologies

| Couche | Choix | Rôle |
|---|---|---|
| Runtime | Node.js ≥ 20, TypeScript strict | moteur |
| UI | Electron + React + Bootstrap (Phase 2) | supervision Windows |
| Série | `serialport` | RS-232/USB |
| Réseau | `net` (Node) | TCP + MLLP |
| Stockage | `better-sqlite3` (WAL) | file hors-ligne, historique |
| Endpoints | `express` | JSON servi à Easy Medical |

## Sécurité

- Aucune donnée médicale validée : CONNECT transmet les valeurs brutes de l'automate.
- Idempotence : empreinte SHA-256 par résultat (`INSERT OR IGNORE`) — aucun doublon.
- Message brut conservé en base pour audit.
- Secrets locaux (futures clés push) stockés chiffrés, jamais en clair.
- Port JSON limité au réseau local du labo (bind configurable ; prévoir allowlist IP).

## Fonctionnement hors-ligne

SQLite (WAL) conserve tous les résultats. Si Easy Medical est injoignable, les lignes
restent `en_attente` et sont servies à la prochaine interrogation — le modèle pull est
naturellement tolérant aux coupures.

## Interface (Phase 2 — livrée)

Dashboard web local sur `http://localhost:<port>/ui/` — choisi plutôt qu'Electron :
le moteur reste un service Windows sans fenêtre (la fermeture de l'interface
n'interrompt jamais la réception). Electron pourra être ajouté plus tard comme
simple coquille pointant sur cette URL.

Onglets : Tableau de bord (compteurs par famille + état des automates), Automates
(CRUD, test, **table de mapping code automate → code EM**), Résultats (filtres),
Journal, Paramètres (port JSON, future config push).

Les automates se configurent en base (`automates` + `mappings`) ; au démarrage,
`DeviceManager.chargerAutomates()` instancie les connecteurs connus du registre
(`connectors/registry.ts`) — un automate sans connecteur implémenté est conservé
en config mais n'est pas démarré.

## Mode Vercel (à trancher)

Le pull ne fonctionne que pour Easy Medical déployé **sur le réseau local**.
Pour une instance **Vercel**, prévoir le mode push (`src/sync/push-client.ts`)
vers une nouvelle route `/api/automates/{type}/push` côté EM (secret partagé
en en-tête, style webhook Wave) — nécessite un ajout minimal dans Easy Medical.
