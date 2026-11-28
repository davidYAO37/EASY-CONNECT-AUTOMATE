#!/usr/bin/env node
/**
 * Simulateur d'automate HL7 v2 / MLLP (style HumaCount 5D) — test sans matériel.
 *
 * Usage : node scripts/simulateur-hl7.js [host] [port] [idEchantillon]
 * Défaut : 127.0.0.1 9102 ECH-NFS-001
 *
 * Envoie un message ORU^R01 encapsulé MLLP (VT ... FS CR) et lit le ACK.
 */
const net = require("net");

const host = process.argv[2] || "127.0.0.1";
const port = Number(process.argv[3] || 9102);
const echantillon = process.argv[4] || "ECH-NFS-001";

const VT = "\x0B", FS = "\x1C", CR = "\x0D";

const horodatage = new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
const message = [
  `MSH|^~\\&|HC5D|LABO|CONNECT|LABO|${horodatage}||ORU^R01|MSG001|P|2.3.1`,
  "PID|1||PAT-042||KOUAME^AFFI||19850512|M",
  `OBR|1|ORD-1|${echantillon}|NFS^NUMERATION|||${horodatage}`,
  "OBX|1|NM|WBC^Globules blancs|1|7.4|10*9/L|4.0-10.0|N|||F",
  "OBX|2|NM|RBC^Globules rouges|1|4.82|10*12/L|4.5-5.5|N|||F",
  "OBX|3|NM|HGB^Hemoglobine|1|13.2|g/dL|13.0-17.0|N|||F",
  "OBX|4|NM|PLT^Plaquettes|1|231|10*9/L|150-400|N|||F",
].join("\r");

const socket = new net.Socket();
socket.connect(port, host, () => {
  console.log(`[SIMU-HL7] Connecté à ${host}:${port} — envoi ORU^R01 (échantillon ${echantillon})`);
  socket.write(Buffer.concat([Buffer.from(VT), Buffer.from(message, "latin1"), Buffer.from(FS + CR)]));
});

socket.on("data", (d) => {
  const txt = d.toString("latin1");
  console.log("[SIMU-HL7] Réponse :", txt.replace(/[\x0B\x1C\x0D]/g, (c) => ({ "\x0B": "<VT>", "\x1C": "<FS>", "\x0D": "<CR>" }[c])));
  if (txt.includes("MSA|AA")) { console.log("[SIMU-HL7] ACK reçu — terminé."); socket.destroy(); process.exit(0); }
});

socket.on("error", (e) => { console.error("[SIMU-HL7] Erreur :", e.message); process.exit(1); });
setTimeout(() => { console.log("[SIMU-HL7] Timeout — pas de ACK"); process.exit(1); }, 8000);
