# EASY-MEDICAL CONNECT

Logiciel Windows autonome de communication entre les **automates de laboratoire**
et l'application **EASY-MEDICAL**.

Projet indépendant : dépôt, base de données locale (SQLite), installateur et
cycle de maintenance séparés d'EASY-MEDICAL.

## Fonctionnement

1. CONNECT communique avec les automates (RS-232, TCP/IP, fichiers) via des
   connecteurs par constructeur (ASTM E1381/E1394, HL7, propriétaire).
2. Les résultats sont normalisés, dédupliqués et stockés dans SQLite.
3. CONNECT expose 4 endpoints JSON locaux (`:9100`) qu'EASY-MEDICAL interroge
   via ses **Liens automates** existants — **aucune modification d'Easy Medical**.
4. Le biologiste valide les résultats dans Easy Medical, comme aujourd'hui.

Voir [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) et
[docs/API-EASY-MEDICAL.md](docs/API-EASY-MEDICAL.md) pour le contrat JSON exact.

## Démarrage

```bash
npm install
npm run dev        # moteur + endpoints JSON en mode développement
npm run build      # compilation TypeScript → dist/
npm run typecheck  # vérification de types
npm run release    # construit release/ autonome (node.exe portable + service Windows)
```

Le dossier `release/` se déploie tel quel sur le poste labo : aucun Node.js
requis, installation en service via `installer-service.bat` (voir
`installer/DEPLOIEMENT.md`).

Configurer ensuite dans Easy Medical (Liens automates) :

```
nLienNFS      : http://<pc-labo>:9100/nfs/data.json
LienHormone   : http://<pc-labo>:9100/hormones/data.json
LienVS        : http://<pc-labo>:9100/vs/data.json
LienBiochimie : http://<pc-labo>:9100/biochimie/data.json
```

## Statut

**Phases 1-5 livrées** : moteur + endpoints JSON au contrat EM + dashboard local
(`/ui/`) + session ASTM E1381 complète (ENQ/ACK/NAK/EOT, checksums, multi-trames)
+ transports série/TCP + connecteur **ASTM générique** + table de mappings par
automate + idempotence.

### Tester sans automate

```bash
npm run dev
# Dans l'UI (localhost:9100/ui) : créer un automate protocole "astm",
# transport tcp, mode "serveur", port 9101, famille voulue. Redémarrer.
node scripts/simulateur-astm.js 127.0.0.1 9101 ECH-TEST-001
# → les 3 résultats apparaissent dans Résultats et sur /biochimie/data.json
```

Connecteurs spécifiques par modèle : non implémentés (doc LIS constructeur
requise) — le connecteur générique sert de repli pour tout automate "astm".
