#Requires -Version 7.4
# Build time only. No download or Python installation occurs on the user's machine.
[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$archiveUri = 'https://github.com/brettcannon/cpython-wasi-build/releases/download/v3.15.3/python-3.15.3-wasi_sdk-33.zip'
$archiveSha256 = '5c16423350e8ea3fc91d197ba17a3bff79e3ff17e4378c8e47f8f69be277ae09'
$treeSha256 = 'C4C20E9C22E44561E34D30A5D7699B066F2DC50A08DCEC5B23365B1BEF83B8CF'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$runtimeRoot = Join-Path $project '.runtime'
$target = Join-Path $runtimeRoot 'python'

# Verify the complete extracted tree, including the standard library and license, even on reuse.
function Get-CpythonTreeHash([string]$Directory) {
    $names = [Collections.Generic.List[string]]::new()
    foreach ($item in Get-ChildItem -LiteralPath $Directory -Force -Recurse) {
        if ($item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
            throw "Unexpected linked runtime entry at $($item.FullName)."
        }
        if (!$item.PSIsContainer) {
            $names.Add([IO.Path]::GetRelativePath($Directory, $item.FullName).Replace('\', '/'))
        }
    }
    $names.Sort([StringComparer]::Ordinal)
    $manifest = [Text.StringBuilder]::new()
    foreach ($name in $names) {
        $hash = [Security.Cryptography.SHA256]::HashData([IO.File]::ReadAllBytes((Join-Path $Directory $name)))
        [void]$manifest.Append([Convert]::ToHexString($hash)).Append('  ').Append($name).Append([char]10)
    }
    return [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($manifest.ToString())))
}

function Assert-PythonPackage([string]$Directory) {
    if ((Get-CpythonTreeHash $Directory) -ne $treeSha256) {
        throw "Unexpected CPython package contents in $Directory. Use a clean build directory."
    }
}

$runtime = [IO.Directory]::CreateDirectory($runtimeRoot)
if ($runtime.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw "Expected a local build directory at $runtimeRoot."
}

if (Test-Path -LiteralPath $target) {
    if ((Get-Item -LiteralPath $target -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing a linked runtime directory at $target."
    }
    Assert-PythonPackage $target
    Write-Output "Using existing CPython 3.15.3 WASI module at $target"
    return
}

$http = [Net.Http.HttpClient]::new()
try {
    $http.Timeout = [TimeSpan]::FromMinutes(3)
    $http.MaxResponseContentBufferSize = 20MB
    $bytes = $http.GetByteArrayAsync($archiveUri).GetAwaiter().GetResult()
} finally {
    $http.Dispose()
}

$actual = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($bytes))
if ($actual -ne $archiveSha256) {
    throw "CPython download failed SHA-256 verification. Received $actual. No files were extracted."
}

$staging = Join-Path $runtimeRoot ('incoming-python-' + [guid]::NewGuid().ToString('N'))
$source = [IO.MemoryStream]::new($bytes, $false)
try {
    [IO.Compression.ZipFile]::ExtractToDirectory($source, $staging)
} finally {
    $source.Dispose()
}
Assert-PythonPackage $staging
$stagingPath = (Resolve-Path -LiteralPath $staging).Path
if ([IO.Path]::GetDirectoryName($stagingPath) -ne $runtime.FullName -or
    [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($target)) -ne $runtime.FullName -or
    (Get-Item -LiteralPath $stagingPath -Force).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
    throw 'The CPython paths must be inside the project runtime directory.'
}
# Atomic publication without replacing a concurrent build.
[IO.Directory]::Move($stagingPath, $target)
Write-Output "Verified and unpacked CPython 3.15.3 WASI at $target"
