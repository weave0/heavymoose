#requires -version 5.1
# Exercises the real release entry point with local command tripwires. No network, builds or uploads.
[CmdletBinding()]
param([string]$ReleaseScript = (Join-Path $PSScriptRoot 'publish-approved-listening-room.ps1'))
$ErrorActionPreference = 'Stop'
$ReleaseScript = (Resolve-Path -LiteralPath $ReleaseScript).Path
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('hm-preview-guard-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $fixture | Out-Null
$hmReleaseGuardCalls = New-Object 'System.Collections.Generic.List[string]'
function node { $hmReleaseGuardCalls.Add('node'); throw 'RELEASE_TEST_EXTERNAL_COMMAND: node' }
function npx { $hmReleaseGuardCalls.Add('npx'); throw 'RELEASE_TEST_EXTERNAL_COMMAND: npx' }
$failed = 0
$total = 0
try {
  foreach ($branch in @('main', 'MAIN', ' main ', '', '   ')) {
    $total++
    $hmReleaseGuardCalls.Clear()
    $caught = $null
    try {
      & $ReleaseScript -Preview -PreviewBranch $branch -Source $fixture -ExpectTracks 1 -ArtifactDir (Join-Path $fixture 'candidate')
    } catch { $caught = $_.Exception.Message }
    if ($caught -notlike 'Preview refused:*' -or $hmReleaseGuardCalls.Count -ne 0) {
      $failed++
      Write-Host "FAIL: preview branch '$branch' must be refused before any external command; received '$caught'; calls: $($hmReleaseGuardCalls -join ',')"
    } else { Write-Host "PASS: preview branch '$branch' refused before any external command" }
  }
  # Every combination of operation switches must fail before the old priority order can pick one.
  $modeNames = @('Prepare', 'Preview', 'Publish', 'Rollback')
  for ($mask = 1; $mask -lt 16; $mask++) {
    $selected = @()
    for ($i = 0; $i -lt $modeNames.Count; $i++) {
      if ($mask -band (1 -shl $i)) { $selected += $modeNames[$i] }
    }
    if ($selected.Count -lt 2) { continue }
    $total++
    $hmReleaseGuardCalls.Clear()
    $caught = $null
    $invoke = @{ Source=$fixture; ExpectTracks=1; ArtifactDir=(Join-Path $fixture 'candidate'); RollbackDir=$fixture }
    foreach ($mode in $selected) { $invoke[$mode] = $true }
    try { & $ReleaseScript @invoke } catch { $caught = $_.Exception.Message }
    if ($caught -notlike 'Release mode refused:*' -or $hmReleaseGuardCalls.Count -ne 0) {
      $failed++
      Write-Host "FAIL: modes '$($selected -join ',')' must be refused before any external command; received '$caught'; calls: $($hmReleaseGuardCalls -join ',')"
    } else { Write-Host "PASS: modes '$($selected -join ',')' refused before any external command" }
  }
  # An ordinary preview branch must continue past the guard to the deliberately blocked audit.
  $total++
  $hmReleaseGuardCalls.Clear()
  $caught = $null
  try {
    & $ReleaseScript -Preview -PreviewBranch 'release-preview' -Source $fixture -ExpectTracks 1 -ArtifactDir (Join-Path $fixture 'candidate')
  } catch { $caught = $_.Exception.Message }
  if ($caught -notlike 'RELEASE_TEST_EXTERNAL_COMMAND: node*' -or $hmReleaseGuardCalls.Count -ne 1 -or $hmReleaseGuardCalls[0] -ne 'node') {
    $failed++
    Write-Host "FAIL: ordinary preview must reach the local audit tripwire; received '$caught'"
  } else { Write-Host 'PASS: ordinary preview reaches the local audit tripwire without an upload' }
  # No operation switch still means the existing read-only audit, not a rejected invocation.
  $total++
  $hmReleaseGuardCalls.Clear()
  $caught = $null
  try { & $ReleaseScript -Source $fixture } catch { $caught = $_.Exception.Message }
  if ($caught -notlike 'RELEASE_TEST_EXTERNAL_COMMAND: node*' -or $hmReleaseGuardCalls.Count -ne 1 -or $hmReleaseGuardCalls[0] -ne 'node') {
    $failed++
    Write-Host "FAIL: default audit must reach the local audit tripwire; received '$caught'"
  } else { Write-Host 'PASS: default read-only audit reaches the local audit tripwire without an upload' }
} finally { Remove-Item -LiteralPath $fixture -Recurse -Force }
if ($failed -gt 0) { throw "$failed of $total release-mode/preview guard regression test(s) failed." }
Write-Host "All $total release-mode/preview guard regression tests passed. No external processes or uploads ran."
