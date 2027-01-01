#Requires -Version 7.4
[CmdletBinding()]
param(
    [string] $PublishDir = '.build/publish-linux',
    [string] $ArchivePath = 'artifacts/adaptive-replication-engine-0.1.1-linux-x64.tar.gz'
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$staging = [IO.Path]::GetFullPath($PublishDir, $project)
$archive = [IO.Path]::GetFullPath($ArchivePath, $project)
if (Test-Path -LiteralPath $staging) { throw 'Choose a new Linux staging directory.' }
if ((Test-Path -LiteralPath $archive) -or !$archive.EndsWith('.tar.gz') -or
    $archive.StartsWith($staging + [IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an unused .tar.gz path outside staging.'
}
Push-Location -LiteralPath $project
try {
    & (Join-Path $PSScriptRoot 'Get-Python.ps1') | Out-Host
    & (Join-Path $PSScriptRoot 'Get-Study.ps1') | Out-Host
    $lock = Join-Path $project 'src/Are/packages.linux-x64.lock.json'
    & dotnet publish src/Are/Are.csproj -c Release -r linux-x64 --self-contained true --nologo -v:minimal "-p:NuGetLockFilePath=$lock" -p:RestoreLockedMode=true --output $staging
    if ($LASTEXITCODE -ne 0) { throw 'Linux publish failed.' }
    foreach ($item in 'are','libwasmtime.so','python/python.wasm','python/LICENSE','examples/django/files/check_table.py',
        'examples/debt/verify_workbook.py','examples/debt/files/check_range.py','examples/debt/files/countries.csv','examples/debt/files/range.csv') {
        if (!(Test-Path -LiteralPath (Join-Path $staging $item) -PathType Leaf)) { throw "Missing $item in the Linux release." }
    }
    foreach ($item in 'README.md','THIRD-PARTY-NOTICES.md','LICENSES') { Copy-Item -LiteralPath $item -Destination $staging -Recurse }
    $docs = [IO.Directory]::CreateDirectory((Join-Path $staging 'docs'))
    foreach ($item in 'cli.md','installation.md','providers.md','sandbox.md') {
        Copy-Item -LiteralPath (Join-Path 'docs' $item) -Destination $docs.FullName
    }
    [void][IO.Directory]::CreateDirectory((Split-Path $archive -Parent))
    $stream = [IO.File]::Open($archive,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
    try {
        $gzip = [IO.Compression.GZipStream]::new($stream,[IO.Compression.CompressionLevel]::Optimal,$true)
        try {
            $tar = [System.Formats.Tar.TarWriter]::new($gzip,[System.Formats.Tar.TarEntryFormat]::Pax,$true)
            try {
                foreach ($f in Get-ChildItem -LiteralPath $staging -Recurse -File -Force | Sort-Object FullName) {
                    $rel = [IO.Path]::GetRelativePath($staging,$f.FullName).Replace('\','/')
                    if ($f.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or $rel -match '(^|/)\.\.?(/|$)|\.key$|\.env$') {
                        throw "Unexpected staging input $rel"
                    }
                    $record = [System.Formats.Tar.PaxTarEntry]::new([System.Formats.Tar.TarEntryType]::RegularFile,"adaptive-replication-engine/$rel")
                    $record.Mode = if ($rel -eq 'are') { [IO.UnixFileMode]493 } else { [IO.UnixFileMode]420 }
                    $record.ModificationTime = $f.LastWriteTimeUtc
                    $file = [IO.File]::OpenRead($f.FullName)
                    try { $record.DataStream = $file; $tar.WriteEntry($record) } finally { $file.Dispose() }
                }
            } finally { $tar.Dispose() }
        } finally { $gzip.Dispose() }
    } finally { $stream.Dispose() }
    Get-FileHash -LiteralPath $archive -Algorithm SHA256
} finally { Pop-Location }
