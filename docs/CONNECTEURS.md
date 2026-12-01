# Matrice des connecteurs

Règle absolue : **aucun connecteur n'est implémenté sans la documentation LIS
officielle du constructeur ni validé sans test réel.** Statuts :

- `📋 à documenter` — doc LIS non obtenue
- `🧪 simulateur` — décodage générique testé sur simulateur, à valider sur machine
- `🔧 en cours` — doc obtenue, implémentation en cours
- `✅ opérationnel` — validé sur automate réel

## Socles génériques

| Connecteur | Protocole | Transport | Statut |
|---|---|---|---|
| `astm-generique.ts` | ASTM E1381/E1394 | série + TCP | 🧪 simulateur |
| `hl7-generique.ts` | HL7 v2 ORU^R01 sur MLLP | TCP | 🧪 simulateur |

Tout automate déclaré `protocole: astm` ou `hl7` sans connecteur spécifique
utilise le générique correspondant (journalisé "à valider").

## Flotte réelle du laboratoire

| Automate | Famille EM | Protocole | Transport | Doc officielle | Connecteur | Statut |
|---|---|---|---|---|---|---|
| **HUMAN HumaCount 5D** | nfs | HL7 v2.3.1 bidirectionnel | TCP/IP | *HumaCount 5D LIS Interface Manual* (existe) | `humacount-5d.ts` 🧪 | tester sur machine |
| **Mindray BS-240** | biochimie | HL7 v2.3.1 **ou** ASTM E1381/E1394, bidirectionnel | série 9600-38400 ou TCP | *BS-240 LIS Interface Manual V3.0* (existe) | `mindray-bs240.ts` 🧪 | tester sur machine |
| **Boditech iChroma II** | hormones | HL7 v2 (doc "iChroma II HL7 Protocol") ; variante série propriétaire `|` délimité | TCP (LAN) ; RS-232 possible | *iChroma II HL7 Protocol* + *LIS Protocol For iChroma2* (existent) | `ichroma-ii.ts` 🧪 | tester sur machine |
| **DIESSE Chorus Trio** | hormones | propriétaire (Sample-List → Job-List → Results) | RS-232 | *Chorus Trio LIS Connection Guide* (à obtenir) | `chorus-trio.ts` 📋 capture | trames réelles à collecter |
| **HUMAN HumaSRate 24 PT** | vs | à confirmer | série (probable) | à demander à HUMAN | `humasrate-24pt.ts` 📋 capture | trames réelles à collecter |
| **Genrui FA50 / SA50** | biochimie/hormones (protéines spécifiques) | à confirmer | série/TCP (probable) | à demander à Genrui | `genrui-sa50.ts` 📋 capture | trames réelles à collecter |
| **bioMérieux VITEK 2 Compact** | bactériologie (⚠️ hors des 4 familles EM) | ASTM E1381/E1394 bidirectionnel | liaison hôte via PC embarqué | *VITEK 2 Host Interface* (à confirmer) | `vitek-2-compact.ts` 🧪 | trancher la famille EM + tester |
| **bioMérieux VIDAS 3** | hormones | ASTM bidirectionnel | RS-232 ou TCP selon config | doc LIS VIDAS 3 (à confirmer) | `vidas-3.ts` 🧪 | tester sur machine |

> **VITEK 2** : les résultats bactériologie (identification + CMI par
> antibiotique) ne correspondent à aucune des 4 familles du contrat EM
> (`nfs`, `biochimie`, `hormones`, `vs`). Avant mise en service, trancher
> si Easy Medical a un module bactério / un autre contrat d'import, ou si
> le VITEK 2 reste hors périmètre CONNECT.

> **Clés du registre** : `cleConnecteur()` normalise constructeur et modèle
> (minuscules, sans accents, sans espaces ni tirets) — `BS-240`/`BS240`,
> `SA50`/`SA-50`, `bioMérieux`/`Biomerieux` sont équivalents. Orthographier
> le modèle comme sur la plaque signalétique suffit.

## Mode capture (`capture-brut.ts`)

Les 3 connecteurs propriétaires ouvrent le transport configuré et consignent
**toutes les trames brutes** dans le journal (onglet Journal de l'UI) et
`message_brut` — sans produire de résultat. Procédure terrain :

1. Câbler l'automate, le configurer en envoi LIS vers CONNECT.
2. Lancer un échantillon → les trames apparaissent dans le Journal.
3. Analyser les trames : si elles contiennent `ENQ/STX/ETX` (ASTM) ou
   `MSH|` (HL7), basculer l'automate sur le protocole correspondant — le
   connecteur générique prend le relais immédiatement.
4. Sinon, joindre les trames + la doc LIS pour écrire le décodeur dédié.

## Ordre de travail suggéré

1. **Mindray BS-240** — ASTM générique déjà testé ; probablement fonctionnel
   tel quel une fois le câble/port configurés. Premier candidat terrain.
2. **HumaCount 5D** — HL7 générique testé ; vérifier les positions OBX/OBR
   propres à HUMAN avec le manuel.
3. **iChroma II** — doc propriétaire disponible en ligne ("LIS Protocol For
   iChroma2") → connecteur dédié réalisable.
4. **VIDAS 3** — ASTM documenté pour la famille VIDAS ; vérifier la
   configuration port (série vs TCP) sur la machine.
5. **Chorus Trio** — doc "LIS Connection Guide" nécessaire (échange
   bidirectionnel Sample-List/Job-List).
6. **HumaSRate 24 PT** + **Genrui FA50/SA50** — obtenir les docs auprès
   d'HUMAN/Genrui.
7. **VITEK 2 Compact** — trancher d'abord la question de la famille EM
   (bactériologie hors contrat actuel), puis obtenir la doc Host Interface.

## Correspondance famille automate → famille Easy Medical

- Hématologie (HumaCount 5D) → `nfs`
- Biochimie (BS-240) → `biochimie`
- Immunoanalyse (Chorus Trio, iChroma II) → `hormones`
- VS (HumaSRate) → `vs`
- Protéines spécifiques (SA50) → `biochimie` ou `hormones` selon paramètres

## Mapping des codes paramètres

Codes émis par l'automate → codes attendus par Easy Medical, via la table
`mappings` éditable dans l'UI par automate :

- NFS : `code_parametre` → `ParametreNfs.PARAMETRE`. Les 18 codes présents
  dans le seed Easy Medical sont `WBC`, `RBC`, `HGB`, `HCT`, `MCV`, `MCH`,
  `MCHC`, `PLT`, `NEU%`, `NEU#`, `LYM%`, `LYM#`, `MON%`, `MON#`, `EOS%`,
  `EOS#`, `BAS%`, `BAS#`. Chaque `code_em` NFS doit être l'un de ces codes
  (ex. alias automate `PLQ` → `PLT`). Si l'automate émet déjà un code de cette
  liste, il peut être transmis tel quel. `GB` et `PLQ` ne sont pas des codes
  `PARAMETRE` de ce seed.
- Biochimie : `chim` → `ParamBiochimie.CodeB` — codes réactifs
  (ex. `GLU` → `Glu-H`, `CHOL` → `TC`, `CREA` → `CREA-J`, `GGT` → `y-GT`)
- Hormones : `Article` → liste figée EM (PSA, TSH, FSH, LH, AFP, TESTO, F-PSA,
  PLR, HBA1C, ??-HCG)
- VS : `parametres` → `"Vs(18°)"` / `"KATZ"`

## Jointure échantillon → examen Easy Medical

L'`idEchantillon` (O-2 en ASTM, OBR-3 en HL7) doit égaler le `CodePrestation`
ou `NIdentificationExamen` côté Easy Medical. Recommandation : code-barres du
CodePrestation sur le tube, scanné à l'automate.
