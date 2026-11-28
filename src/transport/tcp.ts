import { EventEmitter } from "events";
import net from "net";

export interface TcpConfig {
  host: string;
  port: number;
  /**
   * "serveur" : CONNECT écoute et l'automate/initiateur s'y connecte
   *   (cas courant des automates qui envoient leurs résultats).
   * "client"  : CONNECT se connecte à l'automate.
   */
  mode: "serveur" | "client";
}

/**
 * Tuyau TCP brut — émet "donnees" (Buffer), "connexion" (adresse distante),
 * "fermeture", "erreur". Le cadrage (E1381 ENQ/EOT, MLLP, propriétaire) est
 * géré par la session du connecteur au-dessus.
 */
export class TcpTransport extends EventEmitter {
  private serveur?: net.Server;
  private socket?: net.Socket;

  constructor(private config: TcpConfig) {
    super();
  }

  async demarrer(): Promise<void> {
    if (this.config.mode === "serveur") {
      this.serveur = net.createServer((socket) => {
        this.attacher(socket);
        this.emit("connexion", socket.remoteAddress);
      });
      await new Promise<void>((resolve, reject) => {
        this.serveur!.once("error", reject);
        this.serveur!.listen(this.config.port, this.config.host, () => resolve());
      });
    } else {
      const socket = new net.Socket();
      await new Promise<void>((resolve, reject) => {
        socket.connect(this.config.port, this.config.host, resolve);
        socket.once("error", reject);
      });
      this.attacher(socket);
    }
  }

  private attacher(socket: net.Socket): void {
    this.socket = socket;
    socket.on("data", (d: Buffer) => this.emit("donnees", d));
    socket.on("close", () => this.emit("fermeture"));
    socket.on("error", (e) => this.emit("erreur", e));
  }

  ecrire(octets: Buffer): void {
    this.socket?.write(octets);
  }

  async arreter(): Promise<void> {
    this.socket?.destroy();
    await new Promise<void>((resolve) =>
      this.serveur ? this.serveur.close(() => resolve()) : resolve()
    );
  }
}
