#Requires -Version 7.4
<#
Run the release CLI against offline ZIP, module, wheel and isolation fixtures.
Pass -Cli with the path to are.exe, plus -Runtime for a development build.
All study files, marker files and logs live in a private test directory.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Cli,
    [string]$Runtime
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$Cli = (Resolve-Path -LiteralPath $Cli).Path
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$scratch = Join-Path $project '.build/inputs' ([guid]::NewGuid().ToString('N'))
$library = Join-Path $scratch 'test library'
$fixtures = Join-Path $scratch 'ZIP files'
$paper = Join-Path $fixtures 'paper.txt'
$log = Join-Path $scratch 'checks.txt'
$utf8 = [Text.UTF8Encoding]::new($false)
$checks = 0
$repairFailures = [Collections.Generic.List[string]]::new()
[void][IO.Directory]::CreateDirectory($fixtures)
[void][IO.Directory]::CreateDirectory((Join-Path $library 'work'))
[IO.File]::WriteAllText($paper, 'Table 1. The expected total is 42.', $utf8)
Write-Host "Input test evidence in $scratch"

function Assert-Input([bool]$Condition, [string]$Description) {
    $label = if ($Condition) { 'PASS' } else { 'FAIL' }
    [IO.File]::AppendAllText($log, "$label  $Description`n", $utf8)
    if (-not $Condition) { throw "Input test failed: $Description" }
    $script:checks++
}

# Construct real ZIP streams, including nested binary wheel payloads. The link
# fixture is just an archive entry with a POSIX mode, never a filesystem link.
function New-StudyArchive([Collections.IDictionary]$Files, [string]$Link) {
    $buffer = [IO.MemoryStream]::new()
    try {
        $archive = [IO.Compression.ZipArchive]::new($buffer, 'Create', $true)
        try {
            foreach ($name in $Files.Keys) {
                $part = $archive.CreateEntry($name)
                if ($name -eq $Link) { $part.ExternalAttributes = (0xA1FF -shl 16) }
                $payload = $Files[$name]
                if ($payload -is [string]) { $payload = $utf8.GetBytes($payload) }
                $stream = $part.Open()
                try { $stream.Write($payload, 0, $payload.Length) } finally { $stream.Dispose() }
            }
        } finally { $archive.Dispose() }
        return ,$buffer.ToArray()
    } finally { $buffer.Dispose() }
}

function New-LocalWheel {
    $meta = 'are_factors-1.0.dist-info'
    $files = [ordered]@{
        'are_factors/__init__.py' = "def times_two(x):`n    return 2 * x`n"
        "$meta/METADATA" = "Metadata-Version: 2.1`nName: are-factors`nVersion: 1.0`n`n"
        "$meta/WHEEL" = "Wheel-Version: 1.0`nGenerator: are-tests`nRoot-Is-Purelib: true`nTag: py3-none-any`n"
    }
    $records = foreach ($name in $files.Keys) {
        $bytes = $utf8.GetBytes($files[$name])
        $hash = [Convert]::ToBase64String([Security.Cryptography.SHA256]::HashData($bytes)).TrimEnd('=').Replace('+','-').Replace('/','_')
        "$name,sha256=$hash,$($bytes.Length)"
    }
    $files["$meta/RECORD"] = ($records -join "`n") + "`n$meta/RECORD,,`n"
    New-StudyArchive $files
}

function Invoke-InputRequest([hashtable]$Request, [switch]$Reject) {
    $cliProcess.StandardInput.WriteLine((ConvertTo-Json -InputObject $Request -Compress -Depth 8))
    $cliProcess.StandardInput.Flush()
    $line = $cliProcess.StandardOutput.ReadLineAsync().WaitAsync([TimeSpan]::FromSeconds(75)).GetAwaiter().GetResult()
    if (-not $line) { throw "CLI closed the response stream during $($Request.command)." }
    $reply = ConvertFrom-Json -AsHashtable -InputObject $line
    if ($Reject) {
        Assert-Input ($reply.ok -eq $false -and $reply.error.code -eq 'invalid_input') "Reject archive $($Request.title)"
        return
    }
    if ($reply.ok -ne $true) { throw "Request $($Request.command) failed: $($reply.error.message)" }
    return ,$reply.data
}

function Import-InputCase([string]$Title, [Collections.IDictionary]$Files, [string]$Link, [switch]$Reject) {
    $zip = Join-Path $fixtures "$Title.zip"
    [IO.File]::WriteAllBytes($zip, (New-StudyArchive $Files $Link))
    $request = @{
        command='import'; zip=$zip; entry='main.py'; paper=$paper; title=$Title
        metric='total'; locator='Table 1'; expected=42
    }
    Invoke-InputRequest $request -Reject:$Reject
}

function Test-LocalRepair($Study, [string]$Kind, [string]$Location) {
    $original = Invoke-InputRequest @{command='run'; study=$Study.id}
    Assert-Input ($original.status -eq 'blocked' -and $original.execution.stderr.Contains('ModuleNotFoundError')) "$Kind starts with a missing dependency"
    if (-not $original['suggestion']) {
        $failure = "$($Study.title) has no repair suggestion. $($original.summary)"
        [IO.File]::AppendAllText($log, "FAIL  $failure`n", $utf8)
        $repairFailures.Add($failure)
        Write-Warning $failure
        return
    }
    Assert-Input ($original.suggestion.kind -eq $Kind -and $original.suggestion.after -eq $Location) "$Kind repair selects $Location"
    $fixed = Invoke-InputRequest @{command='repair'; study=$Study.id; run=$original.id}
    Assert-Input ($fixed.status -eq 'matched' -and $fixed.values.total -eq 42 -and $fixed.parent -eq $original.id) "$Kind repair produces the independently expected value"
    $again = Invoke-InputRequest @{command='replay'; study=$Study.id; run=$fixed.id}
    Assert-Input ($again.status -eq 'matched' -and $again.inputHash -eq $fixed.inputHash) "$Kind repair replays against the same inputs"
    $fresh = Invoke-InputRequest @{command='run'; study=$Study.id}
    Assert-Input ($fresh.status -eq 'blocked' -and $fresh.suggestion.kind -eq $Kind) "$Kind stays local to the repaired run"
}

$info = [Diagnostics.ProcessStartInfo]::new($Cli)
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
$info.WorkingDirectory = $scratch
$info.RedirectStandardInput = $info.RedirectStandardOutput = $info.RedirectStandardError = $true
$info.StandardInputEncoding = $info.StandardOutputEncoding = $info.StandardErrorEncoding = $utf8
$info.ArgumentList.Add('serve')
foreach ($key in 'ARE_RUNTIME','GEMINI_API_KEY','GOOGLE_API_KEY') { [void]$info.Environment.Remove($key) }
if ($Runtime) { $info.Environment['ARE_RUNTIME'] = (Resolve-Path -LiteralPath $Runtime).Path }
$info.Environment['ARE_HOME'] = $library
$info.Environment['ARE_TEST_MARKER'] = 'test-only'
$cliProcess = [Diagnostics.Process]::Start($info)
$errors = $cliProcess.StandardError.ReadToEndAsync()
try {
    Import-InputCase 'Invalid folder' ([ordered]@{
        'project/main.py' = "print('total = 42')"
        'project/../unexpected.txt' = 'test-only'
    }) -Reject
    Import-InputCase 'Link' ([ordered]@{
        'project/main.py' = "print('total = 42')"
        'project/alias.txt' = 'notes.txt'
        'project/notes.txt' = 'test-only'
    }) -Link 'project/alias.txt' -Reject
    $studies = Invoke-InputRequest @{command='list'}
    Assert-Input ($studies.Count -eq 0 -and [IO.Directory]::GetFileSystemEntries((Join-Path $library 'studies')).Length -eq 0) 'Rejected imports leave no partial study'

    $normal = Import-InputCase 'Ordinary input' ([ordered]@{
        'project/main.py' = "with open('data/amount.txt') as f:`n    print('total =', int(f.read()))`n"
        'project/data/amount.txt' = '42'
        'project/.cache/stale.txt' = '0'
        'project/diagram.png' = 'not a study input'
    })
    Assert-Input (($normal.files.path -join ',') -eq 'data/amount.txt,main.py' -and $normal.excluded -eq 2) 'Import removes the archive wrapper and excludes hidden and unsupported files'
    $baseline = Invoke-InputRequest @{command='run';study=$normal.id}
    Assert-Input ($baseline.status -eq 'matched' -and $baseline.values.total -eq 42) 'A relative input in a valid ZIP is readable'
    Write-Host 'PASS  ZIP imports and refusal of parent paths and symbolic links'

    $module = Import-InputCase 'Nested module' ([ordered]@{
        'main.py' = "from are_arithmetic import calculate`nprint('total =', calculate(40))`n"
        'local/vendor/are_arithmetic.py' = "def calculate(x):`n    return x + 2`n"
    })
    Test-LocalRepair $module 'module' 'local/vendor'
    $package = Import-InputCase 'Nested package' ([ordered]@{
        'main.py' = "from are_costs import sum_costs`nprint('total =', sum_costs(12, 30))`n"
        'extras/src/are_costs/__init__.py' = "from .pricing import sum_costs`n"
        'extras/src/are_costs/pricing.py' = "def sum_costs(a, b):`n    return a + b`n"
    })
    Test-LocalRepair $package 'module' 'extras/src'
    $wheelPath = 'vendor/are_factors-1.0-py3-none-any.whl'
    $wheel = Import-InputCase 'Bundled wheel' ([ordered]@{
        'main.py' = "from are_factors import times_two`nprint('total =', times_two(21))`n"
        $wheelPath = New-LocalWheel
    })
    Test-LocalRepair $wheel 'wheel' $wheelPath
    if (-not $repairFailures.Count) {
        Write-Host 'PASS  Local modules, packages and a pure-Python wheel replay without installing dependencies'
    }

    # Only probe markers created by this suite. Reading the supplied file is
    # the positive control. Neither host marker is inside the study.
    $outer = Join-Path $library 'work/marker.txt'
    [IO.File]::WriteAllText($outer, 'host only', $utf8)
    $escaped = ConvertTo-Json -InputObject $outer -Compress
    $isolation = Import-InputCase 'Guest access' ([ordered]@{
        'amount.txt' = '42'
        'main.py' = @"
import os
with open('amount.txt') as local:
    total = int(local.read())
assert 'ARE_TEST_MARKER' not in os.environ
assert 'ARE_HOME' not in os.environ
assert 'ARE_RUNTIME' not in os.environ
for name in ('../marker.txt', $escaped):
    try:
        with open(name) as external:
            raise AssertionError('Host file accessible')
    except OSError:
        pass
try:
    with open('amount.txt', 'a') as changed:
        raise AssertionError('Study writable')
except OSError:
    pass
print('total =', total)
"@
    })
    $access = Invoke-InputRequest @{command='run';study=$isolation.id}
    Assert-Input ($access.status -eq 'matched' -and $access.values.total -eq 42) "Guest reads its data, with no write, outside file or environment access. $($access.execution.stderr)"
    Assert-Input ([IO.File]::ReadAllText($outer) -eq 'host only') 'Host marker remains unchanged'

    # A plausible number printed before a limit must never become evidence.
    $loop = Import-InputCase 'Time limit' @{'main.py'="print('total = 42')`nwhile True:`n    pass`n"}
    $timed = Invoke-InputRequest @{command='run';study=$loop.id;timeout=1}
    Assert-Input ($timed.status -eq 'blocked' -and $timed.execution.limited -and $timed.execution.exitCode -eq 124) 'An infinite loop is stopped by the execution limit'
    Assert-Input ($timed.readings.Count -eq 0 -and $timed.values.Count -eq 0) 'Timed-out output is not verified'
    $noisy = Import-InputCase 'Output limit' @{'main.py'="print('total = 42')`nprint('x' * (600 * 1024))`n"}
    $flood = Invoke-InputRequest @{command='run';study=$noisy.id}
    Assert-Input ($flood.status -eq 'blocked' -and $flood.execution.limited -and $flood.execution.error -match 'output limit') 'Oversized output stops a run'
    Assert-Input ($utf8.GetByteCount($flood.execution.stdout) -le 512KB -and $flood.readings.Count -eq 0 -and $flood.values.Count -eq 0) 'Captured output stays bounded and unverified'
    $recovery = Invoke-InputRequest @{command='run';study=$normal.id}
    Assert-Input ($recovery.status -eq 'matched' -and $recovery.values.total -eq 42) 'The next study runs normally after both limits'
    Write-Host 'PASS  File and environment boundaries, run limits and recovery'

    $cliProcess.StandardInput.Close()
    if (-not $cliProcess.WaitForExit(10000) -or $cliProcess.ExitCode -ne 0) { throw 'CLI did not exit cleanly.' }
    if ($repairFailures.Count) { throw "$($repairFailures.Count) repair failures. See $log" }
    Write-Host "PASS  $checks input checks"
} finally {
    if (-not $cliProcess.HasExited) { $cliProcess.Kill($true); $cliProcess.WaitForExit() }
    $cliProcess.Dispose()
    $diagnostics = $errors.GetAwaiter().GetResult()
    if ($diagnostics) { Write-Warning $diagnostics }
}
