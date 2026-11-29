<#
  Career OS : désinstallation (installation faite avec la commande du site).
  Supprime l'application, Node.js et Claude Code installés pour elle, les raccourcis et l'entrée dans
  « Applications installées ». Tes données sont conservées : %USERPROFILE%\CareerOS (documents, sauvegardes,
  réglages) et %USERPROFILE%\.careeros (ta base).
#>
$ErrorActionPreference = 'Stop'
$App = Split-Path -Parent $PSScriptRoot
$Base = Split-Path -Parent $App

function Get-EnvValue([string]$Name, [string]$Default) {
  $file = Join-Path $App '.env'
  if (Test-Path $file) {
    $line = Get-Content $file | Where-Object { $_ -match "^\s*$Name\s*=" } | Select-Object -First 1
    if ($line) { return ($line -split '=', 2)[1].Trim() }
  }
  return $Default
}

$Url = Get-EnvValue 'APP_URL' 'http://localhost:3000'
# The folder of the user's files (older installs only wrote its backups folder).
$Data = (Get-EnvValue 'CAREER_OS_DATA_DIR' (Split-Path -Parent (Get-EnvValue 'BACKUPS_DIR' (Join-Path $env:USERPROFILE 'CareerOS\backups')))) -replace '/', '\'
$Db = (Get-EnvValue 'CAREER_OS_DB_DIR' (Join-Path $env:USERPROFILE '.careeros\db')) -replace '/', '\'

Write-Host ''
Write-Host '  Désinstaller Career OS' -ForegroundColor Cyan
Write-Host "  Tes documents et sauvegardes restent dans : $Data"
Write-Host "  Ta base reste dans : $Db"
Write-Host ''

try {
  $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 "$Url/api/health"
  Write-Host '  Career OS est ouvert : ferme d''abord sa fenêtre (« Career OS » dans la barre des tâches), puis relance la désinstallation.' -ForegroundColor Yellow
  Read-Host '  Appuie sur Entrée pour fermer'
  return
} catch { }

$answer = Read-Host '  Supprimer Career OS de cet ordinateur ? (o/n)'
if ($answer -notmatch '^(o|oui|y|yes)$') { Write-Host '  Rien n''a été supprimé.'; return }

Set-Location $env:TEMP
$desktop = [Environment]::GetFolderPath('Desktop')
$programs = [Environment]::GetFolderPath('Programs')
Remove-Item -LiteralPath (Join-Path $desktop 'Career OS.lnk') -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $programs 'Career OS') -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CareerOS' -Recurse -Force -ErrorAction SilentlyContinue
# Node.js handles the deep library paths that Remove-Item (PowerShell 5) cannot delete.
$node = Join-Path $Base 'node\node.exe'
if (Test-Path $node) {
  foreach ($dir in 'app', 'claude') {
    & $node -e "require('fs').rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 5 })" (Join-Path $Base $dir)
  }
}
Remove-Item -LiteralPath $Base -Recurse -Force -ErrorAction SilentlyContinue

if (Test-Path $Base) {
  Write-Host "  Certains fichiers sont encore utilisés. Redémarre l'ordinateur puis supprime le dossier : $Base" -ForegroundColor Yellow
} else {
  Write-Host '  Career OS est désinstallé.' -ForegroundColor Green
}
Write-Host "  Tes documents et sauvegardes sont toujours dans : $Data"
Write-Host "  Ta base est toujours dans : $Db"
Read-Host '  Appuie sur Entrée pour fermer'
