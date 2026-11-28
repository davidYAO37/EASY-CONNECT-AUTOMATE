import { EventEmitter } from "events";
import { SerialPort } from "serialport";

export interface SerialConfig {
  port: string;          // "COM3"
  baudRate?: number;     // défaut 9600 (standard ASTM)
  dataBits?: 5 | 6 | 7 | 8;
  parity?: "none" | "even" | "odd";
  stopBits?: 1 | 2;
}

/**
 * Tuyau série RS-232 brut — émet "donnees" (Buffer) et accepte ecrire(Buffer).
 * Le protocole (session ASTM E1381, MLLP, propriétaire) est géré par le
 * connecteur au-dessus, pas par ce transport.
 */
export class SerialTransport extends EventEmitter {
  private port?: SerialPort;

  constructor(private config: SerialConfig) {
    super();
  }

  async ouvrir(): Promise<void> {
    this.port = new SerialPort({
      path: this.config.port,
      baudRate: this.config.baudRate ?? 9600,
      dataBits: this.config.dataBits ?? 8,
      parity: this.config.parity ?? "none",
      stopBits: this.config.stopBits ?? 1,
      autoOpen: false,
    });
    await new Promise<void>((resolve, reject) => {
      this.port!.open((err) => (err ? reject(err) : resolve()));
    });
    this.port.on("data", (data: Buffer) => this.emit("donnees", data));
    this.port.on("error", (err) => this.emit("erreur", err));
    this.port.on("close", () => this.emit("fermeture"));
  }

  ecrire(octets: Buffer): void {
    this.port?.write(octets);
  }

  async fermer(): Promise<void> {
    await new Promise<void>((resolve) => {
      if (this.port?.isOpen) this.port.close(() => resolve());
      else resolve();
    });
  }
}
