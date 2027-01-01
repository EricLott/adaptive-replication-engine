#Requires -Version 7.4
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$archive = 'adaptive-replication-engine-0.1.1-linux-x64.tar.gz'
$releaseHash = 'ff73c6b59865f517b6e6b48952266f62350e255e3a2eefd9a60ebcfd0b837817'

# Only these exact files go to the build service. Never copy the working tree.
$sources = [ordered]@{
    'web/Dockerfile' = 'Dockerfile'
    "artifacts/$archive" = $archive
}
foreach ($item in 'server.mjs','engine.mjs','gemini.mjs','paper.mjs',
                  'blind.mjs','source.mjs','study.json','check-scope.mjs','verify-study.mjs',
                  'replication/common.mjs','replication/summary.json','replication/score.py',
                  'dist/index.html','dist/app.js','dist/app.css','dist/adaptive.svg') {
    $sources["web/$item"] = "web/$item"
}
$legal = 'web/dist/app.js.LEGAL.txt'
if (Test-Path -LiteralPath (Join-Path $root $legal)) { $sources[$legal] = $legal }

foreach ($relative in @('web','web/dist','web/replication','artifacts','.build') + $sources.Keys) {
    $path = Join-Path $root $relative
    if ($relative -eq '.build' -and !(Test-Path -LiteralPath $path)) { continue }
    $item = Get-Item -LiteralPath $path -Force
    if ($item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "Linked input rejected. Check $relative."
    }
    if ($sources.Contains($relative) -and ($item.PSIsContainer -or $item.Length -eq 0)) {
        throw "Expected a nonempty file at $relative."
    }
}
if ((Get-FileHash -LiteralPath (Join-Path $root "artifacts/$archive")).Hash -ne $releaseHash) {
    throw 'The Linux archive differs from the checked 0.1.1 release.'
}

$stage = Join-Path $root ('.build/cloud-' + [guid]::NewGuid().ToString('N').Substring(0,12))
if (Test-Path -LiteralPath $stage) { throw 'Choose a fresh build directory.' }
[void][IO.Directory]::CreateDirectory((Join-Path $stage 'web/dist'))
[void][IO.Directory]::CreateDirectory((Join-Path $stage 'web/replication'))
foreach ($pair in $sources.GetEnumerator()) {
    $source = Join-Path $root $pair.Key
    $target = Join-Path $stage $pair.Value
    [IO.File]::Copy($source, $target, $false)
    if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $source).Hash) {
        throw "The copy of $($pair.Key) differs from its source."
    }
}
if (@(Get-ChildItem -LiteralPath $stage -File -Recurse -Force).Count -ne $sources.Count) {
    throw 'Unexpected file in the build directory.'
}
# Return only the path so the caller can pass it directly to a local build.
Write-Output $stage
