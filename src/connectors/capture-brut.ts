import { BaseConnector, ConfigAutomate } from "./base-connector";
import { SerialTransport } from "../transport/serial";
import { TcpTransport } from "../transport/tcp";
import { journal } from "../db/database";

/**
 * Connecteur de CAPTURE — pour les automates à protocole propriétaire dont la
 * doc LIS n'est pas encore disponible (Chorus Trio, HumaSRate 24 PT, Genrui SA50).
 *
 * Ce que fait ce connecteur — et rien de plus :
 *  - ouvre le transport (série ou TCP) ;
 *  - accumule les octets reçus et découpe les enregistrements sur CR/LF ;
 *  - consigne chaque enregistrement brut dans le journal (visible dans l'UI)
 *    ET dans message_brut — pour capturer de vraies trames terrain qui
 *    serviront à écrire le décodeur.
 *
 * Il n'émet AUCUN résultat : un automate propriétaire ne produit rien tant
 * que son protocole n'est pas implémenté à partir de sa documentation.
 */
export class CaptureBrutConnector extends BaseConnector {
  private transport?: SerialTransport | TcpTransport;
  private buffer = "";

  async connecter(): Promise<void> {
    this.setEtat("connexion");
    const t = this.config.transportConfig;
    const onDonnees = (d: Buffer) => this.traiterOctets(d);

    if (this.config.transport === "serial") {
      const serial = new SerialTransport({
        port: String(t.port ?? ""),
        baudRate: Number(t.baudRate ?? 9600),
      });
      this.transport = serial;
      serial.on("donnees", onDonnees);
      serial.on("erreur", (e) => journal("erreur", this.config.id, `Série : ${e}`));
      serial.on("fermeture", () => this.setEtat("deconnecte"));
      await serial.ouvrir();
    } else if (this.config.transport === "tcp") {
      const serveur = (t.mode as string | undefined) !== "client";
      const tcp = new TcpTransport({
        host: String(t.host ?? "0.0.0.0"),
        port: Number(t.port ?? t.tcpPort ?? 9103),
        mode: serveur ? "serveur" : "client",
      });
      this.transport = tcp;
      tcp.on("donnees", onDonnees);
      tcp.on("connexion", (a) => {
        this.setEtat("connecte");
        journal("info", this.config.id, `Connexion : ${a}`);
      });
      tcp.on("fermeture", () => { if (serveur) this.setEtat("en_ecoute"); else this.setEtat("deconnecte"); });
      tcp.on("erreur", (e) => journal("erreur", this.config.id, `TCP : ${e}`));
      await tcp.demarrer();
      if (serveur) {
        this.setEtat("en_ecoute");
        journal("info", this.config.id, `Capture : écoute TCP sur le port ${t.port ?? t.tcpPort ?? 9103} — en attente de trames`);
        journal("info", this.config.id, "Mode capture actif — trames brutes journalisées (décodage non implémenté, doc LIS requise)");
        return;
      }
    } else {
      throw new Error(`Transport "${this.config.transport}" non supporté en mode capture`);
    }

    this.setEtat("connecte");
    journal(
      "info",
      this.config.id,
      "Mode capture actif — trames brutes journalisées (décodage non implémenté, doc LIS requise)"
    );
  }

  private traiterOctets(d: Buffer): void {
    this.buffer += d.toString("latin1");
    const parties = this.buffer.split(/\r\n|\r|\n/);
    this.buffer = parties.pop() ?? "";
    for (const ligne of parties) {
      if (!ligne.trim()) continue;
      this.emettreMessageBrut(ligne);
      journal("info", this.config.id, "TRAME BRUTE", ligne);
    }
  }

  async deconnecter(): Promise<void> {
    if (this.transport instanceof SerialTransport) await this.transport.fermer();
    else await this.transport?.arreter();
    this.setEtat("deconnecte");
  }

  async tester(): Promise<boolean> {
    return this.getEtat() === "connecte" || this.getEtat() === "en_ecoute";
  }
}
