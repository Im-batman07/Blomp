$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command rclone -ErrorAction SilentlyContinue)) { throw 'Install rclone and configure the blomp-swift remote first. See IMMICH-SETUP.txt.' }
$email = (Read-Host 'Enter your Blomp account email (not your password)').Trim()
if ($email -notmatch '^[^\s/:\\]+@[^\s/:\\]+$') { throw 'Enter the same email address used to sign into Blomp.' }
Write-Host 'This copies your Blomp files into the blomp-photos folder on this computer.'
Write-Host 'It can use substantial disk space and internet data. It does not delete from Blomp.'
$confirmation = Read-Host 'Type COPY to start, or press Enter to cancel'
if ($confirmation -cne 'COPY') { Write-Host 'Cancelled.'; exit 0 }
New-Item -ItemType Directory -Force 'blomp-photos' | Out-Null
& rclone copy "blomp-swift:$email" (Join-Path $PSScriptRoot 'blomp-photos') --progress
if ($LASTEXITCODE -ne 0) { throw 'Copy did not finish successfully. Review the rclone message and retry. Existing cloud files were not deleted.' }
Write-Host 'Copy finished. In Immich, scan the /blomp external library again to pick up new files.'
