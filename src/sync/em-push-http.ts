import axios from "axios";
import { db, journal } from "../db/database";
import { FamilleAutomate } from "../types/easyMedicalContract";

/**
 * MODE PUSH HTTPS — Easy Medical hébergé dans le cloud (Vercel, etc.).
 *
 * Le serveur EM ne peut pas joindre le PC labo (IP privée) : c'est CONNECT
 * qui pousse les résultats vers POST {em_url}/api/automates/connect,
 * authentifié par x-connect-key (= cleConnect de l'entreprise EM).
 *
 * Worker périodique : lit les résultats en_attente par famille, envoie le
 * batch au contrat EXACT des endpoints /{famille}/data.json, puis marque
 * les lignes "servi". En cas d'échec réseau : nb_tentatives++ et retry au
 * cycle suivant (l'endpoint EM est idempotent — upsert, pas de doublon).
 *
 * Paramètres (UI > Paramètres, relus à chaud à chaque cycle) :
 *   push_actif=1  push_mode=https  em_url  em_cle  entreprise_id  push_intervalle_s
 */

const FAMILLES: FamilleAutomate[] = ["nfs", "vs", "hormones", "biochimie", "labo"];

function parametre(cle: string, defaut: string): string {
  const row = db.prepare("SELECT valeur FROM parametres WHERE cle = ?").get(cle) as
    | { valeur: string } | undefined;
  return row?.valeur ?? defaut;
}

function configHttp(): { actif: boolean; url: string; cle: string; entreprise: string; intervalle: number } {
  return {
    actif:
      (process.env.CONNECT_PUSH_ACTIF ?? parametre("push_actif", "0")) === "1" &&
      (process.env.CONNECT_PUSH_MODE ?? parametre("push_mode", "tcp")) === "https",
    url: (process.env.CONNECT_EM_URL ?? parametre("em_url", "")).replace(/\/+$/, ""),
    cle: process.env.CONNECT_EM_CLE ?? parametre("em_cle", ""),
    entreprise: process.env.CONNECT_ENTREPRISE ?? parametre("entreprise_id", ""),
    intervalle: Math.max(5, Number(parametre("push_intervalle_s", "15"))),
  };
}

interface LigneDb {
  id: number;
  id_echantillon: string;
  id_patient: string | null;
  nom_patient: string | null;
  prenom_patient: string | null;
  age_patient: string | null;
  sexe_patient: string | null;
  code_parametre: string;
  valeur: string;
  unite: string | null;
  plage_reference: string | null;
  statut: string | null;
  date_analyse: string | null;
}

/** Contrat identique à celui des endpoints pull (json-endpoints). */
function lignesVersContrat(famille: FamilleAutomate, lignes: LigneDb[]): Record<string, unknown>[] {
  return lignes.map((l) => {
    switch (famille) {
      case "nfs":
        return {
          parametres: l.code_parametre, plageRef: l.plage_reference ?? "",
          nom: l.nom_patient ?? "", prenom: l.prenom_patient ?? "",
          ages: l.age_patient ?? "", sexe: l.sexe_patient ?? "",
          numDossier: l.id_patient ?? "", idNfs: String(l.id),
          dateAnalyse: l.date_analyse ?? "", service: "",
          idEchantillon: l.id_echantillon, diagnostic: "",
          status: l.statut ?? "", unite: l.unite ?? "",
          resultat: l.valeur, id: l.id,
        };
      case "vs":
        return {
          parametres: l.code_parametre, resultat: l.valeur, id: l.id,
          unite: l.unite ?? "", dateVitesse: l.date_analyse ?? "",
          numDossier: l.id_echantillon,
        };
      case "hormones":
        return {
          Status: l.statut ?? "", DateHormone: l.date_analyse ?? "",
          Id: l.id, NumPatient: l.id_echantillon,
          Article: l.code_parametre, Echantillon: l.id_echantillon,
          Resultat: l.valeur, Unite: l.unite ?? "", Plage: l.plage_reference ?? "",
        };
      case "biochimie":
        return {
          service: "", sexe: l.sexe_patient ?? "", ages: l.age_patient ?? "",
          date_analyse: l.date_analyse ?? "",
          idPatient: l.id_patient ?? l.id_echantillon,
          chim: l.code_parametre, resultat: l.valeur,
          unite: l.unite ?? "", plage: l.plage_reference ?? "",
          idEchantillon: l.id_echantillon, id: l.id,
        };
      case "labo":
        return {
          id: l.id, echantillon: l.id_echantillon,
          param: l.code_parametre, resultat: l.valeur,
          unite: l.unite ?? "", plage: l.plage_reference ?? "",
          dateAnalyse: l.date_analyse ?? "", statut: l.statut ?? "",
        };
    }
  });
}

const marquerServis = db.transaction((ids: number[]) => {
  const s = db.prepare("UPDATE resultats SET etat_sync='servi' WHERE id=?");
  for (const id of ids) s.run(id);
});

const marquerEchec = db.transaction((ids: number[]) => {
  const s = db.prepare(
    "UPDATE resultats SET nb_tentatives=nb_tentatives+1, etat_sync=CASE WHEN nb_tentatives+1>=10 THEN 'erreur' ELSE 'en_attente' END WHERE id=?"
  );
  for (const id of ids) s.run(id);
});

export class EmPushHttp {
  private timer?: NodeJS.Timeout;
  private enCours = false;

  demarrer(): void {
    const boucle = async () => {
      try {
        await this.cycle();
      } finally {
        const { intervalle } = configHttp();
        this.timer = setTimeout(boucle, intervalle * 1000);
      }
    };
    boucle();
  }

  arreter(): void {
    if (this.timer) clearTimeout(this.timer);
  }

  private async cycle(): Promise<void> {
    if (this.enCours) return;
    const cfg = configHttp();
    if (!cfg.actif) return;
    if (!cfg.url || !cfg.cle || !cfg.entreprise) {
      journal("warn", "push", "Push HTTPS actif mais em_url / em_cle / entreprise_id manquant — vérifiez les paramètres");
      return;
    }
    this.enCours = true;
    try {
      for (const famille of FAMILLES) {
        const lignes = db
          .prepare(
            `SELECT * FROM resultats
             WHERE famille = ? AND etat_sync = 'en_attente'
             ORDER BY id LIMIT 200`
          )
          .all(famille) as unknown as LigneDb[];
        if (!lignes.length) continue;

        const ids = lignes.map((l) => l.id);
        try {
          const rep = await axios.post(
            `${cfg.url}/api/automates/connect`,
            { entrepriseId: cfg.entreprise, famille, lignes: lignesVersContrat(famille, lignes) },
            { headers: { "x-connect-key": cfg.cle }, timeout: 30000 }
          );
          marquerServis(ids);
          journal("info", "push",
            `Push HTTPS ${famille} → ${cfg.url} : ${rep.data?.importes ?? lignes.length}/${lignes.length} importé(s)` +
            (rep.data?.ignores?.length ? ` (${rep.data.ignores.length} ignoré(s) : ${rep.data.ignores.join(",")})` : ""));
        } catch (e) {
          marquerEchec(ids);
          journal("erreur", "push",
            `Échec push HTTPS ${famille} : ${axios.isAxiosError(e) ? `${e.response?.status ?? ""} ${e.message}` : String(e)}`);
        }
      }
    } finally {
      this.enCours = false;
    }
  }
}
