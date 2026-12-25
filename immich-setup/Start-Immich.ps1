$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Install Docker Desktop, start it, then run this script again.' }
& docker info *> $null
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop and wait until it is ready, then run this script again.' }
if (-not (Test-Path 'docker-compose.yml')) {
  Write-Host 'Downloading the official Immich Compose file...'
  Invoke-WebRequest 'https://github.com/immich-app/immich/releases/latest/download/docker-compose.yml' -OutFile 'docker-compose.yml'
}
if (-not (Test-Path '.env')) {
  Write-Host 'Downloading the official Immich configuration...'
  Invoke-WebRequest 'https://github.com/immich-app/immich/releases/latest/download/example.env' -OutFile '.env.download'
  $envFile = Get-Content '.env.download' -Raw
  if ($envFile -notmatch '(?m)^DB_DATA_LOCATION=' -or $envFile -notmatch '(?m)^DB_PASSWORD=') { Remove-Item '.env.download'; throw 'The downloaded Immich configuration changed. Check the official setup guide.' }
  $bytes = New-Object byte[] 24
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes); $rng.Dispose()
  $secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $envFile = $envFile -replace '(?m)^DB_DATA_LOCATION=.*$', 'DB_DATA_LOCATION=pgdata'
  $envFile = $envFile -replace '(?m)^DB_PASSWORD=.*$', "DB_PASSWORD=$secret"
  [System.IO.File]::WriteAllText((Join-Path $PSScriptRoot '.env'), $envFile, [System.Text.Encoding]::ASCII)
  Remove-Item '.env.download'
}
New-Item -ItemType Directory -Force 'blomp-photos' | Out-Null
Write-Host 'Starting Immich. The first startup downloads several containers and can take time.'
& docker compose up -d
if ($LASTEXITCODE -ne 0) { throw 'Docker could not start Immich. Review the output above.' }
Write-Host 'Open http://localhost:2283 on this computer and create your Immich admin account.'
Write-Host 'Follow IMMICH-SETUP.txt to copy photos and connect the external library.'
