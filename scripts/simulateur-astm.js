#!/usr/bin/env node
/**
 * Simulateur d'automate ASTM E1381 — pour tester CONNECT sans matériel.
 *
 * Usage : node scripts/simulateur-astm.js [host] [port] [idEchantillon]
 * Défaut : 127.0.0.1 9101 ECH-TEST-001
 *
 * Séquence : connexion TCP → ENQ → attend ACK → trames E1394 → EOT.
 * Chaque trame : STX numéro contenu ETX checksum CR LF.
 */
const net = require("net");

const host = process.argv[2] || "127.0.0.1";
const port = Number(process.argv[3] || 9101);
const echantillon = process.argv[4] || "ECH-TEST-001";

const ENQ = 0x05, ACK = 0x06, NAK = 0x15, EOT = 0x04;

// Message E1394 de type biochimie : en-tête, patient, ordre, résultats, fin.
const lignes = [
  "H|\\^&|||CONNECT-SIMU|||||||P|1|20261120",
  "P|1||PAT-042||KOUAME^AFFI",
  `O|1|${echantillon}||^^^BIOCHIM|R|20261120080000`,
  "R|1|^^^GLU|1.32|g/L|0.70-1.10|H",
  "R|2|^^^CHOL|1.85|g/L|<2.00|N",
  "R|3|^^^CREA|11.4|mg/L|6.0-13.0|N",
  "L|1|N",
];

function tramer(texte, numero, finale = true) {
  const corps = `${numero}${texte}${finale ? "\x03" : "\x17"}`;
  let somme = 0;
  for (const c of corps) somme = (somme + c.charCodeAt(0)) & 0xff;
  return Buffer.from(`\x02${corps}${somme.toString(16).toUpperCase().padStart(2, "0")}\x0D\x0A`, "latin1");
}

const socket = new net.Socket();
let etape = "enq";

socket.connect(port, host, () => {
  console.log(`[SIMU] Connecté à ${host}:${port} — envoi ENQ`);
  socket.write(Buffer.from([ENQ]));
});

socket.on("data", (d) => {
  for (const b of d) {
    if (b === ACK) {
      if (etape === "enq") {
        console.log("[SIMU] ACK reçu — envoi des trames");
        etape = "trames";
        envoyerTrame(0);
      } else if (etape === "trames") {
        envoyerTrame(prochaine);
      }
    } else if (b === NAK) {
      console.log("[SIMU] NAK reçu — trame refusée, arrêt");
      socket.end();
      process.exit(1);
    }
  }
});

let prochaine = 0;
function envoyerTrame(i) {
  if (i >= lignes.length) {
    console.log("[SIMU] Toutes les trames envoyées — EOT");
    socket.write(Buffer.from([EOT]));
    setTimeout(() => { socket.destroy(); console.log("[SIMU] Terminé."); process.exit(0); }, 200);
    return;
  }
  const finale = i === lignes.length - 1;
  console.log(`[SIMU] Trame ${i + 1}/${lignes.length} : ${lignes[i].slice(0, 40)}...`);
  socket.write(tramer(lignes[i], (i + 1) % 8, finale));
  prochaine = i + 1;
}

socket.on("error", (e) => { console.error("[SIMU] Erreur :", e.message); process.exit(1); });
socket.on("close", () => console.log("[SIMU] Connexion fermée"));
