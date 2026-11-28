import { EventEmitter } from "events";

/**
 * Session ASTM E1381 — couche basse du protocole (standard public, non propriétaire).
 *
 * Caractères de contrôle :
 *   ENQ (0x05) ouvre une session    → répondre ACK
 *   STX (0x02) débute une trame     → ...texte... (ETB|ETX) checksum CR LF
 *   ETB (0x17) fin de trame intermédiaire (message continue)
 *   ETX (0x03) fin de trame finale  (message complet)
 *   EOT (0x04) ferme la session
 *   ACK (0x06) trame acceptée / NAK (0x15) trame refusée
 *
 * Checksum : somme des octets du numéro de trame jusqu'au ETB/ETX inclus, mod 256,
 * codée en 2 caractères hexadécimaux ASCII.
 *
 * Événements :
 *   "reponse"  (Buffer) octets à renvoyer à l'automate (ACK/NAK)
 *   "message"  (string) message E1394 complet (enregistrements séparés par \n)
 *   "erreur"   (string) anomalie de protocole
 */

const ENQ = 0x05, ACK = 0x06, NAK = 0x15, EOT = 0x04;
const STX = 0x02, ETX = 0x03, ETB = 0x17, CR = 0x0d, LF = 0x0a;

export class AstmSession extends EventEmitter {
  private buffer = Buffer.alloc(0);
  private trames: string[] = [];
  private enSession = false;
  private numeroAttendu = 1;

  /** Alimente la session avec les octets reçus. */
  feed(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      if (this.buffer.length === 0) return;

      const b = this.buffer[0];
      if (b === ENQ) {
        this.buffer = this.buffer.subarray(1);
        this.demarrerSession();
        continue;
      }
      if (b === EOT) {
        this.buffer = this.buffer.subarray(1);
        this.terminerSession();
        continue;
      }
      if (b === STX) {
        const consomme = this.lireTrame();
        if (consomme === 0) return; // trame incomplète, attendre la suite
        this.buffer = this.buffer.subarray(consomme);
        continue;
      }
      // Octet parasite hors session → on l'ignore en journalisant
      this.emit("erreur", `Octet inattendu 0x${b.toString(16)} ignoré`);
      this.buffer = this.buffer.subarray(1);
    }
  }

  private demarrerSession(): void {
    if (this.enSession) this.emit("erreur", "ENQ reçu pendant une session — réinitialisation");
    this.enSession = true;
    this.trames = [];
    this.numeroAttendu = 1;
    this.emit("reponse", Buffer.from([ACK]));
  }

  private terminerSession(): void {
    this.enSession = false;
    if (this.trames.length > 0) {
      // Trames sans ETX final : on restitue quand même le contenu (tolérance)
      this.emit("erreur", "EOT reçu sans trame finale — restitution tolérante");
      this.emit("message", this.trames.join("\n"));
      this.trames = [];
    }
  }

  /**
   * Tente de lire une trame complète dans le buffer.
   * Retourne le nombre d'octets consommés, ou 0 si la trame est incomplète.
   */
  private lireTrame(): number {
    const buf = this.buffer;
    // Cherche le terminateur ETB/ETX après le STX
    let fin = -1;
    for (let i = 1; i < buf.length; i++) {
      if (buf[i] === ETB || buf[i] === ETX) { fin = i; break; }
      if (buf[i] === STX) { this.emit("erreur", "STX imbriqué — resynchronisation"); return 1; }
    }
    if (fin === -1) return 0; // pas encore de terminateur

    const estFinale = buf[fin] === ETX;
    const besoin = fin + 5; // terminateur + 2 checksum + CR + LF
    if (buf.length < besoin) return 0; // trame pas encore complète

    const contenu = buf.subarray(1, fin);              // numéro de trame + texte
    const checksumRecue = buf.subarray(fin + 1, fin + 3).toString("latin1");

    // Checksum : numéro de trame + texte + terminateur, mod 256
    let somme = 0;
    for (let i = 1; i <= fin; i++) somme = (somme + buf[i]) & 0xff;
    const checksumAttendue = somme.toString(16).toUpperCase().padStart(2, "0");

    if (checksumRecue !== checksumAttendue) {
      this.emit("erreur", `Checksum invalide : reçu ${checksumRecue}, attendu ${checksumAttendue}`);
      this.emit("reponse", Buffer.from([NAK]));
      return besoin;
    }

    // Vérification du numéro de trame (mod 8) — tolérante : journalise sans NAK
    const numero = Number(String.fromCharCode(contenu[0]));
    if (!Number.isNaN(numero) && numero !== this.numeroAttendu) {
      this.emit("erreur", `Séquence trame : reçu ${numero}, attendu ${this.numeroAttendu}`);
    }
    this.numeroAttendu = (this.numeroAttendu + 1) % 8;

    this.trames.push(contenu.subarray(1).toString("latin1"));
    this.emit("reponse", Buffer.from([ACK]));

    if (estFinale) {
      this.emit("message", this.trames.join("\n"));
      this.trames = [];
    }
    return besoin;
  }

  /** Construit une trame E1381 valide (utilisé pour les réponses/requêtes futures). */
  static tramer(texte: string, numero: number, finale = true): Buffer {
    const corps = `${numero}${texte}${finale ? "\x03" : "\x17"}`;
    let somme = 0;
    for (const c of corps) somme = (somme + c.charCodeAt(0)) & 0xff;
    const checksum = somme.toString(16).toUpperCase().padStart(2, "0");
    return Buffer.from(`\x02${corps}${checksum}\x0D\x0A`, "latin1");
  }
}

export { ENQ, ACK, NAK, EOT, STX, ETX, ETB, CR, LF };
