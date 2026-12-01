import { BaseConnector, ConfigAutomate } from "./base-connector";
import { ChorusSession, ChorusResultat, ChorusJList } from "../protocols/chorus/session";
import { SerialTransport } from "../transport/serial";
import { TcpTransport } from "../transport/tcp";
import { db, journal } from "../db/database";
import { FamilleAutomate } from "../types/easyMedicalContract";

/**
 * DIESSE Chorus Trio — immunoanalyse ELISA (sérologie infectieuse).
 *
 * Protocole LIS propriétaire sur RS-232 (Chorus TRIO Hosting Manual rev 1.1) :
 * trames binaires STX|N|CMD|données|CS à 38400 bauds 8N1 par défaut.
 * Deux flux gérés par ChorusSession :
 *  1. Sample-List → demande de Job-List (on répond une liste vide : la
 *     programmation des tests reste sur l'instrument) ;
 *  2. ResFrame → résultats (échantillon, test, rapport P/N/E, titre, unité).
 *
 * codeParametre = description du test (ex. "SS-B") — la table mappings
 * traduit vers le code Article attendu par Easy Medical.
 *
 * Statut : 🧪 décodage écrit sur doc constructeur — à valider sur automate réel.
 */
export class ChorusTrioConnector extends BaseConnector {
  private session = new ChorusSession();
  private transport?: SerialTransport | TcpTransport;
  private mappings = new Map<string, string>();

  constructor(config: ConfigAutomate) {
    super(config);
    this.chargerMappings();
  }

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
    this.session.on("resultat", (r: ChorusResultat) => this.traiterResultat(r));
    this.session.on("jlist", (j: ChorusJList) =>
      journal(
        "warn",
        this.config.id,
        `Job-List demandée pour échantillon ${j.idEchantillon} — réponse vide envoyée (programmation sur l'instrument)`
      )
    );
    this.session.on("erreur", (e: string) =>
      journal("warn", this.config.id, `Chorus : ${e}`)
    );

    if (this.config.transport === "serial") {
      const serial = new SerialTransport({
        port: String(t.port ?? ""),
        baudRate: Number(t.baudRate ?? 38400), // usine CHORUS : 38400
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
        port: Number(t.port ?? t.tcpPort ?? 9103),
        mode: serveur ? "serveur" : "client",
      });
      this.transport = tcp;
      tcp.on("donnees", (d: Buffer) => this.session.feed(d));
      tcp.on("connexion", (adresse) => {
        this.setEtat("connecte");
        journal("info", this.config.id, `Automate connecté depuis ${adresse}`);
      });
      tcp.on("fermeture", () => { if (serveur) this.setEtat("en_ecoute"); else this.setEtat("deconnecte"); });
      tcp.on("erreur", (e) => journal("erreur", this.config.id, `TCP : ${e}`));
      await tcp.demarrer();
      if (serveur) {
        this.setEtat("en_ecoute");
        journal("info", this.config.id, `Écoute TCP ouverte sur le port ${t.port ?? t.tcpPort ?? 9103} — en attente de l'automate`);
        return;
      }
    } else {
      throw new Error(`Transport "${this.config.transport}" non supporté par le connecteur Chorus`);
    }

    this.setEtat("connecte");
    journal("info", this.config.id, `Automate connecté (${this.config.transport})`);
  }

  async deconnecter(): Promise<void> {
    if (this.transport instanceof SerialTransport) await this.transport.fermer();
    else if (this.transport instanceof TcpTransport) await this.transport.arreter();
    this.setEtat("deconnecte");
  }

  /** Le protocole Chorus est passif (ENQ/ack) : on vérifie juste l'état. */
  async tester(): Promise<boolean> {
    return this.getEtat() === "connecte" || this.getEtat() === "en_ecoute";
  }

  private traiterResultat(r: ChorusResultat): void {
    const famille = this.config.famille as FamilleAutomate;
    const codeEm =
      this.mappings.get(r.codeTest.toUpperCase()) ?? r.codeTest;

    this.emettreResultat({
      empreinte: "",
      automateId: this.config.id,
      famille,
      idEchantillon: r.idEchantillon,
      codeParametre: codeEm,
      valeur: r.titre,
      unite: r.unite || undefined,
      statut: r.rapport, // P = positif, N = négatif, E = équivoque
      dateAnalyse: new Date(),
      messageBrut: `${r.idEchantillon} | ${r.codeTest} | ${r.rapport} | ${r.titre} | ${r.unite}`,
    });
    journal(
      "info",
      this.config.id,
      `Résultat Chorus : ${r.codeTest} ${r.rapport} titre=${r.titre} ${r.unite} (${r.idEchantillon})`
    );
  }
}
