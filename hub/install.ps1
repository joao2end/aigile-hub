# Installs or updates the Aigile hub with Docker (hub + Postgres) on Windows. Safe to run again:
# it keeps .env and the data, rebuilds the image and restarts the containers.
#
#   powershell -ExecutionPolicy Bypass -File hub\install.ps1                    this machine only, http://localhost:3000
#   powershell -ExecutionPolicy Bypass -File hub\install.ps1 -Lan               the local network (no HTTPS)
#   powershell -ExecutionPolicy Bypass -File hub\install.ps1 -Domain hub.exemplo.com    HTTPS with an automatic certificate
param([string]$Domain = '', [switch]$Lan)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker não encontrado. Instale o Docker Desktop: https://docs.docker.com/get-docker/' }
docker compose version | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Falta o Docker Compose v2 (comando: docker compose).' }

function New-Secret {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return -join ($bytes | ForEach-Object { $_.ToString('x2') })
}
# Docker reads .env as UTF-8 without a byte order mark.
function Save-Env([string[]]$Lines) { [System.IO.File]::WriteAllLines((Join-Path $PSScriptRoot '.env'), $Lines, (New-Object System.Text.UTF8Encoding $false)) }
function Get-EnvValue([string]$Key) {
  $line = Get-Content .env | Where-Object { $_ -like "$Key=*" } | Select-Object -Last 1
  if ($line) { return $line.Substring($Key.Length + 1) } else { return '' }
}
function Set-EnvValue([string]$Key, [string]$Value) {
  $lines = @(Get-Content .env | Where-Object { $_ -notlike "$Key=*" })
  Save-Env ($lines + "$Key=$Value")
}

if (-not (Test-Path .env)) {
  Save-Env @('# Created by install.ps1. See .env.example for every setting.', "AIGILE_SETUP_TOKEN=$(New-Secret)")
  # Postgres takes its password only when its volume is created: a hub started before this
  # installer existed keeps the password it has.
  $project = if ($env:COMPOSE_PROJECT_NAME) { $env:COMPOSE_PROJECT_NAME } else { (Split-Path -Leaf $PSScriptRoot).ToLower() }
  if (docker volume ls -q --filter label=com.docker.compose.volume=hubdata --filter "label=com.docker.compose.project=$project") {
    Write-Host 'Já existe um banco deste hub: mantida a senha atual do Postgres.'
  } else {
    Set-EnvValue 'POSTGRES_PASSWORD' (New-Secret)
  }
  Write-Host 'Criado hub\.env.'
}
# Password of MinIO (attachments), for a new hub and for one installed before MinIO was part of it.
if (-not (Get-EnvValue 'MINIO_ROOT_PASSWORD')) { Set-EnvValue 'MINIO_ROOT_PASSWORD' (New-Secret) }

if ($Domain) {
  Set-EnvValue 'AIGILE_DOMAIN' $Domain
  Set-EnvValue 'AIGILE_PUBLIC_URL' "https://$Domain"
  Set-EnvValue 'AIGILE_BIND' '127.0.0.1'
  Set-EnvValue 'COMPOSE_PROFILES' 'https'
} elseif ($Lan) {
  Set-EnvValue 'AIGILE_BIND' '0.0.0.0'
  Write-Host 'Aberto para a rede local, sem HTTPS. Defina AIGILE_PUBLIC_URL em hub\.env com o endereço que as pessoas usam (http://<ip>:3000).'
} elseif (-not (Get-EnvValue 'AIGILE_PUBLIC_URL')) {
  $port = Get-EnvValue 'AIGILE_PORT'
  if (-not $port) { $port = '3000' }
  Set-EnvValue 'AIGILE_PUBLIC_URL' "http://localhost:$port"
}

docker compose up -d --build
if ($LASTEXITCODE -ne 0) { throw 'docker compose falhou.' }

Write-Host -NoNewline 'Esperando o hub responder'
$healthy = $false
foreach ($n in 1..60) {
  $id = docker compose ps -q hub
  if ($id -and (docker inspect -f '{{.State.Health.Status}}' $id) -eq 'healthy') { $healthy = $true; break }
  Write-Host -NoNewline '.'
  Start-Sleep -Seconds 2
}
if (-not $healthy) { throw 'O hub não respondeu em 2 minutos. Veja: docker compose logs hub' }

$url = Get-EnvValue 'AIGILE_PUBLIC_URL'
if (-not $url) { $url = 'http://localhost:3000' }
Write-Host "`n`nHub no ar: $url"
Write-Host "Na primeira visita, crie a conta de quem administra o hub. O código de instalação é:`n  $(Get-EnvValue 'AIGILE_SETUP_TOKEN')"
Write-Host 'Depois: cadastre o projeto, convide as pessoas e cada uma liga a própria IA em Tokens de IA.'
