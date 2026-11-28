# Contrat JSON EASY-MEDICAL — extrait du code réel

Source de vérité : `app/api/automates/*/import/route.ts` et
`app/api/laboratoire/automate/resultats/route.ts` du dépôt EASY-MEDICAL.

CONNECT sert ces tableaux JSON en `GET` sur ses 4 endpoints. Les URLs sont
configurées dans Easy Medical via **Liens automates** (`LienAutomate`) :

| Champ EM | URL à configurer |
|---|---|
| `nLienNFS` | `http://<pc-labo>:9100/nfs/data.json` |
| `LienHormone` | `http://<pc-labo>:9100/hormones/data.json` |
| `LienVS` | `http://<pc-labo>:9100/vs/data.json` |
| `LienBiochimie` | `http://<pc-labo>:9100/biochimie/data.json` |

## Clés de jointure (critique)

Les résultats sont rapprochés de l'examen côté EM par `automate/resultats` :

- **NFS** : `idEchantillon` → `CodePrestation`, matché contre le **nom de la
  prestation** (`"NUMERATION FORMULE SANGUINE (NFS)"`) ou `idHospitalisation`.
- **VS** : `numDossier` → `CodePrestation` (même logique, prestation
  `"VITESSE DE SEDIMENTATION"`).
- **Hormones** : `NumPatient` → `CodePrestation` ; `Article` matché **par nom**
  contre une liste figée (PSA, F-PSA, ??-HCG, TESTO, TSH, FSH, AFP, LH, PLR, HBA1C).
- **Biochimie** : `id_patient` (depuis `idPatient`) matché contre la
  prestation / `idHospitalisation` ; `chim` matché contre
  **`ParamBiochimie.CodeB`** (insensible à la casse) → remplacé par `LibelleB`.

> Recommandation opérationnelle : imprimer `CodePrestation` en code-barres sur
> le tube et le scanner à l'automate, ou aligner `NIdentificationExamen` /
> `idEchantillon` sur la numérotation du labo.

## NFS — `GET /nfs/data.json` → `NfsResultatJson[]`

| Champ | Type | Note |
|---|---|---|
| `parametres` | string | DOIT égaler `ParametreNfs.PARAMETRE` côté EM |
| `plageRef` | string | `"min-max"` (split sur `-`) |
| `nom`, `prenom` | string | |
| `ages` | string\|number | |
| `sexe` | string | `"F"` / autre (utilisé pour les plages EM) |
| `numDossier` | string | |
| `idNfs` | string | |
| `dateAnalyse` | string | |
| `service` | string | |
| `idEchantillon` | string | **jointure** |
| `diagnostic`, `status` | string | |
| `unite` | string | |
| `resultat` | string\|number | |
| `id` | string\|number | |

## VS — `GET /vs/data.json` → `VsResultatJson[]`

| Champ | Type | Note |
|---|---|---|
| `parametres` | string | `"Vs(18°)"` → 1ERE HEURE ; `"KATZ"` → 2EME HEURE ; autres valeurs ignorées |
| `resultat` | string | peut contenir `valeur\flag` — seul le préfixe est conservé |
| `id` | string\|number | |
| `unite` | string | |
| `dateVitesse` | string | parsée en Date |
| `numDossier` | string | **jointure** |

## Hormones — `GET /hormones/data.json` → `HormoneResultatJson[]`

| Champ | Type | Note |
|---|---|---|
| `Status` | string | |
| `DateHormone` | string | |
| `Id` | string\|number | |
| `NumPatient` | string | **jointure** |
| `Article` | string | uppercasé ; liste de correspondance figée côté EM |
| `Echantillon` | string | |
| `Resultat` | string\|number | |
| `Unite` | string | |
| `Plage` | string | `"min-max"` |

## Biochimie — `GET /biochimie/data.json` → `BiochimieResultatJson[]`

| Champ | Type | Note |
|---|---|---|
| `type_echantillon`, `cdbar`, `service` | string | |
| `sexe`, `ages`, `date_naissance` | string\|number | |
| `date_analyse` | string | |
| `diagnostic` | string | |
| `idPatient` | string | jointure patient |
| `medecins` | string | |
| `chim` | string | **code → `ParamBiochimie.CodeB`** |
| `resultat` | string\|number | |
| `unite`, `marque`, `plage` | string | |
| `idBiochimie` | string\|number | |
| `idEchantillon` | string | **jointure** |

## Comportement côté Easy Medical

- Chaque `POST /api/automates/{type}/import` fait `deleteMany` puis réinsère
  tout ce que renvoie l'endpoint → CONNECT peut renvoyer tout l'historique
  sans risque de doublon côté EM (mais l'historique EM est volatile, limitation
  connue du design actuel).
- Timeout EM : **8 s** par appel — les endpoints CONNECT doivent répondre vite
  (lecture SQLite locale, pas de problème).
- La validation reste manuelle : `automate/resultats` pré-remplit, le
  biologiste enregistre via `/api/laboratoire/enregistrer`.
