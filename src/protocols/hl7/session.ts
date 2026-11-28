import { EventEmitter } from "events";

/**
 * Session HL7 v2 sur transport MLLP (Minimal Lower Layer Protocol).
 *
 * Cadrage : VT (0x0B) message FS (0x1C) CR (0x0D).
 * Réponse : ACK applicatif HL7 MSA|AA|<MSH-10 du message reçu>, encapsulé MLLP.
 *
 * Événements : "message" (string HL7), "reponse" (Buffer à renvoyer),
 * "erreur" (string).
 */

const VT = 0x0b, FS = 0x1c, CR = 0x0d;

export class Hl7Session extends EventEmitter {
  private buffer = Buffer.alloc(0);
  private compteur = 0;

  feed(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      const debut = this.buffer.indexOf(VT);
      const fin = this.buffer.indexOf(Buffer.from([FS, CR]));
      if (debut === -1 || fin === -1 || fin <= debut) {
        if (debut > 0) this.buffer = this.buffer.subarray(debut);
        return;
      }
      const message = this.buffer.subarray(debut + 1, fin).toString("latin1");
      this.buffer = this.buffer.subarray(fin + 2);
      this.traiter(message);
    }
  }

  private traiter(message: string): void {
    // MSH-10 = message control ID — obligatoire pour le ACK
    const msh = message.split(/[\r\n]+/)[0]?.split("|");
    const controlId = msh?.[9] || String(++this.compteur);
    const type = msh?.[8] ?? "?";

    this.emit("reponse", Hl7Session.construireAckMllp(controlId));
    if (type.startsWith("ORU")) {
      this.emit("message", message);
    } else {
      // QRY (worklist), autres types : journalisés, non traités en Phase 6
      this.emit("erreur", `Message HL7 ${type} reçu — type non traité`);
    }
  }

  /** Construit un ACK HL7 encapsulé MLLP. */
  static construireAckMllp(controlId: string): Buffer {
    const horodatage = new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, "")
      .slice(0, 14);
    const ack =
      `MSH|^~\\&|CONNECT|||${horodatage}||ACK|${controlId}|P|2.3.1\r` +
      `MSA|AA|${controlId}`;
    return Buffer.concat([
      Buffer.from([VT]),
      Buffer.from(ack, "latin1"),
      Buffer.from([FS, CR]),
    ]);
  }
}
