#requires -version 5.1
<#
Usage, from the repository root:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Prepare
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish

Default: read-only SHA audit, with zero mutations.
-Prepare: copy 103 verified MP3s to Git-ignored streaming assets, validate and build locally.
-Publish: same preflight followed by an authenticated Wrangler deploy to heavymoose-listen ONLY.
#>
[CmdletBinding()]
param(
  [string]$Source = 'C:\Heavy Moose\Approved Album Tracks',
  [switch]$Prepare,
  [switch]$Publish
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
function Run-Step {
  param([string]$Label,[string]$Exe,[string[]]$Arg)
  Write-Host ''
  Write-Host "=== $Label ===" -ForegroundColor Cyan
  & $Exe @Arg
  if ($LASTEXITCODE -ne 0) { throw "Stopped: $Label (exit $LASTEXITCODE). Production is unchanged." }
}
Push-Location $project
try {
  if (!(Test-Path -LiteralPath $Source -PathType Container)) {
    throw "Approved source folder not found: $Source"
  }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required.' }
  Write-Host 'HEAVY MOOSE - APPROVED LISTENING ROOM RELEASE' -ForegroundColor Green
  Write-Host "Source: $Source"
  Write-Host 'Destination: independent Cloudflare Pages project heavymoose-listen'
  Write-Host 'Original music, production homepage and DNS will not be changed.'
  Run-Step 'Verify 103 artist-approved recordings (read-only)' 'node' @('scripts/prepare-approved-albums.cjs','--source',$Source)
  if (-not ($Prepare -or $Publish)) {
    Write-Host ''
    Write-Host 'Read-only audit passed. No copies, uploads or changes made.' -ForegroundColor Green
    Write-Host 'To build a local release add -Prepare. To deploy after verification, use -Publish.'
    return
  }
  Run-Step 'Stage exact approved MP3s without overwriting originals' 'node' @('scripts/prepare-approved-albums.cjs','--source',$Source,'--apply')
  Run-Step 'Hydrate the existing Restricted recordings from the verified live hashes' 'node' @('scripts/hydrate-listen.cjs')
  Run-Step 'Test the listening controls, artwork, queue, no-login storage and source importer' 'node' @('--test','scripts/test-listen.mjs')
  Run-Step 'Validate application syntax' 'node' @('--check','listen/app.js')
  Run-Step 'Build isolated static Listening Room' 'node' @('scripts/build-listen.cjs')
  Run-Step 'Require all 128+ playable files, correct app icons and every media checksum' 'node' @('scripts/verify-listen-release.cjs','--require-approved')
  if (-not $Publish) {
    Write-Host ''
    Write-Host 'Verified release created in dist/listen. Nothing published.' -ForegroundColor Green
    Write-Host 'Open with: node scripts/preview-listen.cjs'
    Write-Host 'To publish the same complete bundle, rerun this script with -Publish.'
    return
  }
  if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { throw 'npx is required for the no-cost Wrangler publish.' }
  Write-Host ''
  Write-Host 'Cloudflare sign-in must already be available through Wrangler.' -ForegroundColor Yellow
  Write-Host 'Only the separate heavymoose-listen project will be updated.'
  Run-Step 'Publish complete verified audio and PWA to heavymoose-listen' 'npx' @('--yes','wrangler@4','pages','deploy','dist/listen','--project-name=heavymoose-listen','--branch=main')
  Write-Host ''
  Write-Host 'Cloudflare deployment command finished successfully.' -ForegroundColor Green
  try {
    $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $live = Invoke-RestMethod -Uri "https://listen.heavymoose.com/catalog.json?verify=$stamp" -TimeoutSec 20
    if ($live.tracks.Count -ge 128) {
      Write-Host "Published catalog now reports $($live.tracks.Count) playable tracks." -ForegroundColor Green
    } else {
      Write-Warning "Cloudflare domain still reports $($live.tracks.Count) tracks. Allow propagation, then recheck."
    }
  } catch { Write-Warning 'Could not verify the public domain immediately. Check https://listen.heavymoose.com and the Wrangler deployment link.' }
  Write-Host 'On an Android phone: visit https://listen.heavymoose.com, tap Get the app, and install from Chrome.'
  Write-Host 'This is a web PWA, not a native Android Auto catalog browser.'
} finally { Pop-Location }
