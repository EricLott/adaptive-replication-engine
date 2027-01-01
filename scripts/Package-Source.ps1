#Requires -Version 7.4
[CmdletBinding()]
param([string] $OutputPath = 'artifacts/Adaptive-Replication-Engine-Source-0.1.1.zip')
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$output = [IO.Path]::GetFullPath($OutputPath, $project)
if ((Test-Path -LiteralPath $output) -or [IO.Path]::GetExtension($output) -ne '.zip') {
    throw 'Choose a new source archive name ending in .zip.'
}

# Allow only the source tree and distributable documentation. Never package a
# library, test profile, project attachment, dependency cache, or binary build.
$inputs = [Collections.Generic.SortedDictionary[string,string]]::new([StringComparer]::Ordinal)
function Register-SourceFile([IO.FileInfo] $File) {
    $relative = [IO.Path]::GetRelativePath($project, $File.FullName).Replace('\','/')
    if ($File.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
        $relative -match '(^|/)(\.\.?|bin|obj|\.build|dist|node_modules|\.runtime|\.env[^/]*)(/|$)' -or
        $relative -match '(?i)(model-provider|preferences|voice-events)\.json$|\.(key|pem|pfx|pdb|exe|dll|token|log|wasm)$') {
        throw "Unexpected source input $relative."
    }
    $inputs.Add($relative, $File.FullName)
}
function Register-SourceFolder([IO.DirectoryInfo] $Folder, [string] $Pattern) {
    if ($Folder.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw 'Source folders must not be links.'
    }
    foreach ($subfolder in $Folder.EnumerateDirectories()) {
        if ($subfolder.Name -in 'bin','obj','node_modules','dist','__pycache__') { continue }
        Register-SourceFolder $subfolder $Pattern
    }
    foreach ($f in $Folder.EnumerateFiles()) {
        if ($f.Name -match $Pattern) { Register-SourceFile $f }
    }
}
foreach ($p in '.gitignore','.gitattributes','.editorconfig','AGENTS.md','README.md','NuGet.Config','THIRD-PARTY-NOTICES.md',
    'ui/build.mjs','ui/notices.mjs','ui/build-web.mjs','ui/package.json','ui/package-lock.json','ui/tsconfig.json',
    'web/study.json','web/recording.json','web/check-scope.d.mts','web/replication/static.d.mts',
    'web/replication/receipt.json','web/replication/summary.json','web/replication/score.py',
    'docs/cli.md','docs/installation.md','docs/providers.md','docs/sandbox.md') {
    Register-SourceFile (Get-Item -LiteralPath (Join-Path $project $p) -Force)
}
$patterns = [ordered]@{
    'src' = '\.(cs|csproj|lock\.json)$|^RuntimeNote\.txt$'
    'tests' = '\.(cs|csproj|lock\.json|ps1|md)$'
    'ui/src' = '\.(tsx?|css)$'
    'ui/web' = '\.(tsx?|css|html)$|^tsconfig\.json$'
    'web' = '\.(mjs|md|ps1)$|^Dockerfile$'
    'ui/public' = '\.(js|html|png)$'
    'examples' = '^(LICENSE|.+\.(py|txt|csv|md|json|ipynb))$'
    'branding' = '\.(svg|ico)$'
    'LICENSES' = '\.txt$'
    'installer' = '\.nsi$'
    'scripts' = '\.(ps1|mjs)$'
}
foreach ($p in $patterns.Keys) {
    Register-SourceFolder (Get-Item -LiteralPath (Join-Path $project $p)) $patterns[$p]
}
foreach ($p in 'discovery/GUIDE.md','discovery/audit.py','discovery/check.py','discovery/corpus.py',
    'discovery/discover.py','discovery/effectchecks.py','discovery/expand.py','discovery/frame.py',
    'discovery/gemini_reader.py','discovery/parallel_screen.py','discovery/related.py','discovery/report.html',
    'discovery/report.py','discovery/repos.py','discovery/screen.py','discovery/statchecks.py',
    'discovery/supplements.py','discovery/test_effectchecks.py','discovery/test_gemini_reader.py',
    'discovery/test_pipeline.py','discovery/test_statchecks.py') {
    Register-SourceFile (Get-Item -LiteralPath (Join-Path $project $p) -Force)
}
foreach ($p in 'src/Are/Program.cs','src/Are/packages.linux-x64.lock.json','src/Desktop/Program.cs',
    'src/Are/Sandbox/PythonWasi.cs','src/Are/Sandbox/RuntimeNote.txt','src/Are/Models/Gemini.cs','examples/django/files/evaluation/data/rq3_manual_validation.csv',
    'examples/debt/verify_workbook.py','examples/debt/files/check_range.py','examples/debt/files/countries.csv',
    'web/server.mjs','web/paper.mjs','web/gemini.mjs','web/engine.mjs','web/Dockerfile','ui/web/start.tsx',
    'web/blind.mjs','web/capture-review.mjs','web/source.mjs','web/check-scope.mjs','web/verify-study.mjs',
    'web/replication/common.mjs','web/replication/static.mjs','web/replication/record.mjs','web/replication/refit.mjs',
    'ui/web/Audit.tsx','ui/web/audit-client.ts','ui/web/audit.css','ui/web/shared.tsx',
    'ui/src/Guide.tsx','ui/src/Assistant.tsx','ui/public/capture.js','discovery/GUIDE.md','tests/Install.ps1') {
    if (!$inputs.ContainsKey($p)) { throw "A required file is missing from the source archive. Check $p." }
}

[void][IO.Directory]::CreateDirectory((Split-Path $output -Parent))
$prefix = 'adaptive-replication-engine/'
$archive = [IO.Compression.ZipFile]::Open($output, [IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($pair in $inputs.GetEnumerator()) {
        $entry = $archive.CreateEntry($prefix + $pair.Key, [IO.Compression.CompressionLevel]::Optimal)
        $entry.LastWriteTime = [DateTimeOffset]'2027-01-01T00:00:00Z'
        $src = [IO.File]::OpenRead($pair.Value)
        $dest = $entry.Open()
        try { $src.CopyTo($dest) } finally { $dest.Dispose(); $src.Dispose() }
    }
} finally { $archive.Dispose() }

$check = [IO.Compression.ZipFile]::OpenRead($output)
try {
    if ($check.Entries.Count -ne $inputs.Count) { throw 'Archive count mismatch.' }
    foreach ($entry in $check.Entries) {
        $relative = $entry.FullName.Substring($prefix.Length)
        $stream = $entry.Open()
        try { $hash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
        finally { $stream.Dispose() }
        if ((Get-FileHash -LiteralPath $inputs[$relative]).Hash -ne $hash) { throw "Source mismatch in $relative." }
    }
} finally { $check.Dispose() }
Write-Output "Verified $($inputs.Count) source files."
Get-FileHash -LiteralPath $output
