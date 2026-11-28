import { EventEmitter } from "events";
import { ResultatNormalise } from "../types/resultat";

export type TypeTransport = "serial" | "tcp" | "fichier";

export interface ConfigAutomate {
  id: string;
  nom: string;
  constructeur: string; // "mindray" | "sysmex" | "snibe" | "ichroma" | ...
  modele: string;       // "BS-240" | "XP-300" | "MAGLUMI 800" | ...
  protocole: "astm" | "hl7" | "proprietaire";
  /** Famille Easy Medical alimentée : nfs | biochimie | hormones | vs */
  famille: string;
  transport: TypeTransport;
  /** serial: { port: "COM3", baudRate: 9600, ... } ; tcp: { host, port, mode } ; fichier: { dossier } */
  transportConfig: Record<string, unknown>;
  actif: boolean;
}

// en_ecoute : transport "serveur" ouvert, en attente de la connexion automate
export type EtatAutomate = "deconnecte" | "connexion" | "en_ecoute" | "connecte" | "erreur";

/**
 * Contrat commun à tous les connecteurs d'automates.
 * Un connecteur = 1 modèle d'automate + 1 protocole connu.
 * Règle absolue : ne jamais inventer un protocole — documentation LIS
 * constructeur obligatoire avant implémentation.
 */
export abstract class BaseConnector extends EventEmitter {
  protected etat: EtatAutomate = "deconnecte";

  constructor(public readonly config: ConfigAutomate) {
    super();
  }

  getEtat(): EtatAutomate {
    return this.etat;
  }

  protected setEtat(etat: EtatAutomate): void {
    this.etat = etat;
    this.emit("etat", etat);
  }

  /** Émet un résultat normalisé (consommé par le DeviceManager → DB → endpoints). */
  protected emettreResultat(r: ResultatNormalise): void {
    this.emit("resultat", r);
  }

  protected emettreMessageBrut(raw: Buffer | string): void {
    this.emit("messageBrut", raw);
  }

  abstract connecter(): Promise<void>;
  abstract deconnecter(): Promise<void>;
  /** Test de communication (commande ping/ENQ selon protocole). */
  abstract tester(): Promise<boolean>;
}
