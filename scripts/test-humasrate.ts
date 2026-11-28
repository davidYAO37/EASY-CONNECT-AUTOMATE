import net from "net";
import { HumaSRate24PtConnector } from "../src/connectors/humasrate-24pt";
import { ResultatNormalise } from "../src/types/resultat";

const c = new HumaSRate24PtConnector({
  id: "humasrate-01",
  nom: "HumaSRate 24 PT",
  constructeur: "human",
  modele: "HumaSRate 24 PT",
  protocole: "hl7",
  famille: "vs",
  transport: "tcp",
  transportConfig: { host: "127.0.0.1", port: 19505, mode: "serveur" },
  actif: true,
});

const recus: ResultatNormalise[] = [];
c.on("resultat", (r) => recus.push(r));

const trame = [
  "MSH|^~\&|Human|900298|||20261126003520||ORU^R01|18|P|2.3.1||||0||ASCII|||",
  "PID|1|||||||U|||||||||||||||||||||||",
  "OBR|1||FOFANAIDRISSA|Human^900298|Y||||38.750000|2||||||||||||||||||||||||||||||||||||||",
  "OBX|1|BOTH|1|ESR|15|mm/h|0.000000-0.000000||25.0625\\S\\2.0625|11|F|||20100606025208||||",
  "OBX|2|BOTH|2|KATZ|26|mm/h|||25.0625\\S\\2.0625||F|||20100606025208||||",
  "OBX|3|BOTH|4|2HESR|37|mm/2h|||25.0625\\S\\2.0625||F|||20100606025208||||",
].join("\r");

async function main() {
  await c.connecter();
  await new Promise((r) => setTimeout(r, 500));
  const s = net.createConnection({ host: "127.0.0.1", port: 19505 }, () => {
    s.write(Buffer.concat([Buffer.from([0x0b]), Buffer.from(trame, "latin1"), Buffer.from([0x1c, 0x0d])]));
  });
  s.on("data", (d) => {
    console.log("ACK:", d.toString("latin1").replace(/[\x0b\x1c\x0d]/g, ""));
    setTimeout(() => {
      console.log(`\n${recus.length} résultat(s) décodé(s) :`);
      recus.forEach((r) =>
        console.log(`  ${r.idEchantillon} | ${r.codeParametre} = ${r.valeur} ${r.unite ?? ""} | flag=${r.flags ?? ""}`)
      );
      process.exit(recus.length === 3 ? 0 : 1);
    }, 300);
  });
  setTimeout(() => { console.log("TIMEOUT — pas de ACK"); process.exit(1); }, 6000);
}
main();
