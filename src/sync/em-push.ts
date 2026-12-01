import net from "net";
import { ResultatNormalise } from "../types/resultat";
import { FamilleAutomate } from "../types/easyMedicalContract";
import { db, journal } from "../db/database";

/**
 * MODE PUSH vers le serveur LIS d'Easy Medical (lis_server, .NET).
 *
 * Protocole exact, extrait de la décompilation de LIS.dll
 * (LIS.Service.{Nfs,Sedimentation,HormoneService,BiochimieService}) :
 *
 *  - 4 TcpListener : NFS 5600, VS 5800, Hormones 5900, Biochimie 7118 ;
 *  - le client se connecte, envoie UNE trame de records HL7-v2-like
 *    (`\v` en tête toléré, records séparés par \r, champs par "|") ;
 *  - le serveur parse par POSITION de champ puis ferme — pas d'ACK.
 *
 * ATTENTION : plusieurs champs sont lus par index SANS vérification de
 * longueur côté EM (OBR[15] biochimie, OBR[9] VS, PID[^1] NFS, OBX[14] VS).
 * Un record trop court provoque une exception côté EM et la perte du
 * message — les champs sont donc construits ici à position exacte.
 *
 * Positions attendues (index dans le split "|") :
 *  NFS        : PID[3]=numDossier, PID[5]=NOM^PRENOM, PID[dernier]=sexe ;
 *               PV1[2]=typeExamen, PV1[3]=service ;
 *               OBR|1 : [3]=idEchantillon, [7]=dateAnalyse yyyyMMddHHmmss ;
 *               OBX|4 : [5]=âge ;
 *               OBX|7..35 : [3]=X^CODE, [5]=résultat, [6]=unité, [7]=plage
 *  VS         : OBR [3]=idEchantillon, [9]=hauteur ;
 *               OBX [4]="ESR" : [5]+[6]=valeur+unité, [9]=température,
 *               [10]=Vs, [14]=date yyyyMMddHHmmss ;
 *               OBX [4]="KATZ" : [5]+[6]
 *  Hormones   : OBR [2]=non, [3]=NumPatient=Echantillon, [6]=Article,
 *               [7]=date "dd-MM-yyyy HH:mm:ss" ;
 *               OBX [5]=résultat, [6]=unité, [7]=plage
 *  Biochimie  : PID [2]=idPatient ;
 *               OBR [2]=cdbar, [3]=idEchantillon, [6]=service, [7]=sexe,
 *               [8]=date yyyyMMddHHmmss, [10]=diagnostic, [15]=typeEchantillon ;
 *               chaque OBX : [4]=chim, [5]=résultat, [6]=unité,
 *               [7]=marque, [8]=plage
 */

/** Ports par défaut du lis_server Easy Medical — surchargeables par
 *  paramètre `push_port_<famille>` dans l'UI (déploiement multi-sites). */
const PORTS_DEFAUT: Record<FamilleAutomate, number> = {
  nfs: 5600,
  vs: 5800,
  hormones: 5900,
  biochimie: 7118,
  labo: 0, // pas de listener TCP lis_server — le canal labo passe par pull /labo/data.json ou push HTTPS
};

function parametre(cle: string, defaut: string): string {
  const row = db.prepare("SELECT valeur FROM parametres WHERE cle = ?").get(cle) as
    | { valeur: string }
    | undefined;
  return row?.valeur ?? defaut;
}

/** Configuration push lue à chaud (modifiable dans l'UI sans redémarrage). */
function configPush(famille: FamilleAutomate): { actif: boolean; hote: string; port: number } {
  return {
    actif:
      (process.env.CONNECT_PUSH_ACTIF ?? parametre("push_actif", "0")) === "1",
    hote:
      process.env.CONNECT_PUSH_HOTE ?? parametre("push_hote", "127.0.0.1"),
    port: Number(
      process.env[`CONNECT_PUSH_PORT_${famille.toUpperCase()}`] ??
        parametre(`push_port_${famille}`, String(PORTS_DEFAUT[famille]))
    ),
  };
}

const pad2 = (n: number) => String(n).padStart(2, "0");

const fmt14 = (d: Date) =>
  `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;

const fmtHormone = (d: Date) =>
  `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

function dateDe(r: ResultatNormalise): Date {
  const d = r.dateAnalyse ? new Date(r.dateAnalyse) : new Date();
  return isNaN(d.getTime()) ? new Date() : d;
}

/** Construit un record en plaçant chaque valeur à son index exact. */
function record(type: string, champs: Record<number, string>): string {
  const max = Math.max(0, ...Object.keys(champs).map(Number));
  const arr = [type];
  for (let i = 1; i <= max; i++) arr.push(champs[i] ?? "");
  return arr.join("|");
}

/** Construit les records d'un échantillon (groupe de résultats). */
export function construireMessage(famille: FamilleAutomate, rs: ResultatNormalise[]): string[] {
  const r0 = rs[0];
  const ech = r0.idEchantillon;
  const d = dateDe(r0);

  if (famille === "nfs") {
    const lignes = [
      record("PID", { 3: r0.idPatient ?? "", 5: `${r0.nomPatient ?? ""}^${r0.prenomPatient ?? ""}`, 8: r0.sexePatient ?? "" }),
      record("PV1", { 2: "", 3: "" }),
      record("OBR", { 1: "1", 3: ech, 7: fmt14(d) }),
      record("OBX", { 1: "4", 3: "AGE", 5: r0.agePatient != null ? String(r0.agePatient) : "" }),
    ];
    rs.slice(0, 29).forEach((r, i) =>
      lignes.push(
        record("OBX", {
          1: String(7 + i),
          3: `X^${r.codeParametre}`,
          5: r.valeur,
          6: r.unite ?? "",
          7: r.plageReference ?? "",
        })
      )
    );
    return lignes;
  }

  if (famille === "vs") {
    const lignes = [record("OBR", { 1: "1", 3: ech, 9: "" })];
    for (const r of rs) {
      if (r.codeParametre.toUpperCase().includes("KATZ")) {
        lignes.push(record("OBX", { 4: "KATZ", 5: r.valeur, 6: r.unite ?? "" }));
      } else {
        lignes.push(
          record("OBX", { 4: "ESR", 5: r.valeur, 6: r.unite ?? "", 10: r.valeur, 14: fmt14(d) })
        );
      }
    }
    return lignes;
  }

  if (famille === "hormones") {
    const lignes: string[] = [];
    for (const r of rs) {
      lignes.push(record("OBR", { 1: "1", 3: ech, 6: r.codeParametre, 7: fmtHormone(dateDe(r)) }));
      lignes.push(
        record("OBX", { 5: r.valeur, 6: r.unite ?? "", 7: r.plageReference ?? "" })
      );
    }
    return lignes;
  }

  // biochimie — OBR[15] est lu sans garde : index 15 obligatoire
  const lignes = [
    record("PID", { 1: "1", 2: r0.idPatient ?? ech }),
    record("OBR", {
      1: "1",
      2: ech,
      3: ech,
      7: r0.sexePatient ?? "",
      8: fmt14(d),
      15: "",
    }),
  ];
  for (const r of rs) {
    lignes.push(
      record("OBX", {
        4: r.codeParametre,
        5: r.valeur,
        6: r.unite ?? "",
        8: r.plageReference ?? "",
      })
    );
  }
  return lignes;
}

/** Envoie une trame vers un listener EM : connexion → écriture → fermeture. */
function envoyerTrame(hote: string, port: number, records: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const trame = "\v" + records.join("\r") + "\r";
    const sock = net.createConnection({ host: hote, port });
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`Timeout envoi ${hote}:${port}`));
    }, 5000);
    sock.once("connect", () => sock.end(trame, "ascii"));
    sock.once("close", () => {
      clearTimeout(timer);
      resolve();
    });
    sock.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

interface Groupe {
  famille: FamilleAutomate;
  items: ResultatNormalise[];
  timer: NodeJS.Timeout;
}

/**
 * Émetteur push : regroupe les résultats par échantillon (les connecteurs
 * émettent paramètre par paramètre, le serveur EM attend le message complet),
 * puis envoie après 1,5 s sans nouveau résultat du même échantillon.
 */
export class EmPush {
  private groupes = new Map<string, Groupe>();

  pousser(r: ResultatNormalise): void {
    const famille = (r.famille ?? "biochimie") as FamilleAutomate;
    if (!PORTS_DEFAUT[famille]) return;
    if (!configPush(famille).actif) return;

    const cle = `${famille}|${r.idEchantillon}`;
    const g = this.groupes.get(cle);
    if (g) {
      clearTimeout(g.timer);
      g.items.push(r);
      g.timer = setTimeout(() => this.flusher(cle), 1500);
    } else {
      this.groupes.set(cle, {
        famille,
        items: [r],
        timer: setTimeout(() => this.flusher(cle), 1500),
      });
    }
  }

  private async flusher(cle: string): Promise<void> {
    const g = this.groupes.get(cle);
    if (!g) return;
    this.groupes.delete(cle);
    const records = construireMessage(g.famille, g.items);
    const { hote, port } = configPush(g.famille);
    try {
      await envoyerTrame(hote, port, records);
      journal(
        "info",
        "push",
        `Push ${g.famille} → ${hote}:${port} (${g.items.length} résultat(s), éch. ${g.items[0].idEchantillon})`
      );
    } catch (e) {
      journal("erreur", "push", `Échec push ${g.famille} : ${String(e)}`);
    }
  }
}
