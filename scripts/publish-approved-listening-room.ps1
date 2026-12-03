#requires -version 5.1
<#
Listening Room release tool (Cloudflare Pages project heavymoose-listen ONLY; never the heavymoose site).
Run from the repository root. Every mode except the default needs -ExpectTracks (no default: the count
must be stated for each release) and -ArtifactDir (one frozen directory that is built once, previewed,
and published byte-for-byte; nothing is rebuilt between preview and production).

  # 0. Read-only audit of the approved source folder (no copies, no uploads):
  powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-approved-listening-room.ps1

  # 1. Build ONE complete candidate (includes the Git-ignored audio) and freeze it in a new directory:
  ... -Prepare -ExpectTracks 178 -ArtifactDir C:\Users\brett\hm-release\artifacts\candidate-<name>

  # 2. Deploy that frozen directory to a Pages PREVIEW branch and verify it (files, SHA-256, audio type
  #    and length, missing-audio 404, browser suites). pages.dev answers Range with 200, so byte-range
  #    behaviour is reported as a LIMITATION there, never as a pass:
  ... -Preview -ExpectTracks 178 -ArtifactDir <same dir> [-PreviewBranch fix-listen-playback-intent]

  # 3. Publish the identical directory to production (refuses unless step 2 passed for this tree hash).
  #    On a failed production check it redeploys -RollbackDir (a frozen copy of the previous release):
  ... -Publish -ExpectTracks 178 -ArtifactDir <same dir> -RollbackDir <frozen previous release dir>

  # Manual rollback (Pages has no rollback CLI; redeploying the frozen previous artifact is the rollback):
  ... -Rollback -RollbackDir <frozen previous release dir>
#>
[CmdletBinding()]
param(
  [string]$Source = 'C:\Heavy Moose\Approved Album Tracks',
  [switch]$Prepare,
  [switch]$Preview,
  [switch]$Publish,
  [switch]$Rollback,
  [string]$ArtifactDir,
  [string]$RollbackDir,
  [string]$PreviewBranch = 'release-preview',
  [int]$ExpectTracks = 0,
  [string]$Chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe',
  [int]$LocalPort = 3027
)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$wrangler = @('--yes','wrangler@4.169.1')
$pagesProject = 'heavymoose-listen'
$productionBranch = 'main'
$requestedModes = @($Prepare, $Preview, $Publish, $Rollback)
if (@($requestedModes | Where-Object { $_.IsPresent }).Count -gt 1) {
  throw 'Release mode refused: choose one of -Prepare, -Preview, -Publish, or -Rollback. Omit all four for a read-only audit.'
}
# Check before any audit, build, authentication, upload, or rollback work. Pages treats this branch
# as production even when the caller selected -Preview, so never let preview bypass the release gate.
if ($Preview) {
  if ([string]::IsNullOrWhiteSpace($PreviewBranch)) {
    throw 'Preview refused: -PreviewBranch must name a non-production branch.'
  }
  $PreviewBranch = $PreviewBranch.Trim()
  if ($PreviewBranch -ieq $productionBranch) {
    throw "Preview refused: '$PreviewBranch' is the production branch. Use a separate preview branch; production requires -Publish and its release gates."
  }
}
function Run-Step {
  param([string]$Label,[string]$Exe,[string[]]$Arg)
  Write-Host ''
  Write-Host "=== $Label ===" -ForegroundColor Cyan
  & $Exe @Arg
  if ($LASTEXITCODE -ne 0) { throw "Stopped: $Label (exit $LASTEXITCODE). Production is unchanged." }
}
function Require-Artifact([string]$Dir,[string]$What) {
  if (-not $Dir) { throw "$What requires a directory argument." }
  if (!(Test-Path -LiteralPath (Join-Path $Dir 'artifact.json'))) { throw "$What is not a frozen artifact (no artifact.json): $Dir" }
  Run-Step "Re-hash $What (must be unchanged since it was frozen)" 'node' @('scripts/listen-artifact.cjs','hash',$Dir) | Out-Host
  return (Get-Content -Raw (Join-Path $Dir 'artifact.json') | ConvertFrom-Json)
}
function Require-Wrangler([string]$Evidence) {
  if (-not (Get-Command npx -ErrorAction SilentlyContinue)) { throw 'npx is required for the no-cost Wrangler deploy.' }
  & npx @wrangler whoami *> (Join-Path $Evidence 'wrangler-whoami.txt')
  if ($LASTEXITCODE -ne 0 -or (Select-String -Quiet -Path (Join-Path $Evidence 'wrangler-whoami.txt') -Pattern 'Not logged in|expired')) {
    throw 'AUTH BLOCKER: Wrangler is not signed in. Run "npx wrangler@4.169.1 login" in an interactive terminal. Production is unchanged.'
  }
}
function Latest-Deployment([string]$Environment,[string]$Out) {
  & npx @wrangler pages deployment list "--project-name=$pagesProject" "--environment=$Environment" --json > $Out
  if ($LASTEXITCODE -ne 0) { throw "Could not list $Environment deployments." }
  return (Get-Content -Raw $Out | ConvertFrom-Json) | Select-Object -First 1
}
function Deploy-Production([string]$Dir,[string]$Label) {
  Run-Step $Label 'npx' ($wrangler + @('pages','deploy',(Join-Path $Dir 'listen'),"--project-name=$pagesProject","--branch=$productionBranch",'--commit-dirty=true'))
}
function Verify-Production([string]$Dir,[string]$Out) {
  $t = (Get-Content -Raw (Join-Path $Dir 'artifact.json') | ConvertFrom-Json).tracks
  # Console output goes to the host, NOT into the return value: otherwise the caller receives an array of
  # text lines plus the boolean, which is always truthy and would hide a failed check (and skip rollback).
  & node scripts/verify-listen-deployment.cjs --base https://listen.heavymoose.com --expect-tracks $t --manifest (Join-Path $Dir 'listen-release-manifest.json') --dir (Join-Path $Dir 'listen') --wait-for-release 600 --out $Out | Out-Host
  $code = $LASTEXITCODE
  if ($code -eq 0 -and (Test-Path $Out)) { $sum = (Get-Content -Raw $Out | ConvertFrom-Json).summary; if ($sum.problems.Count -ne 0 -or -not $sum.rangeVerified) { $code = 1 } }
  return [bool]($code -eq 0)
}
Push-Location $project
try {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js is required.' }
  Write-Host 'HEAVY MOOSE - LISTENING ROOM RELEASE (Pages project heavymoose-listen only)' -ForegroundColor Green
  if ($Rollback) {
    if (!$RollbackDir) { throw '-Rollback needs -RollbackDir <frozen previous release>.' }
    $rb = Require-Artifact $RollbackDir 'rollback artifact'
    $evidence = "$($RollbackDir.TrimEnd('\'))-evidence"; New-Item -ItemType Directory -Force $evidence | Out-Null
    Require-Wrangler $evidence
    Deploy-Production $RollbackDir "ROLLBACK: redeploy frozen release $($rb.releaseId) to production"
    Start-Sleep -Seconds 15
    if (!(Verify-Production $RollbackDir (Join-Path $evidence ('rollback-verification-' + (Get-Date -Format yyyyMMdd-HHmmss) + '.json')))) { throw 'Rollback deployed but verification failed. Investigate before any further change.' }
    Write-Host "ROLLBACK VERIFIED: production serves release $($rb.releaseId)." -ForegroundColor Green
    return
  }
  if (!(Test-Path -LiteralPath $Source -PathType Container)) { throw "Approved source folder not found: $Source" }
  Write-Host "Source: $Source (originals are read, never modified)"
  Run-Step 'Verify the artist-approved recordings against the import plan (read-only)' 'node' @('scripts/prepare-approved-albums.cjs','--source',$Source)
  if (-not ($Prepare -or $Preview -or $Publish)) {
    Write-Host ''; Write-Host 'Read-only audit passed. No copies, uploads or changes made.' -ForegroundColor Green
    return
  }
  if ($ExpectTracks -le 0) { throw 'Pass -ExpectTracks <number of playable recordings in this release>. There is deliberately no default.' }
  if (!$ArtifactDir) { throw 'Pass -ArtifactDir <directory>: the one frozen candidate that is previewed and then published.' }
  $ArtifactDir = [IO.Path]::GetFullPath($ArtifactDir)
  $evidence = "$($ArtifactDir.TrimEnd('\'))-evidence"
  if ($Prepare) {
    Run-Step 'Stage exact approved MP3s without overwriting originals' 'node' @('scripts/prepare-approved-albums.cjs','--source',$Source,'--apply')
    Run-Step 'Hydrate pinned recordings from verified live hashes' 'node' @('scripts/hydrate-listen.cjs')
    Run-Step 'Unit and source-invariant tests' 'node' @('--test','scripts/test-listen.mjs')
    Run-Step 'Validate application syntax' 'node' @('--check','listen/app.js')
    Run-Step 'Build isolated static Listening Room (dist/listen, with Git-ignored audio)' 'node' @('scripts/build-listen.cjs')
    Run-Step 'Test checksum-bound visual metadata release verification' 'node' @('--test','scripts/test-listen-visual-data.mjs')
    Run-Step 'Analyze all recordings with local FFmpeg before freezing (no network or audio graph)' 'node' @('scripts/build-listen-visual-data.cjs','--all')
    Run-Step "Require exactly $ExpectTracks playable files, app icons, every media checksum and matching visual data" 'node' @('scripts/verify-listen-release.cjs','--require-approved','--require-visual-data','--expect-tracks',"$ExpectTracks")
    Run-Step "Freeze the candidate into $ArtifactDir" 'node' @('scripts/listen-artifact.cjs','freeze',$ArtifactDir)
    Write-Host ''; Write-Host "CANDIDATE FROZEN: $ArtifactDir. Nothing deployed. Next: -Preview with the same -ArtifactDir." -ForegroundColor Green
    return
  }
  $id = Require-Artifact $ArtifactDir 'candidate artifact'
  if ($id.tracks -ne $ExpectTracks) { throw "Artifact has $($id.tracks) recordings; -ExpectTracks says $ExpectTracks." }
  New-Item -ItemType Directory -Force $evidence | Out-Null
  Require-Wrangler $evidence
  $manifest = Join-Path $ArtifactDir 'listen-release-manifest.json'
  $deployRoot = Join-Path $ArtifactDir 'listen'
  Write-Host "Candidate: release $($id.releaseId), tree $($id.treeHash), $($id.files) files ($($id.audio) MP3)"
  if ($Preview) {
    Run-Step "Deploy the frozen candidate to PREVIEW branch $PreviewBranch (not production)" 'npx' ($wrangler + @('pages','deploy',$deployRoot,"--project-name=$pagesProject","--branch=$PreviewBranch",'--commit-dirty=true'))
    $dep = Latest-Deployment 'preview' (Join-Path $evidence 'preview-deployments.json')
    $branchUrl = "https://$PreviewBranch.$pagesProject.pages.dev"
    $pv = Join-Path $evidence 'preview-verification.json'
    Run-Step "Verify every file and MP3 on $branchUrl" 'node' @('scripts/verify-listen-deployment.cjs','--base',$branchUrl,'--expect-tracks',"$ExpectTracks",'--manifest',$manifest,'--dir',$deployRoot,'--waive-pages-dev-range-200','--wait-for-release','300','--out',$pv)
    Run-Step "Browser suite (controls, persistence, mobile layout, stale-queue migration) on $branchUrl" 'node' @('scripts/e2e-listen.mjs','--base',$branchUrl,'--expect-tracks',"$ExpectTracks",'--chrome',$Chrome,'--range-limited','--out',(Join-Path $evidence 'preview-e2e.json'),'--shots',(Join-Path $evidence 'preview-shots'))
    Run-Step "Playback regression tests that need no fault server or seeking on $branchUrl" 'node' @('scripts/e2e-listen-playback.mjs',"$branchUrl/",$Chrome,'--only=T8,T9,T10,T12',"--out=$(Join-Path $evidence 'preview-playback.json')")
    # Range-dependent gates and fault-injection tests on a COPY of the same frozen artifact, served locally with
    # real 206 range support (scripts/listen-test-server.mjs). The copy is re-hashed afterwards.
    $copy = Join-Path $evidence 'served-copy'
    if (Test-Path $copy) { Remove-Item -Recurse -Force $copy }
    & robocopy $ArtifactDir $copy /E /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw 'Could not copy the artifact for local range tests.' }
    Run-Step 'Served copy is identical to the frozen artifact' 'node' @('scripts/listen-artifact.cjs','hash',$copy)
    $server = Start-Process -FilePath node -ArgumentList @('scripts/listen-test-server.mjs',"`"$(Join-Path $copy 'listen')`"","$LocalPort",'none') -PassThru -WindowStyle Hidden
    try {
      Start-Sleep -Seconds 2
      $local = "http://127.0.0.1:$LocalPort/"
      Run-Step "Full browser suite with 206 ranges on the served copy ($local)" 'node' @('scripts/e2e-listen.mjs','--base',$local,'--expect-tracks',"$ExpectTracks",'--chrome',$Chrome,'--out',(Join-Path $evidence 'local-range-e2e.json'))
      Run-Step 'Playback regression suite with SIMULATED faults on the served copy' 'node' @('scripts/e2e-listen-playback.mjs',$local,$Chrome,'--fault',"--sw-dir=$(Join-Path $copy 'listen')",'--retries=1',"--out=$(Join-Path $evidence 'playback-fault.json')")
    } finally { if ($server -and !$server.HasExited) { Stop-Process -Id $server.Id } }
    Run-Step 'Served copy unchanged after the tests' 'node' @('scripts/listen-artifact.cjs','hash',$copy)
    $s = (Get-Content -Raw $pv | ConvertFrom-Json).summary
    $gate = [ordered]@{ releaseId=$id.releaseId; treeHash=$id.treeHash; files=$id.files; previewBranch=$PreviewBranch; previewUrl=$branchUrl; deploymentId=$dep.Id; deploymentUrl=$dep.Deployment;
      verifiedAt=(Get-Date).ToString('o'); filesOk=$s.filesOk; audioOk=$s.audioOk; problems=$s.problems.Count; rangeVerified=[bool]$s.rangeVerified; missingAudio=$s.missingAudio;
      previewE2e=(Get-Content -Raw (Join-Path $evidence 'preview-e2e.json') | ConvertFrom-Json | Select-Object passed,failed,limitations,total,hostRange);
      localRangeE2e=(Get-Content -Raw (Join-Path $evidence 'local-range-e2e.json') | ConvertFrom-Json | Select-Object passed,total);
      playbackFault=(Get-Content -Raw (Join-Path $evidence 'playback-fault.json') | ConvertFrom-Json | Select-Object pass,fail,skipped,flaky);
      e2e='pass'; playback='pass' }
    $gate | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 (Join-Path $evidence 'preview-gate.json')
    Write-Host ''
    Write-Host "PREVIEW CHECKS PASSED: $branchUrl (deployment $($dep.Id), release $($id.releaseId))" -ForegroundColor Green
    if (-not $s.rangeVerified) { Write-Host 'LIMITATION: pages.dev answered Range requests with 200 + full body, so 206 byte ranges and the seek-dependent browser gates were NOT proven on the preview host. They passed on the served copy of the same artifact; the -Publish production check requires 206 on every probe.' -ForegroundColor Yellow }
    return
  }
  # -Publish
  if (!$RollbackDir) { throw 'Publish refused: pass -RollbackDir <frozen copy of the release now in production>. Production is unchanged.' }
  $rbId = Require-Artifact $RollbackDir 'rollback artifact'
  $gatePath = Join-Path $evidence 'preview-gate.json'
  if (!(Test-Path $gatePath)) { throw 'Publish refused: no preview gate for this artifact. Run -Preview first. Production is unchanged.' }
  $g = Get-Content -Raw $gatePath | ConvertFrom-Json
  if ($g.treeHash -ne $id.treeHash -or $g.releaseId -ne $id.releaseId -or $g.problems -ne 0 -or $g.audioOk -ne $ExpectTracks -or $g.e2e -ne 'pass' -or $g.playback -ne 'pass') {
    throw "Publish refused: preview gate is for tree $($g.treeHash) / release $($g.releaseId) with $($g.problems) problems. Production is unchanged."
  }
  $prev = Latest-Deployment 'production' (Join-Path $evidence 'rollback-target.json')
  Write-Host "Current production deployment: $($prev.Id) ($($prev.Source)); rollback artifact: $RollbackDir (release $($rbId.releaseId))" -ForegroundColor Yellow
  Deploy-Production $ArtifactDir "Publish frozen candidate $($id.releaseId) to heavymoose-listen production"
  Start-Sleep -Seconds 15
  if (!(Verify-Production $ArtifactDir (Join-Path $evidence 'production-verification.json'))) {
    Write-Warning 'PRODUCTION VERIFICATION FAILED - rolling back by redeploying the frozen previous release.'
    Deploy-Production $RollbackDir "ROLLBACK to release $($rbId.releaseId)"
    Start-Sleep -Seconds 15
    if (Verify-Production $RollbackDir (Join-Path $evidence 'rollback-verification.json')) { Write-Warning "Rolled back: production serves release $($rbId.releaseId) again." } else { Write-Warning 'Rollback verification failed; check https://listen.heavymoose.com now.' }
    throw 'Production verification failed.'
  }
  $now = Latest-Deployment 'production' (Join-Path $evidence 'production-deployment.json')
  Write-Host "PRODUCTION VERIFIED: https://listen.heavymoose.com serves release $($id.releaseId) (deployment $($now.Id))." -ForegroundColor Green
  Write-Host "Rollback if ever needed: -Rollback -RollbackDir $RollbackDir"
} finally { Pop-Location }

