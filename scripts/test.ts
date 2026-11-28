import assert from "node:assert/strict";
import { cleConnecteur, fabriquerConnecteur } from "../src/connectors/registry";
import { ConfigAutomate } from "../src/connectors/base-connector";
import { AstmSession, ENQ, EOT, ACK, NAK } from "../src/protocols/astm/session";
import { decouperEnregistrements, extraireResultats } from "../src/protocols/astm/parser";
import { construireMessage } from "../src/sync/em-push";
import { ResultatNormalise } from "../src/types/resultat";

/**
 * Tests de non-régression CONNECT — lancés par `npm test` (tsx, aucune
 * dépendance supplémentaire). Couvre :
 *  - la normalisation des clés du registre de connecteurs ;
 *  - la résolution constructeur:modele → connecteur (toutes les variantes
 *    d'orthographe observées sur les plaques signalétiques du labo) ;
 *  - la session ASTM E1381 (ENQ/ACK/checksum/EOT, multi-trames) ;
 *  - le parseur E1394 générique (records P/O/R).
 */

function config(constructeur: string, modele: string): ConfigAutomate {
  return {
    id: "test",
    nom: modele,
    constructeur,
    modele,
    protocole: "astm",
    famille: "biochimie",
    transport: "serial",
    transportConfig: {},
    actif: true,
  };
}

let passes = 0;
function test(nom: string, fn: () => void): void {
  try {
    fn();
    passes++;
    console.log(`  ok   ${nom}`);
  } catch (e) {
    console.error(`  FAIL ${nom} : ${String(e)}`);
    process.exitCode = 1;
  }
}

// ── Registre ──────────────────────────────────────────────────────────

test("cleConnecteur normalise accents, espaces et tirets", () => {
  assert.equal(cleConnecteur("bioMérieux", "VITEK 2 Compact"), "biomerieux:vitek2compact");
  assert.equal(cleConnecteur("Human", "HumaSRate 24 PT"), "human:humasrate24pt");
  assert.equal(cleConnecteur("Mindray", "BS-240"), "mindray:bs240");
});

test("connecteurs spécifiques résolus pour toute la flotte réelle", () => {
  const attendus: Array<[string, string, string]> = [
    ["bioMérieux", "VITEK 2 Compact", "Vitek2CompactConnector"],
    ["bioMérieux", "VIDAS 3", "Vidas3Connector"],
    ["Genrui", "FA50", "GenruiSa50Connector"],
    ["Genrui", "SA-50", "GenruiSa50Connector"],
    ["Mindray", "BS240", "MindrayBs240Connector"],
    ["Human", "HumaCount 5D", "HumaCount5DConnector"],
    ["Diesse", "Chorus Trio", "ChorusTrioConnector"],
    ["Human", "HumaSRate 24PT", "HumaSRate24PtConnector"],
    ["Boditech", "iChroma II", "IChroma2Connector"],
  ];
  for (const [c, m, classe] of attendus) {
    const conn = fabriquerConnecteur(config(c, m));
    assert.equal(conn?.constructor.name, classe, `${c} ${m}`);
  }
});

test("automate inconnu en protocole astm → repli générique", () => {
  const conn = fabriquerConnecteur(config("Inconnu", "X-1"));
  assert.equal(conn?.constructor.name, "AstmGeneriqueConnector");
});

// ── Session ASTM E1381 ────────────────────────────────────────────────

test("session E1381 : ENQ→ACK, trames→ACK, message complet à ETX", () => {
  const s = new AstmSession();
  const reponses: number[] = [];
  const messages: string[] = [];
  s.on("reponse", (b: Buffer) => reponses.push(b[0]));
  s.on("message", (m: string) => messages.push(m));

  s.feed(Buffer.from([ENQ]));
  s.feed(AstmSession.tramer("H|\\^&|||HOST", 1, false)); // trame intermédiaire
  s.feed(AstmSession.tramer("L|1|N", 2, true));          // trame finale
  s.feed(Buffer.from([EOT]));

  assert.deepEqual(reponses, [ACK, ACK, ACK]);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /H\|/);
  assert.match(messages[0], /L\|1\|N/);
});

test("session E1381 : checksum invalide → NAK", () => {
  const s = new AstmSession();
  const reponses: number[] = [];
  s.on("reponse", (b: Buffer) => reponses.push(b[0]));
  s.on("erreur", () => {});

  s.feed(Buffer.from([ENQ]));
  const mauvaise = AstmSession.tramer("H|x", 1, true);
  mauvaise[mauvaise.length - 4] = 0x30; // corrompt le 1er caractère du checksum
  s.feed(mauvaise);

  assert.deepEqual(reponses, [ACK, NAK]);
});

// ── Parseur E1394 ─────────────────────────────────────────────────────

test("extraireResultats : records P/O/R → résultats normalisés", () => {
  const msg = [
    "H|\\^&|||HOST",
    "P|1||PID-001||DOE^JOHN",
    "O|1|ECH-001||^^^GLU",
    "R|1|^^^GLU|5.6|mmol/L|3.9-6.1|N",
    "L|1|N",
  ].join("\n");
  const recs = decouperEnregistrements(msg);
  assert.equal(recs.length, 5);
  const res = extraireResultats(recs);
  assert.equal(res.length, 1);
  assert.equal(res[0].codeParametre, "GLU");
  assert.equal(res[0].valeur, "5.6");
  assert.equal(res[0].idEchantillon, "ECH-001");
  assert.equal(res[0].idPatient, "PID-001");
});

// ── Push EM (positions de champs du lis_server décompilé) ─────────────

function res(famille: ResultatNormalise["famille"], code: string, valeur: string): ResultatNormalise {
  return {
    empreinte: "", automateId: "t", famille, idEchantillon: "ECH-1",
    idPatient: "PAT-1", nomPatient: "KOUAME", prenomPatient: "AFFI",
    sexePatient: "F", codeParametre: code, valeur, unite: "g/L",
    plageReference: "0.7-1.1", dateAnalyse: new Date(2026, 10, 23, 8, 30, 0),
  };
}

test("push NFS : positions PID/OBR/OBX conformes au parseur EM", () => {
  const l = construireMessage("nfs", [res("nfs", "GB", "5.2")]);
  const pid = l[0].split("|");
  const obr = l[2].split("|");
  const obx = l[4].split("|");
  assert.equal(pid[3], "PAT-1");
  assert.equal(pid[5], "KOUAME^AFFI");
  assert.equal(pid[pid.length - 1], "F");          // sexe = dernier champ
  assert.equal(obr[1], "1" ); assert.equal(obr[3], "ECH-1");
  assert.equal(obr[7], "20261123083000");          // yyyyMMddHHmmss
  assert.equal(obx[1], "7");                       // params en OBX 7..35
  assert.equal(obx[3].split("^")[1], "GB");
  assert.equal(obx[5], "5.2"); assert.equal(obx[6], "g/L"); assert.equal(obx[7], "0.7-1.1");
});

test("push Biochimie : OBR[15] présent, OBX chim=[4]", () => {
  const l = construireMessage("biochimie", [res("biochimie", "GLY", "1.32")]);
  const obr = l[1].split("|");
  const obx = l[2].split("|");
  assert.ok(obr.length > 15, "OBR doit avoir un index 15 (lu sans garde par EM)");
  assert.equal(obr[3], "ECH-1"); assert.equal(obr[8], "20261123083000");
  assert.equal(obx[4], "GLY"); assert.equal(obx[5], "1.32");
  assert.equal(obx[6], "g/L"); assert.equal(obx[8], "0.7-1.1");
});

test("push VS : OBR[9] présent, OBX ESR avec date en [14]", () => {
  const l = construireMessage("vs", [res("vs", "Vs(18°)", "12")]);
  const obr = l[0].split("|");
  const obx = l[1].split("|");
  assert.ok(obr.length > 9);
  assert.equal(obx[4], "ESR");
  assert.equal(obx[5], "12"); assert.equal(obx[10], "12");
  assert.equal(obx[14], "20261123083000");
});

test("push Hormones : OBR article=[6], date dd-MM-yyyy HH:mm:ss en [7]", () => {
  const l = construireMessage("hormones", [res("hormones", "TSH", "2.1")]);
  const obr = l[0].split("|");
  const obx = l[1].split("|");
  assert.equal(obr[3], "ECH-1"); assert.equal(obr[6], "TSH");
  assert.equal(obr[7], "23-11-2026 08:30:00");
  assert.equal(obx[5], "2.1"); assert.equal(obx[6], "g/L"); assert.equal(obx[7], "0.7-1.1");
});

console.log(`\n${passes} test(s) réussi(s)`);
process.exit(process.exitCode ?? 0);
