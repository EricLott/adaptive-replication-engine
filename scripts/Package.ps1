#Requires -Version 7.4
<#
Build the Windows x64 package from a clean staging directory. -PayloadOnly
wraps existing staged files without running npm, dotnet, or a network step.
#>
[CmdletBinding()]
param(
    [string]$MakeNsis,
    [string]$PublishDir = '.build\publish',
    [string]$InstallerPath = 'artifacts\Adaptive-Replication-Engine-Setup-0.1.1-x64.exe',
    [switch]$PayloadOnly,
    [switch]$NoRestore
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'The installer build requires Windows.' }
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$publish = [IO.Path]::GetFullPath($PublishDir, $project)
$output = [IO.Path]::GetFullPath($InstallerPath, $project)
$version = '0.1.1'

function Find-NsisCompiler {
    if ($MakeNsis) { return (Resolve-Path -LiteralPath $MakeNsis).Path }
    $cmd = Get-Command makensis.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return $cmd.Source }
    foreach ($root in @([Environment]::GetFolderPath('ProgramFilesX86'), [Environment]::GetFolderPath('ProgramFiles'))) {
        $exe = Join-Path $root 'NSIS\makensis.exe'
        if (Test-Path -LiteralPath $exe -PathType Leaf) { return $exe }
    }
    foreach ($appdata in @($env:LOCALAPPDATA, (Join-Path $HOME 'AppData\Local'))) {
        $cache = Join-Path $appdata 'electron-builder\Cache\nsis-*\*\makensis.exe'
        $cached = Get-ChildItem -Path $cache -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTimeUtc -Descending | Select-Object -First 1
        if ($cached) { return $cached.FullName }
    }
    throw 'Install NSIS 3 or pass -MakeNsis with the path to makensis.exe.'
}

function Invoke-BuildTool([string]$Tool, [string[]]$Parameters) {
    & $Tool @Parameters | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "$Tool failed with exit code $LASTEXITCODE." }
}

$compiler = Find-NsisCompiler
if ($output.StartsWith($publish.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an installer path outside the application payload.'
}
if ([IO.Path]::GetExtension($output) -ne '.exe') {
    throw 'The installer output must be an executable.'
}
if (-not $PayloadOnly) {
    # Never sweep an unknown previous publish or mix stale files into an installer.
    if ((Test-Path -LiteralPath $publish) -and (Get-ChildItem -LiteralPath $publish -Force | Select-Object -First 1)) {
        throw 'Publish directory is occupied. Use -PublishDir .build\other-release for a fresh build, or -PayloadOnly to repackage staged files.'
    }
    & (Join-Path $PSScriptRoot 'Get-Python.ps1') | Out-Host
    & (Join-Path $PSScriptRoot 'Get-Study.ps1') | Out-Host
    Push-Location -LiteralPath (Join-Path $project 'ui')
    try {
        if (-not (Test-Path -LiteralPath 'node_modules')) {
            if ($NoRestore) { throw 'Restore the UI dependencies before using -NoRestore.' }
            $restore = if (Test-Path -LiteralPath 'package-lock.json') { 'ci' } else { 'install' }
            Invoke-BuildTool 'npm.cmd' @($restore, '--prefer-offline', '--no-fund', '--no-audit')
        }
        # Use the installed local compiler even if npm's Windows shell loses the PATH.
        Invoke-BuildTool 'node.exe' @('node_modules/typescript/bin/tsc', '--noEmit')
        Invoke-BuildTool 'node.exe' @('build.mjs')
        Invoke-BuildTool 'node.exe' @('notices.mjs')
    } finally {
        Pop-Location
    }
    foreach ($projectFile in @('src\Are\Are.csproj', 'src\Desktop\Desktop.csproj')) {
        $parameters = @('publish', (Join-Path $project $projectFile), '--configuration', 'Release',
            '--runtime', 'win-x64', '--self-contained', 'true', '--output', $publish, '--nologo',
            '-p:PublishSingleFile=false', '-p:DebugType=embedded', "-p:Version=$version")
        if ($NoRestore) { $parameters += '--no-restore' }
        Invoke-BuildTool 'dotnet' $parameters
    }
    foreach ($item in @('README.md', 'THIRD-PARTY-NOTICES.md', 'LICENSES')) {
        Copy-Item -LiteralPath (Join-Path $project $item) -Destination $publish -Recurse
    }
    $publicDocs = Join-Path $publish 'docs'
    [void][IO.Directory]::CreateDirectory($publicDocs)
    foreach ($item in @('cli.md', 'installation.md', 'providers.md', 'sandbox.md')) {
        Copy-Item -LiteralPath (Join-Path $project "docs\$item") -Destination $publicDocs
    }
}

$required = @('Adaptive.exe','are.exe')
if (-not $PayloadOnly) {
    $required += @('python\python.wasm', 'python\LICENSE', 'python\lib\python3.15\csv.py',
                   'ui\index.html', 'ui\app.js', 'examples\django\files\evaluation\data\rq3_manual_validation.csv',
                   'examples\debt\verify_workbook.py','examples\debt\files\check_range.py',
                   'examples\debt\files\countries.csv','examples\debt\files\range.csv')
}
foreach ($item in $required) {
    if (-not (Test-Path -LiteralPath (Join-Path $publish $item) -PathType Leaf)) {
        throw "Missing application file in the staged release: $item"
    }
}

# Build an explicit allowlist for cleanup. Also fingerprint shipped files so a
# modified example or a replacement at a known path survives removal.
$work = Join-Path $project '.build\installer'
if ($PayloadOnly) { $work = Join-Path (Split-Path $publish -Parent) 'installer-meta' }
[void][IO.Directory]::CreateDirectory($work)
[void][IO.Directory]::CreateDirectory((Split-Path $output -Parent))
$include = Join-Path $work 'payload.nsh'
$checks = Join-Path $work 'checks.ini'
$msi = New-Object -ComObject WindowsInstaller.Installer
$install = [Collections.Generic.List[string]]::new()
$verify = [Collections.Generic.List[string]]::new()
$cleanup = [Collections.Generic.List[string]]::new()
$hashes = [Collections.Generic.List[string]]::new()
$dirs = [Collections.Generic.List[string]]::new()
$hashes.Add('[Files]')
$lastFolder = $null
$size = 0L
$longest = 0
if ((Get-Item -LiteralPath $publish -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw 'Use a regular publish directory without linked content.'
}
foreach ($item in Get-ChildItem -LiteralPath $publish -Recurse -Force | Sort-Object FullName) {
    $part = [IO.Path]::GetRelativePath($publish, $item.FullName)
    if ($item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
        $part -match '[\r\n$=;"]|(^|\\)(\.are-install\.ini|\.are-files\.ini|uninstall\.exe|\.env(\..+)?|\.git)($|\\)|\.(pfx|key|pem)$') {
        throw "Unexpected package path: $part"
    }
    $longest = [Math]::Max($longest, $part.Length)
    if ($item.PSIsContainer) {
        $dirs.Add($part)
        $verify.Add('  !insertmacro RejectLink "$Previous\' + $part + '"')
        continue
    }
    $folder = [IO.Path]::GetDirectoryName($part)
    if ($folder -cne $lastFolder) {
        if ($folder) { $install.Add('  SetOutPath "$Stage\' + $folder + '"') }
        else { $install.Add('  SetOutPath "$Stage"') }
        $lastFolder = $folder
    }
    $install.Add('  File "' + $item.FullName.Replace('$','$$') + '"')
    $record = $msi.FileHash($item.FullName,0)
    $hash = @($record.IntegerData(1),$record.IntegerData(2),$record.IntegerData(3),$record.IntegerData(4)) -join ','
    $hashes.Add($part + '=' + $hash)
    $cleanup.Add('  StrCpy $Relative "' + $part + '"')
    $cleanup.Add('  Call ${Prefix}DropManagedFile')
    $size += $item.Length
}
foreach ($dir in ($dirs | Sort-Object Length -Descending)) { $cleanup.Add('  RMDir "$Previous\' + $dir + '"') }
$lines = @(
    ('!define PAYLOAD_KB ' + [Math]::Ceiling($size / 1024))
    ('!define LONGEST_PATH ' + $longest)
    '!macro ExtractPayload'
    $install
    '!macroend'
    '!macro CheckDirectories'
    $verify
    '!macroend'
    '!macro RemovePayload Prefix'
    $cleanup
    '!macroend'
)
[IO.File]::WriteAllLines($include, [string[]]$lines, [Text.UTF8Encoding]::new($true))
[IO.File]::WriteAllLines($checks, [string[]]$hashes, [Text.Encoding]::Unicode)

$compilerArgs = @('/V3', '/INPUTCHARSET', 'UTF8', "/DVERSION=$version", "/DOUTPUT=$output",
                  "/DPAYLOAD_INCLUDE=$include", "/DCHECKS=$checks")
$icon = Join-Path $project 'branding\adaptive.ico'
if (Test-Path -LiteralPath $icon -PathType Leaf) { $compilerArgs += "/DAPPICON=$icon" }
$compilerArgs += Join-Path $project 'installer\Adaptive.nsi'
Invoke-BuildTool $compiler $compilerArgs
Write-Output "Installer $output"
Write-Output "Bytes $((Get-Item -LiteralPath $output).Length)"
Write-Output "SHA-256 $((Get-FileHash -LiteralPath $output -Algorithm SHA256).Hash)"
