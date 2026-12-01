import { EventEmitter } from "events";

/**
 * Session CHORUS TRIO — protocole LIS propriétaire DIESSE (Hosting Manual rev 1.1).
 *
 * Trame : STX(0x02) | N | CMD | D1..D(N-1) | CS
 *   - N   : longueur du contenu (CMD + données), hors STX, N et CS
 *   - CS  : XOR des N+1 octets (N + CMD + données)
 *   - chaînes : champ fixe, terminées par 0x00 ; entiers little-endian
 *
 * Commandes émises par l'automate :
 *   0x05 ENQ       : sondage de disponibilité → répondre EOT (02 01 04 05)
 *   0xD2 JListCmd  : code échantillon saisi   → répondre une Job-List
 *   0xD3 JlistEnd  : fin de Sample-List       → répondre EOT
 *   0xD7 ResFrame  : un résultat de test      → répondre EOT
 *   0xD8 ResEnd    : fin des résultats        → répondre EOT
 *
 * Événements :
 *   "reponse"   (Buffer)  octets à renvoyer à l'automate
 *   "resultat"  (ChorusResultat) résultat décodé (1 par ResFrame)
 *   "jlist"     (ChorusJList)    demande de Job-List pour un échantillon
 *   "erreur"    (string)  anomalie de protocole
 */

const STX = 0x02;
const CMD_ENQ = 0x05;
const CMD_EOT = 0x04;
const CMD_JLIST = 0xd2;
const CMD_JLIST_END = 0xd3;
const CMD_RESFRAME = 0xd7;
const CMD_RES_END = 0xd8;

export interface ChorusResultat {
  idEchantillon: string;
  codeTest: string;   // description du test (7 octets, ex. "SS-B", "aF-C")
  rapport: string;    // P = positif, N = négatif, E = équivoque
  titre: string;      // titre/valeur (ex. "20.0")
  unite: string;      // ex. "IU/ml"
}

export interface ChorusJList {
  idEchantillon: string;
  emplacementsLibres: number; // tests restant stockables par l'automate
}

/** Lit une chaîne C (NUL-terminée) dans un champ de longueur fixe. */
function lireChaine(buf: Buffer, debut: number, longueur: number): string {
  let fin = debut;
  const max = debut + longueur;
  while (fin < max && buf[fin] !== 0x00) fin++;
  return buf.subarray(debut, fin).toString("latin1").trim();
}

/** Checksum : XOR de tous les octets (N + CMD + données). */
function checksum(octets: Buffer): number {
  let cs = 0;
  for (const b of octets) cs ^= b;
  return cs;
}

export class ChorusSession extends EventEmitter {
  private buffer = Buffer.alloc(0);

  feed(data: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, data]);
    for (;;) {
      // Resynchronisation : sauter tout octet précédant un STX
      const stx = this.buffer.indexOf(STX);
      if (stx === -1) {
        if (this.buffer.length > 0) {
          this.emit("erreur", `${this.buffer.length} octet(s) sans STX ignorés`);
          this.buffer = Buffer.alloc(0);
        }
        return;
      }
      if (stx > 0) {
        this.emit("erreur", `${stx} octet(s) parasite(s) avant STX ignorés`);
        this.buffer = this.buffer.subarray(stx);
      }
      if (this.buffer.length < 4) return; // STX + N + CMD + CS minimum

      const n = this.buffer[1];
      const total = n + 3; // STX + N + contenu(N) + CS
      if (n === 0 || total > 255 + 3) {
        this.emit("erreur", `Longueur de trame invalide (N=${n}) — resynchronisation`);
        this.buffer = this.buffer.subarray(1);
        continue;
      }
      if (this.buffer.length < total) return; // trame incomplète

      const contenu = this.buffer.subarray(1, total - 1); // N + CMD + données
      const csRecu = this.buffer[total - 1];
      const trame = this.buffer.subarray(0, total);
      this.buffer = this.buffer.subarray(total);

      const csAttendu = checksum(contenu);
      if (csRecu !== csAttendu) {
        this.emit(
          "erreur",
          `Checksum invalide : reçu 0x${csRecu.toString(16)}, attendu 0x${csAttendu.toString(16)}`
        );
        continue;
      }

      this.traiterTrame(contenu[1], contenu.subarray(2), trame); // CMD, données
    }
  }

  private traiterTrame(cmd: number, donnees: Buffer, _trame: Buffer): void {
    switch (cmd) {
      case CMD_ENQ: {
        this.emit("reponse", ChorusSession.cadreEot());
        break;
      }
      case CMD_JLIST: {
        const jlist: ChorusJList = {
          emplacementsLibres: donnees[0],
          idEchantillon: lireChaine(donnees, 1, 19),
        };
        this.emit("jlist", jlist);
        // Réponse Job-List vide : aucun test programmé par le LIS
        // (la programmation des analyses reste faite sur l'instrument).
        this.emit("reponse", ChorusSession.cadreJobList(jlist.idEchantillon));
        break;
      }
      case CMD_JLIST_END:
      case CMD_RES_END: {
        this.emit("reponse", ChorusSession.cadreEot());
        break;
      }
      case CMD_RESFRAME: {
        const r: ChorusResultat = {
          idEchantillon: lireChaine(donnees, 0, 19),
          codeTest: lireChaine(donnees, 19, 7),
          rapport: lireChaine(donnees, 26, 1),
          titre: lireChaine(donnees, 27, 12),
          unite: lireChaine(donnees, 39, 10),
        };
        this.emit("resultat", r);
        this.emit("reponse", ChorusSession.cadreEot());
        break;
      }
      default: {
        this.emit("erreur", `Commande inconnue 0x${cmd.toString(16)} — acquittement EOT`);
        this.emit("reponse", ChorusSession.cadreEot());
      }
    }
  }

  /** Trame d'acquittement EOT : 02 01 04 05 */
  static cadreEot(): Buffer {
    return Buffer.from([STX, 0x01, CMD_EOT, 0x05]);
  }

  /**
   * Réponse Job-List : STX | 2K+21 | EOT | SampleCode(19) | PedFlag | TestID1..K | CS
   * K = 0 → aucun test programmé par le LIS (EX1 du manuel).
   */
  static cadreJobList(sampleCode: string, testIds: number[] = []): Buffer {
    const donnees = Buffer.alloc(19 + 1 + testIds.length * 2);
    Buffer.from(sampleCode.slice(0, 18), "latin1").copy(donnees, 0); // NUL-terminé
    donnees[19] = 0; // PedFlag inutilisé
    testIds.forEach((id, i) => donnees.writeUInt16LE(id, 20 + i * 2));
    const n = 1 + donnees.length;
    const contenu = Buffer.concat([Buffer.from([n, CMD_EOT]), donnees]);
    return Buffer.concat([Buffer.from([STX]), contenu, Buffer.from([checksum(contenu)])]);
  }
}
