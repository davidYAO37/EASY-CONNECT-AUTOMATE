#!/usr/bin/env node
/**
 * Construit le dossier release/ autonome de CONNECT :
 *
 *   release/
 *   ├── node.exe                 (Node portable, copié de la machine de build)
 *   ├── app/                     (TypeScript compilé + ui/public)
 *   ├── node_modules/            (dépendances de production uniquement)
 *   ├── Lancer CONNECT.bat       (mode console, pour tests/débogage)
 *   ├── installer-service.bat    (service Windows via Task Scheduler)
 *   ├── desinstaller-service.bat
 *   └── DEPLOIEMENT.md
 *
 * Usage : npm run release
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const RELEASE = path.join(ROOT, "release");
const run = (cmd, opts = {}) => { console.log("> " + cmd); execSync(cmd, { stdio: "inherit", ...opts }); };
const cp = (src, dst) => { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); };
const cpDir = (src, dst) => fs.cpSync(src, dst, { recursive: true });

console.log("=== Build TypeScript ===");
run("npx tsc -p tsconfig.json", { cwd: ROOT });

console.log("=== Release ===");
if (fs.existsSync(RELEASE)) fs.rmSync(RELEASE, { recursive: true });
fs.mkdirSync(RELEASE, { recursive: true });

// 1. Code compilé + UI
cpDir(path.join(ROOT, "dist"), path.join(RELEASE, "app"));
cpDir(path.join(ROOT, "src", "ui", "public"), path.join(RELEASE, "app", "ui", "public"));

// 2. node.exe portable (même version que la machine → ABI natif garanti)
cp(process.execPath, path.join(RELEASE, "node.exe"));

// 3. Dépendances de production seulement
const pkgLite = { dependencies: require(path.join(ROOT, "package.json")).dependencies };
fs.writeFileSync(
  path.join(RELEASE, "package.json"),
  JSON.stringify(pkgLite, null, 2)
);
run("npm install --omit=dev --no-audit --no-fund", { cwd: RELEASE });

// 4. Scripts d'exploitation + doc de déploiement
cpDir(path.join(ROOT, "installer"), RELEASE);

// 5. Dossier data (créé aussi au runtime)
fs.mkdirSync(path.join(RELEASE, "data"), { recursive: true });

console.log("\n=== release/ prêt ===");
console.log("Test console : release\\Lancer CONNECT.bat");
console.log("Service      : clic droit sur installer-service.bat → Exécuter en administrateur");
