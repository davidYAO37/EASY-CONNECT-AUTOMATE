import { BaseConnector, ConfigAutomate } from "./base-connector";
import { Hl7Session } from "../protocols/hl7/session";
import { decouperSegments, extraireResultats } from "../protocols/hl7/parser";
import { TcpTransport } from "../transport/tcp";
import { db, journal } from "../db/database";
import { FamilleAutomate } from "../types/easyMedicalContract";

/**
 * Connecteur HL7 v2 générique — transport TCP + session MLLP + décodage
 * ORU^R01 générique (OBX → résultats).
 *
 * Cas d'usage : automates parlant HL7 standard (HumaCount 5D, Mindray BS-240
 * en mode HL7...). Les positions de champs variant selon constructeur, un
 * connecteur spécifique peut surcharger le décodage.
 */
export class Hl7GeneriqueConnector extends BaseConnector {
  protected session = new Hl7Session();
  protected transport?: TcpTransport;
  protected mappings = new Map<string, string>();

  constructor(config: ConfigAutomate) {
    super(config);
    const lignes = db
      .prepare("SELECT code_automate, code_em FROM mappings WHERE automate_id = ?")
      .all(config.id) as { code_automate: string; code_em: string }[];
    this.mappings = new Map(lignes.map((l) => [l.code_automate.toUpperCase(), l.code_em]));
  }

  async connecter(): Promise<void> {
    if (this.config.transport !== "tcp") {
      throw new Error("HL7/MLLP nécessite un transport TCP");
    }
    this.setEtat("connexion");
    const t = this.config.transportConfig;

    this.session.on("reponse", (b: Buffer) => this.transport?.ecrire(b));
    this.session.on("message", (msg: string) => this.traiterMessage(msg));
    this.session.on("erreur", (e: string) =>
      journal("warn", this.config.id, `HL7 : ${e}`)
    );

    const serveur = (t.mode as string | undefined) !== "client";
    const tcp = new TcpTransport({
      host: String(t.host ?? "0.0.0.0"),
      port: Number(t.port ?? t.tcpPort ?? 9102),
      mode: serveur ? "serveur" : "client",
    });
    this.transport = tcp;
    tcp.on("donnees", (d: Buffer) => this.session.feed(d));
    tcp.on("connexion", (a) => {
      this.setEtat("connecte");
      journal("info", this.config.id, `Connexion HL7 : ${a}`);
    });
    tcp.on("fermeture", () => { if (serveur) this.setEtat("en_ecoute"); else this.setEtat("deconnecte"); });
    tcp.on("erreur", (e) => journal("erreur", this.config.id, `TCP : ${e}`));
    await tcp.demarrer();

    if (serveur) {
      this.setEtat("en_ecoute");
      journal("info", this.config.id, `Écoute HL7 ouverte sur le port ${t.port ?? t.tcpPort ?? 9102} — en attente de l'automate`);
      return;
    }
    this.setEtat("connecte");
    journal("info", this.config.id, "Automate connecté (HL7/TCP)");
  }

  async deconnecter(): Promise<void> {
    await this.transport?.arreter();
    this.setEtat("deconnecte");
  }

  async tester(): Promise<boolean> {
    return this.getEtat() === "connecte" || this.getEtat() === "en_ecoute";
  }

  /**
   * Point d'extension : permet à un connecteur de rejeter des OBX qui ne sont
   * pas des résultats biologiques (métadonnées, commentaires, modes...).
   * Retourne true pour émettre le résultat, false pour l'ignorer.
   */
  protected filtrerResultat(_r: { codeParametre: string }): boolean {
    return true;
  }

  protected traiterMessage(message: string): void {
    this.emettreMessageBrut(message);
    try {
      const segments = decouperSegments(message);
      const resultats = extraireResultats(segments);
      const famille = this.config.famille as FamilleAutomate;

      for (const r of resultats) {
        if (!this.filtrerResultat(r)) continue;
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
          dateAnalyse: new Date(),
          messageBrut: message,
        });
      }
      journal("info", this.config.id, `Message HL7 : ${resultats.length} résultat(s)`);
    } catch (e) {
      journal("erreur", this.config.id, `Décodage HL7 échoué : ${String(e)}`, message);
    }
  }
}
