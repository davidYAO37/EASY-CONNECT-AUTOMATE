import { BaseConnector, ConfigAutomate } from "./base-connector";
import { AstmSession } from "../protocols/astm/session";
import { decouperEnregistrements, extraireResultats, AstmRecord, AstmResultat } from "../protocols/astm/parser";
import { SerialTransport } from "../transport/serial";
import { TcpTransport } from "../transport/tcp";
import { db, journal } from "../db/database";
import { FamilleAutomate } from "../types/easyMedicalContract";

/**
 * Connecteur ASTM générique — transport série ou TCP + session E1381 +
 * décodage E1394 générique.
 *
 * Utilisé pour les automates dont le protocole est de l'ASTM standard, en
 * attendant un connecteur spécifique validé. Les positions de champs E1394
 * varient selon les constructeurs : le connecteur spécifique pourra
 * surcharger `decoderMessage()`.
 *
 * Statut : fonctionnel sur simulateur — à valider sur automate réel avant
 * d'être déclaré opérationnel pour un modèle donné.
 */
export class AstmGeneriqueConnector extends BaseConnector {
  private session = new AstmSession();
  private transport?: SerialTransport | TcpTransport;
  private mappings = new Map<string, string>();

  constructor(config: ConfigAutomate) {
    super(config);
    this.chargerMappings();
  }

  /** Charge la table de correspondance code automate → code EM. */
  chargerMappings(): void {
    const lignes = db
      .prepare("SELECT code_automate, code_em FROM mappings WHERE automate_id = ?")
      .all(this.config.id) as { code_automate: string; code_em: string }[];
    this.mappings = new Map(
      lignes.map((l) => [l.code_automate.toUpperCase(), l.code_em])
    );
  }

  async connecter(): Promise<void> {
    this.setEtat("connexion");
    const t = this.config.transportConfig;

    this.session.on("reponse", (b: Buffer) => this.transport?.ecrire(b));
    this.session.on("message", (msg: string) => this.traiterMessage(msg));
    this.session.on("erreur", (e: string) =>
      journal("warn", this.config.id, `ASTM : ${e}`)
    );

    if (this.config.transport === "serial") {
      const serial = new SerialTransport({
        port: String(t.port ?? ""),
        baudRate: Number(t.baudRate ?? 9600),
      });
      this.transport = serial;
      serial.on("donnees", (d: Buffer) => this.session.feed(d));
      serial.on("erreur", (e) => journal("erreur", this.config.id, `Série : ${e}`));
      serial.on("fermeture", () => this.setEtat("deconnecte"));
      await serial.ouvrir();
    } else if (this.config.transport === "tcp") {
      const serveur = (t.mode as string | undefined) !== "client";
      const tcp = new TcpTransport({
        host: String(t.host ?? "0.0.0.0"),
        port: Number(t.port ?? t.tcpPort ?? 9101),
        mode: serveur ? "serveur" : "client",
      });
      this.transport = tcp;
      tcp.on("donnees", (d: Buffer) => this.session.feed(d));
      tcp.on("connexion", (adresse) => {
        this.setEtat("connecte");
        journal("info", this.config.id, `Automate connecté depuis ${adresse}`);
      });
      // Socket automate refermée → retour en écoute (mode serveur uniquement)
      tcp.on("fermeture", () => { if (serveur) this.setEtat("en_ecoute"); else this.setEtat("deconnecte"); });
      tcp.on("erreur", (e) => journal("erreur", this.config.id, `TCP : ${e}`));
      await tcp.demarrer();
      if (serveur) {
        this.setEtat("en_ecoute");
        journal("info", this.config.id, `Écoute TCP ouverte sur le port ${t.port ?? t.tcpPort ?? 9101} — en attente de l'automate`);
        return;
      }
    } else {
      throw new Error(`Transport "${this.config.transport}" non supporté par le connecteur ASTM`);
    }

    this.setEtat("connecte");
    journal("info", this.config.id, `Automate connecté (${this.config.transport})`);
  }

  async deconnecter(): Promise<void> {
    if (this.transport instanceof SerialTransport) await this.transport.fermer();
    else if (this.transport instanceof TcpTransport) await this.transport.arreter();
    this.setEtat("deconnecte");
  }

  /** Ping protocolaire : avec E1381 le canal est passif — on vérifie juste l'état. */
  async tester(): Promise<boolean> {
    return this.getEtat() === "connecte" || this.getEtat() === "en_ecoute";
  }

  /**
   * Décodage E1394 → résultats normalisés. Le mapping des champs varie selon
   * le constructeur : les connecteurs spécifiques surchargent cette méthode.
   */
  protected decoderResultats(records: AstmRecord[]): AstmResultat[] {
    return extraireResultats(records);
  }

  private traiterMessage(message: string): void {
    this.emettreMessageBrut(message);
    try {
      const records = decouperEnregistrements(message);
      const resultats = this.decoderResultats(records);
      const famille = this.config.famille as FamilleAutomate;

      for (const r of resultats) {
        // Mapping code automate → code EM (fallback : code automate tel quel)
        const codeEm =
          this.mappings.get(r.codeParametre.toUpperCase()) ?? r.codeParametre;

        this.emettreResultat({
          empreinte: "",
          automateId: this.config.id,
          famille,
          idEchantillon: r.idEchantillon ?? "",
          idPatient: r.idPatient,
          nomPatient: r.nomPatient,
          prenomPatient: r.prenomPatient,
          agePatient: r.agePatient,
          sexePatient: r.sexePatient,
          codeParametre: codeEm,
          valeur: r.valeur,
          unite: r.unite,
          plageReference: r.plageReference,
          flags: r.flag,
          dateAnalyse: r.dateAnalyse ? new Date(r.dateAnalyse) : new Date(),
          messageBrut: message,
        });
      }
      journal("info", this.config.id, `Message ASTM : ${resultats.length} résultat(s)`);
    } catch (e) {
      journal("erreur", this.config.id, `Décodage ASTM échoué : ${String(e)}`, message);
    }
  }
}
