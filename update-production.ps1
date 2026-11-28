# update-production.ps1 — cycle complet de livraison EASY-MEDICAL CONNECT
#
#   1. npm run release          → build TS + release/ autonome
#   2. Seed connect.sqlite      → release/data (automates + mappings, données purgées)
#   3. Copie release → C:\EasyConnectInstaller\Connect + SeedData
#   4. Recompilation ISCC       → Output\EasyConnect_Setup_v<ver>.exe
#
# Usage :
#   powershell -ExecutionPolicy Bypass -File .\update-production.ps1
#   powershell -ExecutionPolicy Bypass -File .\update-production.ps1 -SkipInstaller   # release seule
#   powershell -ExecutionPolicy Bypass -File .\update-production.ps1 -KeepData        # ne pas purger résultats/journaux du seed

param(
    [switch]$SkipInstaller,
    [switch]$KeepData
)

$ErrorActionPreference = "Stop"

$ROOT       = $PSScriptRoot
$INSTALLER  = "C:\EasyConnectInstaller"
$ISCC       = "$env:LOCALAPPDATA\Programs\Inno Setup 7\ISCC.exe"
$RELEASE_DB = "$ROOT\release\data\connect.sqlite"
$DEV_DB     = "$ROOT\data\connect.sqlite"

function Step($msg) { Write-Host "`n=== $msg ===" -ForegroundColor Cyan }

# ---------------------------------------------------------------- 1. Release
Step "Build release"
Push-Location $ROOT
npm run release
if ($LASTEXITCODE -ne 0) { throw "npm run release a échoué" }
Pop-Location

# ---------------------------------------------------------------- 2. Seed DB
Step "Seed de la base préconfigurée"
if (-not (Test-Path $DEV_DB)) { throw "Base dev introuvable : $DEV_DB" }
New-Item -ItemType Directory -Force -Path (Split-Path $RELEASE_DB) | Out-Null
Copy-Item $DEV_DB $RELEASE_DB -Force

if (-not $KeepData) {
    node -e "const db=require('better-sqlite3')(process.argv[1]);db.prepare('DELETE FROM resultats').run();db.prepare('DELETE FROM journaux').run();db.exec('VACUUM');" $RELEASE_DB
    if ($LASTEXITCODE -ne 0) { throw "Purge du seed échouée" }
}
node -e "const db=require('better-sqlite3')(process.argv[1],{readonly:true});console.log('  seed:',db.prepare('SELECT COUNT(*) c FROM automates').get().c,'automates,',db.prepare('SELECT COUNT(*) c FROM mappings').get().c,'mappings')" $RELEASE_DB

# ---------------------------------------------------------------- 3. Payload installateur
if (-not $SkipInstaller) {
    Step "Copie vers $INSTALLER"
    if (Test-Path "$INSTALLER\Connect") { Remove-Item "$INSTALLER\Connect" -Recurse -Force }
    Copy-Item "$ROOT\release" "$INSTALLER\Connect" -Recurse
    New-Item -ItemType Directory -Force -Path "$INSTALLER\SeedData" | Out-Null
    Copy-Item $RELEASE_DB "$INSTALLER\SeedData\connect.sqlite" -Force
    Write-Host "  Payload Connect\ + SeedData\ à jour"

    # ------------------------------------------------------------ 4. ISCC
    Step "Recompilation installateur"
    if (-not (Test-Path $ISCC)) { throw "ISCC introuvable : $ISCC" }
    & $ISCC "$INSTALLER\Setup\EasyConnect.iss"
    if ($LASTEXITCODE -ne 0) { throw "Compilation Inno Setup échouée" }
    Get-ChildItem "$INSTALLER\Output\*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1 |
        ForEach-Object { Write-Host "`n  → $($_.FullName)  ($([math]::Round($_.Length/1MB,1)) Mo)" -ForegroundColor Green }
}

Write-Host "`n=== Terminé ===" -ForegroundColor Green
