import { EventEmitter } from "events";
import crypto from "crypto";
import { BaseConnector, ConfigAutomate, EtatAutomate } from "../connectors/base-connector";
import { fabriquerConnecteur } from "../connectors/registry";
import { ResultatNormalise } from "../types/resultat";
import { db, journal, canalFamille } from "../db/database";

/**
 * Gestionnaire central : orchestre les connecteurs, déduplique les résultats
 * (idempotence par empreinte) et les persiste dans la file SQLite.
 */
export class DeviceManager extends EventEmitter {
  private connecteurs = new Map<string, BaseConnector>();

  enregistrer(connector: BaseConnector): void {
    connector.on("resultat", (r: ResultatNormalise) => this.traiterResultat(r));
    connector.on("etat", (etat) =>
      journal("info", connector.config.id, `État automate : ${etat}`)
    );
    connector.on("messageBrut", (raw) =>
      journal("info", connector.config.id, "Message brut reçu", String(raw))
    );
    this.connecteurs.set(connector.config.id, connector);
  }

  /** Charge les automates configurés en base et instancie les connecteurs connus. */
  chargerAutomates(): void {
    const lignes = db.prepare("SELECT * FROM automates").all() as any[];
    for (const l of lignes) {
      const config: ConfigAutomate = {
        id: l.id,
        nom: l.nom,
        constructeur: l.constructeur,
        modele: l.modele,
        protocole: l.protocole,
        famille: l.famille ?? "nfs",
        transport: l.transport,
        transportConfig: JSON.parse(l.transport_config ?? "{}"),
        actif: Boolean(l.actif),
      };
      const connecteur = fabriquerConnecteur(config);
      if (!connecteur) {
        journal(
          "warn",
          config.id,
          `Aucun connecteur implémenté pour ${config.constructeur} ${config.modele} — configuration conservée`
        );
        continue;
      }
      this.enregistrer(connecteur);
    }
  }

  async demarrer(): Promise<void> {
    for (const c of this.connecteurs.values()) {
      if (!c.config.actif) continue;
      try {
        await c.connecter();
      } catch (e) {
        journal("erreur", c.config.id, `Échec connexion : ${String(e)}`);
      }
    }
  }

  etatAutomate(id: string): EtatAutomate {
    return this.connecteurs.get(id)?.getEtat() ?? "deconnecte";
  }

  async testerAutomate(id: string): Promise<boolean> {
    const c = this.connecteurs.get(id);
    if (!c) return false;
    try {
      return await c.tester();
    } catch (e) {
      journal("erreur", id, `Test de communication échoué : ${String(e)}`);
      return false;
    }
  }

  private traiterResultat(r: ResultatNormalise): void {
    // Empreinte = clé d'idempotence : le même résultat émis deux fois par
    // l'automate (retransmission, redémarrage) n'est jamais stocké en double.
    if (!r.empreinte) {
      r.empreinte = crypto
        .createHash("sha256")
        .update(
          `${r.automateId}|${r.idEchantillon}|${r.codeParametre}|${r.valeur}`
        )
        .digest("hex");
    }

    // r.famille = id de famille métier (ex. 'immunologie') ou canal historique ;
    // la file et les endpoints EM travaillent sur le canal résolu.
    const familleMetier = r.famille;
    r.famille = canalFamille(r.famille) as ResultatNormalise["famille"];

    const info = db
      .prepare(
        `INSERT OR IGNORE INTO resultats
         (empreinte, automate_id, famille, famille_metier, id_echantillon, id_patient, nom_patient,
          prenom_patient, age_patient, sexe_patient, code_parametre, valeur, unite,
          plage_reference, flags, statut, date_analyse, message_brut)
         VALUES (@empreinte, @automateId, @famille, @familleMetier, @idEchantillon, @idPatient, @nomPatient,
          @prenomPatient, @agePatient, @sexePatient, @codeParametre, @valeur, @unite,
          @plageReference, @flags, @statut, @dateAnalyse, @messageBrut)`
      )
      .run({
        ...r,
        familleMetier,
        dateAnalyse: r.dateAnalyse?.toISOString?.() ?? r.dateAnalyse,
        idPatient: r.idPatient ?? null,
        nomPatient: r.nomPatient ?? null,
        prenomPatient: r.prenomPatient ?? null,
        agePatient: r.agePatient != null ? String(r.agePatient) : null,
        sexePatient: r.sexePatient ?? null,
        unite: r.unite ?? null,
        plageReference: r.plageReference ?? null,
        flags: r.flags ?? null,
        statut: r.statut ?? null,
        messageBrut: r.messageBrut ?? null,
      });

    if (info.changes === 0) {
      journal("info", r.automateId, `Doublon ignoré : ${r.codeParametre} / ${r.idEchantillon}`);
      return;
    }
    journal("info", r.automateId, `Résultat reçu : ${r.codeParametre}=${r.valeur} (${r.idEchantillon})`);
    this.emit("resultat", r);
  }

  configAutomates(): ConfigAutomate[] {
    return [...this.connecteurs.values()].map((c) => c.config);
  }
}
