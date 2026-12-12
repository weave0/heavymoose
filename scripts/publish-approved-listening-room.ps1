#requires -version 5.1
<#
Usage, from the repository root:
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Prepare
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Publish

  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1 -Preview

Default: read-only SHA audit, with zero mutations.
-Prepare: copy 103 verified MP3s to Git-ignored streaming assets, validate and build locally.
-Preview: same preflight, then deploy to the isolated Pages PREVIEW branch (never production) and
          verify every published file and every MP3 (SHA-256 + byte ranges) over HTTPS.
-Publish: same preflight; refuses unless the identical build already passed -Preview. Records the
          current production deployment as the rollback target, deploys heavymoose-listen ONLY,
          then verifies all files/MP3s on https://listen.heavymoose.com.
#>
[CmdletBinding()]
param(
  [string]$Source = 'C:\Heavy Moose\Approved Album Tracks',
  [switch]$Prepare,
  [switch]$Preview,
  [switch]$Publish,
  [string]$PreviewBranch = 'release-preview',
  [int]$ExpectTracks = 128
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
  if (-not ($Prepare -or $Preview -or $Publish)) {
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
  Run-Step "Require exactly $ExpectTracks playable files, correct app icons and every media checksum" 'node' @('scripts/verify-listen-release.cjs','--require-approved','--expect-tracks',"$ExpectTracks")
  if (-not ($Preview -or $Publish)) {
    Write-Host ''
    Write-Host 'Verified release created in dist/listen. Nothing published.' -ForegroundColor Green
    Write-Host 'Open with: node scripts/preview-listen.cjs'
    Write-Host 'To publish the same complete bundle, rerun this script with -Publish.'
    return
  }
  if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { throw 'npx is required for the no-cost Wrangler publish.' }
  $evidence = Join-Path $project 'dist\release-evidence'
  New-Item -ItemType Directory -Force $evidence | Out-Null
  $releaseId = (Get-Content -Raw (Join-Path $project 'dist\listen-release-manifest.json') | ConvertFrom-Json).releaseId
  Write-Host "Release id: $releaseId"
  & npx --yes wrangler@4.169.1 whoami *> (Join-Path $evidence 'wrangler-whoami.txt')
  if ($LASTEXITCODE -ne 0 -or (Select-String -Quiet -Path (Join-Path $evidence 'wrangler-whoami.txt') -Pattern 'Not logged in|expired')) {
    throw 'AUTH BLOCKER: Wrangler is not signed in. Run "npx wrangler@4 login" in an interactive terminal, then rerun. Production is unchanged.'
  }
  if ($Preview) {
    Run-Step "Deploy isolated HTTPS preview (branch $PreviewBranch, not production)" 'npx' @('--yes','wrangler@4.169.1','pages','deploy','dist/listen','--project-name=heavymoose-listen',"--branch=$PreviewBranch",'--commit-dirty=true')
    $previewUrl = "https://$PreviewBranch.heavymoose-listen.pages.dev"
    Start-Sleep -Seconds 10
    Run-Step "Verify every file and MP3 on $previewUrl" 'node' @('scripts/verify-listen-deployment.cjs','--base',$previewUrl,'--expect-tracks',"$ExpectTracks",'--waive-pages-dev-range-200','--wait-for-release','300','--out',(Join-Path $evidence 'preview-verification.json'))
    Write-Host ''
    Write-Host "PREVIEW VERIFIED: $previewUrl (release $releaseId)" -ForegroundColor Green
    Write-Host "Next: run node scripts/e2e-listen.mjs --base <preview> --expect-tracks $ExpectTracks, then rerun with -Publish."
    return
  }
  # -Publish: the identical build must already have passed the HTTPS preview gate.
  $pv = Join-Path $evidence 'preview-verification.json'
  if (!(Test-Path $pv)) { throw 'Publish refused: no preview verification. Run -Preview first. Production is unchanged.' }
  $pvs = (Get-Content -Raw $pv | ConvertFrom-Json).summary
  if ($pvs.waiver) { Write-Host "Preview range waiver: $($pvs.waiver.type) ($($pvs.waiver.approvedBy); $($pvs.waiver.filesWaived) files)" -ForegroundColor Yellow }
  if ($pvs.releaseId -ne $releaseId -or $pvs.problems.Count -ne 0 -or $pvs.audioOk -ne $ExpectTracks) {
    throw "Publish refused: preview evidence is for release $($pvs.releaseId) with $($pvs.problems.Count) problems / $($pvs.audioOk) verified MP3s. Production is unchanged."
  }
  Write-Host ''
  Write-Host 'Recording the current production deployment as the rollback target...' -ForegroundColor Yellow
  $rb = Join-Path $evidence 'rollback-target.json'
  & npx --yes wrangler@4.169.1 pages deployment list --project-name=heavymoose-listen --environment=production --json > $rb
  if ($LASTEXITCODE -ne 0) { throw 'Could not record rollback target. Production is unchanged.' }
  $previous = (Get-Content -Raw $rb | ConvertFrom-Json) | Select-Object -First 1
  Write-Host "Rollback target: $($previous.Id) $($previous.Deployment) ($($previous.Source))"
  Write-Host 'Only the separate heavymoose-listen project will be updated.'
  Run-Step 'Publish complete verified audio and PWA to heavymoose-listen production' 'npx' @('--yes','wrangler@4.169.1','pages','deploy','dist/listen','--project-name=heavymoose-listen','--branch=main','--commit-dirty=true')
  Start-Sleep -Seconds 15
  & node scripts/verify-listen-deployment.cjs --base https://listen.heavymoose.com --expect-tracks $ExpectTracks --wait-for-release 600 --out (Join-Path $evidence 'production-verification.json')
  if ($LASTEXITCODE -ne 0) {
    Write-Warning 'PRODUCTION VERIFICATION FAILED. Roll back now: Cloudflare dashboard > Workers & Pages > heavymoose-listen > Deployments >'
    Write-Warning "deployment $($previous.Id) > ... > Rollback to this deployment. (Main heavymoose project untouched.)"
    throw 'Production verification failed.'
  }
  Write-Host "PRODUCTION VERIFIED: https://listen.heavymoose.com now serves release $releaseId." -ForegroundColor Green
  Write-Host "Rollback target if ever needed: heavymoose-listen deployment $($previous.Id)"
  Write-Host 'On an Android phone: visit https://listen.heavymoose.com, tap Get the app, and install from Chrome.'
  Write-Host 'This is a web PWA, not a native Android Auto catalog browser.'
} finally { Pop-Location }
