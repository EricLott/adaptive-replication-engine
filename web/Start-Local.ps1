#Requires -Version 7.4
[CmdletBinding()]
param(
    [string] $Cli = $env:ARE_CLI,
    [switch] $Antigravity,
    [ValidateRange(1024,65535)][int] $Port = 4327
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
if ([int](& $node -p 'process.versions.node.split(".")[0]') -lt 22) { throw 'Install Node.js 22 or later.' }
if (!$Cli) {
    foreach ($candidate in @(
        (Join-Path $project '.build/windows-review-011/are.exe'),
        (Join-Path $project '.build/publish/are.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs/Adaptive Replication Engine/are.exe')
    )) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) { $Cli = $candidate; break }
    }
}
if (!$Cli) { throw 'Use -Cli with the path to the installed Adaptive 0.1.1 are.exe.' }
$cliPath = (Resolve-Path -LiteralPath $Cli).Path
if (!(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'dist/index.html'))) {
    & $node (Join-Path $project 'ui/build-web.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Restore the ui dependencies and rebuild the browser files.' }
}
$oldCli=$env:ARE_CLI
$oldMode=$env:ARE_HOSTED
$oldPort=$env:PORT
$oldReader=$env:ARE_ANTIGRAVITY
try {
    if ($Antigravity) {
        $null = Get-Command agy.exe -CommandType Application -ErrorAction Stop
        $env:ARE_ANTIGRAVITY='1'
    }
    $env:ARE_CLI=$cliPath
    $env:ARE_HOSTED='0'
    $env:PORT=$Port.ToString()
    & $node (Join-Path $PSScriptRoot 'server.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'The server stopped. Check the CLI path and selected port.' }
} finally {
    $env:ARE_CLI=$oldCli
    $env:ARE_HOSTED=$oldMode
    $env:PORT=$oldPort
    $env:ARE_ANTIGRAVITY=$oldReader
}
