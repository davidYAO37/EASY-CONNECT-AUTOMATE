# Mise en service complète — EASY-MEDICAL CONNECT

Guide opérationnel pas à pas, de la machine de développement au premier
résultat validé par le biologiste dans Easy Medical.

> **Durée estimée :** ½ journée de préparation + 1 jour par automate pour la
> mise en service terrain.
>
> **Ordre conseillé :** Mindray BS-240 → HumaCount 5D → iChroma II →
> HumaSRate / Chorus / Genrui (capture puis décodage).

---

## ÉTAPE 0 — Prérequis

### Sur la machine de développement (celle-ci)

- Node.js ≥ 20 installé (v22 déjà présent ✔)
- Le projet `easy-medical-connect`

### Sur le poste du laboratoire (PC CONNECT)

- Windows 10/11, connecté au **même réseau** que les automates et que le
  serveur Easy Medical **local**
- IP fixe de préférence (les automates envoient vers cette IP)
- Droit administrateur (installation du service + pare-feu)
- Ports série COM disponibles pour les automates RS-232 (ou adaptateurs USB→série)

### Côté Easy Medical

- Easy Medical déployé **en local** (le pull ne fonctionne pas vers Vercel)
- Un compte biologiste/admin avec la permission `parametrage_actes_biologie`
- Paramétrages en place :
  - `ParametreNfs` (codes PARAMETRE du seed : WBC, RBC, HGB, HCT, MCV, MCH, MCHC, PLT,
    NEU%, NEU#, LYM%, LYM#, MON%, MON#, EOS%, EOS#, BAS%, BAS#)
  - `ParamBiochimie` (codes CodeB : GLY, CHOLT…)
  - `ActeParamLabo` (paramètres par acte)

---

## ÉTAPE 1 — Construire la release (machine de dev)

```bash
cd easy-medical-connect
npm install        # une fois
npm run release    # compile + crée release/
```

Résultat : `release/` autonome (~50 Mo). Le copier sur le PC du labo
(clé USB, partage réseau) — par exemple dans `C:\EasyMedicalConnect\`.

## ÉTAPE 2 — Premier test sur le poste labo

Double-cliquer `Lancer CONNECT.bat` → une console s'ouvre :

```
[CONNECT] Dashboard      : http://localhost:9100/ui/
```

Ouvrir `http://localhost:9100/ui/` → le dashboard doit s'afficher.
Fermer la console (Ctrl+C).

> En cas d'échec : vérifier qu'aucun autre programme n'utilise le port 9100,
> regarder l'erreur dans la console.

## ÉTAPE 3 — Installation en service Windows

Clic droit sur `installer-service.bat` → **Exécuter en tant qu'administrateur**.

La tâche planifiée `EasyMedicalConnect` démarre le moteur au boot, en compte
SYSTEM, **sans fenêtre** : la réception ne dépend plus de l'interface.

Vérifications (cmd admin) :

```
schtasks /Query /TN EasyMedicalConnect      → statut "Running"
http://localhost:9100/health                → {"status":"ok"}
```

## ÉTAPE 4 — Pare-feu

Ouvrir **en entrant** sur le réseau local :

| Port | Usage |
|---|---|
| 9100 | endpoints JSON vers Easy Medical + dashboard |
| 9101–9106 | ports d'écoute des automates (un par automate TCP) |

Pare-feu Windows → Règles de trafic entrant → Nouvelle règle → Port → TCP.

## ÉTAPE 5 — Convention des ports et tableau de câblage

Convention recommandée (modifiable dans chaque automate) :

| Automate | Famille | Protocole | Transport | Port CONNECT |
|---|---|---|---|---|
| Mindray BS-240 | biochimie | astm (ou hl7) | TCP serveur | 9101 |
| HumaCount 5D | nfs | hl7 | TCP serveur | 9102 |
| iChroma II | hormones | hl7 | TCP serveur | 9104 |
| HumaSRate 24 PT | vs | propriétaire (capture) | série COMx ou TCP | 9105 |
| Chorus Trio | hormones | propriétaire (capture) | série COMx | — |
| Genrui SA50 | biochimie | propriétaire (capture) | série COMx ou TCP | 9106 |

CONNECT = **serveur** : l'automate initie la connexion vers l'IP du PC.
(Si un automate exige le rôle serveur, configurer `mode: client` + son IP.)

## ÉTAPE 6 — Déclarer les automates dans le dashboard

`http://localhost:9100/ui/` → onglet **Automates** → **+ Nouvel automate** :

Exemple Mindray :
- ID : `bs240-01` · Nom : Mindray biochimie
- Constructeur : `mindray` · Modèle : `BS-240`
- Protocole : `astm` · Famille : `biochimie`
- Transport : `tcp` → Hôte `0.0.0.0`, Port `9101`, mode **serveur**
- ☑ actif → Enregistrer

**Redémarrer le moteur** après chaque ajout (`schtasks /End` puis `/Run`,
ou redémarrage console en mode test). L'état passe `connecte` dans le
Tableau de bord = CONNECT écoute le port (pas encore l'automate).

## ÉTAPE 7 — Côté automate : activer l'envoi LIS

Dans les réglages de chaque automate (menu LIS / Host / Communication) :

- **BS-240** : mode envoi résultats → LIS, protocole ASTM (ou HL7),
  IP du PC CONNECT, port 9101
- **HumaCount 5D** : Setup → LIS Communication → HL7, IP PC, port 9102
- **iChroma II** : Setup → Communication → Ethernet/LIS, port 9104
- **Chorus Trio / HumaSRate / Genrui** : câble RS-232 vers COMx + paramètres
  de ligne (9600/8/N/1 par défaut — vérifier dans le menu de l'automate)

## ÉTAPE 8 — La clé de jointure (LE point critique)

Un résultat n'est proposé à l'examen que si son **`idEchantillon` correspond
à un identifiant de l'examen** dans Easy Medical :

- l'automate doit recevoir comme numéro d'échantillon le **`CodePrestation`**
  (ou `NIdentificationExamen`) de l'examen EM.

Procédure recommandée au labo :

1. À la prescription, Easy Medical génère le `CodePrestation`.
2. Imprimer ce code en **étiquette code-barres** collée sur le tube.
3. **Scanner le tube à l'automate** → l'`idEchantillon` = `CodePrestation`.
4. Le résultat remonte, le rapprochement est automatique.

Vérifier sur un cas réel : si le résultat arrive dans CONNECT mais ne
pré-remplit pas l'examen EM, contrôler ce qui a été scanné (onglet
**Résultats** → colonne Échantillon) vs le `CodePrestation` EM.

## ÉTAPE 9 — Mappings codes paramètres

Onglet **Automates** → bouton **Mappings** de l'automate :

| Automate émet | Easy Medical attend |
|---|---|
| `WBC` | `WBC` (ParametreNfs.PARAMETRE) |
| `GLU` | `GLY` (ParamBiochimie.CodeB) |
| `TSH` | `TSH` (Article hormone) |

Renseigner **tous** les paramètres que l'automate envoie — se baser sur les
tables EM (Parametrage → actes de biologie). Un code sans mapping passe
tel quel. Pour la NFS, le code cible doit être l'un des 18 codes seed :
`WBC`, `RBC`, `HGB`, `HCT`, `MCV`, `MCH`, `MCHC`, `PLT`, `NEU%`, `NEU#`,
`LYM%`, `LYM#`, `MON%`, `MON#`, `EOS%`, `EOS#`, `BAS%`, `BAS#`.

## ÉTAPE 9 bis — Paramètres généraux (table `parametres`, éditables dans l'UI)

Tous les réglages d'intégration sont dans **Paramètres** (API
`GET/PUT /ui/api/parametres`) — relus à chaud, **sans redémarrage** :

| Clé | Défaut | Rôle |
|---|---|---|
| `port_json` | `9100` | Port des endpoints pull + dashboard (lu au démarrage) |
| `push_actif` | `0` | `1` = envoie chaque résultat vers le lis_server EM en plus du pull |
| `push_hote` | `127.0.0.1` | IP du serveur Easy Medical (lis_server) |
| `push_port_nfs` | `5600` | Port TCP du listener NFS d'EM |
| `push_port_vs` | `5800` | Port TCP du listener VS d'EM |
| `push_port_hormones` | `5900` | Port TCP du listener Hormones d'EM |
| `push_port_biochimie` | `7118` | Port TCP du listener Biochimie d'EM |
| `em_url` | — | URL de l'app Easy Medical (référence/documentation) |

Équivalents variables d'environnement (prioritaires, pour le déploiement) :
`CONNECT_PORT`, `CONNECT_PUSH_ACTIF`, `CONNECT_PUSH_HOTE`,
`CONNECT_PUSH_PORT_NFS|VS|HORMONES|BIOCHIMIE`.

**Choisir UN canal par site** : soit EM pull sur les endpoints JSON
(`push_actif=0`), soit CONNECT push vers le lis_server (`push_actif=1`) —
jamais les deux, sinon doublons dans EM.

## ÉTAPE 10 — Configurer Easy Medical

Dans Easy Medical → **Liens automates** :

```
nLienNFS      : http://<ip-pc-connect>:9100/nfs/data.json
LienHormone   : http://<ip-pc-connect>:9100/hormones/data.json
LienVS        : http://<ip-pc-connect>:9100/vs/data.json
LienBiochimie : http://<ip-pc-connect>:9100/biochimie/data.json
```

Tester : page import automatique → bouton **Actualiser** → le message doit
dire "Import terminé" (pas d'erreur timeout). Un timeout = problème réseau/
pare-feu ou mauvaise IP.

## ÉTAPE 11 — Test bout-en-bout AVANT les vraies machines

Sur le PC labo (moteur démarré) :

```bash
# depuis le dossier du projet, ou une copie de scripts/
node scripts/simulateur-astm.js 127.0.0.1 9101 ECH-001
```

→ onglet **Résultats** : 3 lignes biochimie apparaissent
→ dans EM, lancer l'import Biochimie → créer un examen dont le
  `CodePrestation`/identification = `ECH-001` → ouvrir la saisie résultats :
  les paramètres sont pré-remplis → valider comme d'habitude.

## ÉTAPE 12 — Mise en service par automate (terrain)

Pour **chaque** automate, dans l'ordre :

1. Câbler + régler l'envoi LIS (étape 7)
2. Déclarer dans CONNECT (étape 6) + mappings (étape 9)
3. Lancer **un échantillon réel** avec code-barres CodePrestation
4. Vérifier : Journal CONNECT (trames) → Résultats → import EM → pré-remplissage
5. Contrôler 3-5 échantillons, puis déclarer l'automate opérationnel

Pour Chorus/HumaSRate/Genrui : même procédure mais en **mode capture** —
le Journal montre les trames brutes ; on en déduit le protocole (voir
docs/CONNECTEURS.md § Mode capture).

## ÉTAPE 13 — Exploitation quotidienne

- Le biologiste travaille **comme avant** : import → saisie pré-remplie →
  vérification → validation. CONNECT ne change pas son circuit.
- Onglet **Journal** : premières traces en cas de doute.
- Onglet **Résultats** : tout ce qui a transité, état par ligne.
- Sauvegarder `data/connect.sqlite` régulièrement (historique local).

## Dépannage rapide

| Symptôme | Vérifier |
|---|---|
| Automate `deconnecte` | service démarré ? port déjà pris ? redémarrage après ajout ? |
| Aucune trame au journal | automate envoie-t-il ? IP/port côté automate ? pare-feu ? |
| Trames mais 0 résultat | protocole mal choisi (astm vs hl7) → regarder la trame |
| Résultat sans examen EM | `idEchantillon` ≠ `CodePrestation` → procédure code-barres |
| Import EM timeout | EM local joignable ? URL LienAutomate ? port 9100 ouvert ? |
| Paramètre mal nommé | mapping manquant → onglet Mappings |
