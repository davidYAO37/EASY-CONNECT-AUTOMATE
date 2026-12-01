/**
 * Seed des mappings par défaut du DIESSE CHORUS TRIO.
 *
 * La trame résultat transporte un code test court (champ TestDesc ≤ 7 car.).
 * Ce script remplit la table `mappings` : code automate → désignation complète
 * (telle qu'attendue côté Easy Medical / catalogue réactifs).
 *
 * ⚠ Les codes non confirmés par le manuel sont des formes PROBABLES dérivées
 *    des désignations du catalogue — à ajuster dans l'UI (Automates → ⇄
 *    Mappings) dès les premières trames réelles. Un code inconnu passe tel
 *    quel sans bloquer l'import.
 *
 * Usage :
 *   npx tsx scripts/seed-mappings-chorus.ts [automateId] [famille]
 *   défaut : chorus-01 hormones
 */
import { db, journal } from "../src/db/database";

const automateId = process.argv[2] ?? "chorus-01";
const famille = process.argv[3] ?? "hormones";

const MAPPINGS: Record<string, string> = {
  // — Confirmés par les exemples du manuel LIS —
  "SS-B": "CHORUS SS-B",
  "aF-C": "CHORUS INTRINSIC FACTOR",
  "CMVG": "CHORUS CYTOMEGALOVIRUS IGG",
  "EBV": "CHORUS EPSTEIN BARR EBNA IGG",

  // — Autoimmunité rheumathology / vasculitis / thyroid / diabetes / thrombosis —
  "ANA-8": "CHORUS ANA-8",
  "ANA-SCR": "CHORUS ANA SCREEN",
  "ENA-6S": "CHORUS ENA-6 S",
  "SM": "CHORUS-SM",
  "SS-A": "CHORUS SS-A",
  "SCL-71": "CHORUS SCL-71",
  "CENP-B": "CHORUS CENP-B",
  "JO-1": "CHORUS JO-1",
  "DSDNA-G": "CHORUS DSDNA-G",
  "DSDNA-M": "CHORUS DSDNA-M",
  "ACCP": "CHORUS ANTI-CCP",
  "RIF-G": "CHORUS RIF-G",
  "RIF-M": "CHORUS RIF-M",
  "U1-70": "CHORUS U1-70 RNP",
  "SNRNP-C": "CHORUS SN RNP-C",
  "PR3": "CHORUS PR3",
  "MPO": "CHORUS MPO",
  "GBM": "CHORUS GBM",
  "INTFACT": "CHORUS INTRINSIC FACTOR",
  "A-TG": "CHORUS A-TG",
  "A-TPO": "CHORUS A-TPO",
  "TG": "CHORUS TG",
  "AMA-M2": "CHORUS AMA-M2",
  "GLIA-A": "CHORUS GLIADIN-A",
  "GLIA-G": "CHORUS GLIADIN-G",
  "INSULIN": "CHORUS INSULIN",
  "ACL-G": "CHORUS CARDIOLIPIN-G",
  "ACL-M": "CHORUS CARDIOLIPIN-M",
  "B2GP-G": "CHORUS ß2-GLYCOPROTEIN-G",
  "B2GP-M": "CHORUS ß2-GLYCOPROTEIN-M",

  // — Hormones : codes exacts attendus par EM
  //   (app/api/laboratoire/automate/resultats/route.ts — champ `article`) —
  "FSH": "FSH",          // prestation EM : FSH
  "PRL": "PLR",          // prestation EM : PROLACTINE
  "LH": "LH",            // prestation EM : LH
  "PSA": "PSA",          // prestation EM : PSA TOTALE
  "F-PSA": "F-PSA",      // prestation EM : PSA LIBRE
  "TSH": "TSH",          // prestation EM : TSH / TSH ULTRASENSIBLE
  "TESTO": "TESTO",      // prestation EM : TESTOSTERONE
  "AFP": "AFP",          // prestation EM : ALPHA FOETO PROTEINE
  "HBA1C": "HBA1C",      // prestation EM : HEMOGLOBINE GLYQUEE
  "??-HCG": "??-HCG",    // prestation EM : BETA - HCG
  "FT3": "FT3",
  "FT4": "FT4",
  "T3": "T3",
  "T4": "T4",

  // — Maladies infectieuses —
  "ADVIGG": "CHORUS ADENOVIRUS IGG",
  "ADVIGA": "CHORUS ADENOVIRUS IGA",
  "CMVM": "CHORUS CYTOMEGALOVIRUS IGM",
  "CMVA": "CHORUS CYTOMEGALOVIRUS IGG AVIDITY",
  "HSV12M": "CHORUS HERPES SIMPLEX 1+2 IGM",
  "HSV1G": "CHORUS HSV 1 IGG RECOMBINANT",
  "HSV12G": "CHORUS HSV 1-2 IGG RECOMBINANT",
  "HSV2G": "CHORUS HSV 2 IGG RECOMBINANT",
  "RSIGA": "CHORUS RESPIRATORY SYNCYTIAL VIRUS IGA",
  "RSIGG": "CHORUS RESPIRATORY SYNCYTIAL VIRUS IGG",
  "RUBG": "CHORUS RUBELLA IGG",
  "RUBM": "CHORUS RUBELLA IGM",
  "RUBA": "CHORUS RUBELLA IGG AVIDITY",
  "TXPG": "CHORUS TOXOPLASMA IGG",
  "TXPM": "CHORUS TOXOPLASMA IGM",
  "TXPA": "CHORUS TOXOPLASMA IGA",
  "TXPAV": "CHORUS TOXOPLASMA IGG AVIDITY",
  "HPA": "CHORUS HELICOBACTER PYLORI IGA",
  "HPG": "CHORUS HELICOBACTER PYLORI IGG",
  "TREG": "CHORUS TREPONEMA IGG",
  "TREM": "CHORUS TREPONEMA IGM",
  "SYPHS": "CHORUS SYPHILIS SCREEN RECOMBINANT",
  "MYCA": "CHORUS MYCOPLASMA PNEUMONIAE IGA",
  "MYCG": "CHORUS MYCOPLASMA PNEUMONIAE IGG",
  "MYCM": "CHORUS MYCOPLASMA PNEUMONIAE IGM",
  "EBNAG": "CHORUS EPSTEIN BARR EBNA IGG",
  "VCAG": "CHORUS EPSTEIN BARR VCA IGG",
  "VCAM": "CHORUS EPSTEIN BARR VCA IGM",
  "EAG": "CHORUS EPSTEIN BARR EARLY ANTIGEN IGG",
  "EAM": "CHORUS EPSTEIN BARR EARLY ANTIGEN IGM",
  "LEGG": "CHORUS LEGIONELLA PNEUMOPH. 1-6 IGG",
  "LEGM": "CHORUS LEGIONELLA PNEUMOPH. 1-6 IGM",
  "LEGAG": "CHORUS LEGIONELLA URINARY ANTIGEN",
  "MSLG": "CHORUS MEASLES IGG",
  "MSLM": "CHORUS MEASLES IGM",
  "MUMPG": "CHORUS MUMPS IGG",
  "MUMPM": "CHORUS MUMPS IGM",
  "TOSCG": "CHORUS TOSCANA VIRUS IGG",
  "TOSCM": "CHORUS TOSCANA VIRUS IGM",
  "VZVG": "CHORUS VARICELLA IGG",
  "VZVM": "CHORUS VARICELLA IGM",
  "INFAG": "CHORUS INFLUENZA A IGG",
  "INFAA": "CHORUS INFLUENZA A IGA",
  "INFBG": "CHORUS INFLUENZA B IGG",
  "INFBA": "CHORUS INFLUENZA B IGA",

  // — Infectious diseases / chlamydiae / antigènes —
  "BRUIGG": "BRUCELLA IGG",
  "BRUIGM": "BRUCELLA IGM",
  "DENIGG": "DENGUE IGG",
  "DENIGM": "DENGUE IGM",
  "ZIKIGG": "ZIKA IGG",
  "ZIKIGM": "ZIKA IGM",
  "LISIGG": "LISTERIA MONOCYTOGENES IGG",
  "LEPIGG": "LEPTOSPIRA IGG",
  "LEPIGM": "LEPTOSPIRA IGM",
  "PARIGG": "PARVOVIRUS IGG",
  "PARIGM": "PARVOVIRUS IGM",
  "TBVIGG": "TICK-BORNE ENCEPHALITIS TBEV IGG",
  "TBVIGM": "TICK-BORNE ENCEPHALITIS TBEV IGM",
  "BORIGG": "BORDETELLA IGG",
  "BORIGM": "BORDETELLA IGM",
  "TOXCAG": "TOXOCARA IGG",
  "CHLIGG": "CHLAMIDIAE TRACHOMATIS IGG",
  "CHLIGA": "CHLAMIDIAE TRACHOMATIS IGA",
  "PNEUMO": "PNEUMOCOCCUS",
  "HPAG": "H. PYLORI AG",
  "NORO": "NOROVIRUS",
  "CDIFTB": "C. DIFFICILE TOXIN A/B",
  "CDIFGDH": "C. DIFFICILE GDH",
  "CALPROT": "CHORUS CALPROTECTIN",
};

const stmt = db.prepare(
  `INSERT OR IGNORE INTO mappings (automate_id, famille, code_automate, code_em)
   VALUES (?, ?, ?, ?)`
);

let insere = 0;
for (const [automate, em] of Object.entries(MAPPINGS)) {
  insere += stmt.run(automateId, famille, automate, em).changes;
}

console.log(`${insere} mapping(s) inséré(s) pour ${automateId} (${famille}) — ${Object.keys(MAPPINGS).length} définis`);
journal("info", automateId, `Seed mappings Chorus : ${insere}/${Object.keys(MAPPINGS).length} inséré(s)`);
