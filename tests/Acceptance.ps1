#Requires -Version 7.4
<#
Offline black-box acceptance tests for the CLI and the desktop's NDJSON protocol.
Use -Cli with the absolute path of are.exe. For a development build also supply
-Runtime with the directory containing python.wasm. No installed profile is used.
Evidence remains in .build/acceptance/<id> for inspection, including on failure.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Cli,
    [string]$Runtime
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (-not [IO.Path]::IsPathFullyQualified($Cli) -or -not (Test-Path -LiteralPath $Cli -PathType Leaf)) {
    throw 'Use the absolute path to the CLI executable.'
}
if ($Runtime) {
    $Runtime = (Resolve-Path -LiteralPath $Runtime).Path
    if (-not (Test-Path -LiteralPath (Join-Path $Runtime 'python.wasm') -PathType Leaf)) {
        throw 'The runtime folder must contain python.wasm.'
    }
}
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$scratch = Join-Path $project '.build/acceptance' ([guid]::NewGuid().ToString('N'))
$library = Join-Path $scratch 'study library'
$fixtures = Join-Path $scratch 'input files'
$examples = Join-Path (Split-Path $Cli -Parent) 'examples'
[void][IO.Directory]::CreateDirectory($fixtures)
$utf8 = [Text.UTF8Encoding]::new($false)
$deadline = [TimeSpan]::FromSeconds(90)
$checks = 0
Write-Host "Acceptance evidence in $scratch"

function Assert-Are([bool]$Condition, [string]$Description) {
    if (-not $Condition) { throw "Acceptance failed: $Description" }
    $script:checks++
}

function Start-AreProcess([string[]]$Arguments) {
    $info = [Diagnostics.ProcessStartInfo]::new($Cli)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.WorkingDirectory = $scratch
    $info.RedirectStandardInput = $info.RedirectStandardOutput = $info.RedirectStandardError = $true
    $info.StandardInputEncoding = $info.StandardOutputEncoding = $info.StandardErrorEncoding = $utf8
    $info.Environment['ARE_HOME'] = $library
    foreach ($key in 'ARE_RUNTIME','GEMINI_API_KEY','GOOGLE_API_KEY') {
        [void]$info.Environment.Remove($key)
    }
    if ($Runtime) { $info.Environment['ARE_RUNTIME'] = $Runtime }
    foreach ($argument in $Arguments) { $info.ArgumentList.Add($argument) }
    return [Diagnostics.Process]::Start($info)
}

function Read-AreReply([string]$Line, [string]$Command, [string]$ErrorCode) {
    if (-not $Line) { throw "No response from $Command." }
    $reply = ConvertFrom-Json -AsHashtable -InputObject $Line
    if ($ErrorCode) {
        Assert-Are ($reply.ok -eq $false -and $reply.error.code -eq $ErrorCode) "$Command expected $ErrorCode, got $Line"
        return
    }
    if ($reply.ok -ne $true) { throw "$Command failed: $Line" }
    return ,$reply.data
}

# Start a new process for shell parsing and the externally visible exit codes.
function Invoke-AreCommand([string[]]$Arguments, [int]$ExitCode = 0, [string]$ErrorCode) {
    $process = Start-AreProcess ($Arguments + '--json')
    try {
        $output = $process.StandardOutput.ReadToEndAsync()
        $errors = $process.StandardError.ReadToEndAsync()
        $process.StandardInput.Close()
        if (-not $process.WaitForExit([int]$deadline.TotalMilliseconds)) { throw "Timed out: $Arguments" }
        $line = $output.GetAwaiter().GetResult()
        if ($process.ExitCode -ne $ExitCode) {
            throw "are $Arguments returned $($process.ExitCode), expected $ExitCode. $line $($errors.Result)"
        }
        Read-AreReply $line $Arguments[0] $ErrorCode
    } finally {
        if (-not $process.HasExited) { $process.Kill($true) }
        $process.Dispose()
    }
}

# Keep the worker warm for the remaining checks. Each run must still use a fresh guest.
function Send-AreRequest([hashtable]$Request, [string]$ErrorCode) {
    $session.StandardInput.WriteLine((ConvertTo-Json -InputObject $Request -Compress -Depth 12))
    $session.StandardInput.Flush()
    $line = $session.StandardOutput.ReadLineAsync().WaitAsync($deadline).GetAwaiter().GetResult()
    Read-AreReply $line $Request.command $ErrorCode
}

function Get-AreTree([string]$Folder, [switch]$CodeAndData) {
    $hashes = foreach ($item in Get-ChildItem -LiteralPath $Folder -File -Recurse -Force | Sort-Object FullName) {
        if ($CodeAndData -and $item.Extension -notin '.py','.csv') { continue }
        [IO.Path]::GetRelativePath($Folder, $item.FullName) + '=' + (Get-FileHash -LiteralPath $item.FullName).Hash
    }
    return $hashes -join ';'
}

function New-ArePathCase([string]$Name, [int]$Number, [switch]$Ambiguous, [string]$SourceFolder = 'archive') {
    $dir = Join-Path $fixtures $Name
    $repo = Join-Path $dir 'repo'
    $paper = Join-Path $dir 'paper.md'
    [void][IO.Directory]::CreateDirectory((Join-Path $repo 'data'))
    [IO.File]::WriteAllText($paper, "Table 1. Total = $Number.", $utf8)
    [IO.File]::WriteAllText((Join-Path $repo "data/$Name.csv"), "score`n$($Number - 1)`n1`n", $utf8)
    [IO.File]::WriteAllText((Join-Path $repo 'count.py'), @"
with open('$SourceFolder/$Name.csv') as f:
    next(f)
    print('total =', sum(int(row) for row in f))
"@, $utf8)
    if ($Ambiguous) {
        [void][IO.Directory]::CreateDirectory((Join-Path $repo 'backup'))
        [IO.File]::WriteAllText((Join-Path $repo "backup/$Name.csv"), "score`n0`n1`n", $utf8)
    }
    Send-AreRequest @{command='import';folder=$repo;paper=$paper;title=$Name;metric='total';expected=$Number;locator='Table 1'}
}

$initialExamples = Get-AreTree $examples
$doctor = Invoke-AreCommand @('doctor')
Assert-Are ($doctor.home -eq $library -and $doctor.python -and -not $doctor.networkInGuest -and $doctor.readOnlyGuest) 'isolated test library and bundled runtime'
$session = Start-AreProcess @('serve')
$sessionErrors = $session.StandardError.ReadToEndAsync()
try {
    $scores = Invoke-AreCommand @('demo','scores')
    $sid = $scores.studyId
    $details = Send-AreRequest @{command='inspect';study=$sid;run=$scores.id}
    Assert-Are (($details.trace.status -join ',') -eq 'blocked,matched,sensitivity') 'tutorial should record the failed run, repaired baseline and sensitivity separately'
    $original, $base, $test = $details.trace
    Assert-Are ($original.execution.exitCode -ne 0 -and $original.readings.Count -eq 0) 'failed run produced no comparable data'
    Assert-Are ($base.applied.before -eq '../private/scores.csv' -and $base.applied.after -eq 'data/scores.csv') 'proposed path repair was applied to the study copy'
    Assert-Are ($base.values.gap -eq 0.42 -and [Math]::Round($base.values.p_value,3) -eq 0.031) 'tutorial baseline gap and p-value'
    $gap = $test.readings | Where-Object key -eq 'gap'
    Assert-Are ($test.variation.mode -eq 'drop-max' -and $gap.observed -eq 0.30 -and $gap.difference -eq -0.12 -and $null -eq $gap['matched']) 'sensitivity measures change against the baseline without a match verdict'
    $saved = Join-Path $library "studies/$sid/files"
    Assert-Are ((Get-AreTree $saved) -eq (Get-AreTree (Join-Path $examples 'scores/files'))) 'tutorial inputs retain every original byte'
    $again = Send-AreRequest @{command='replay';study=$sid;run=$test.id}
    Assert-Are ($again.replayOf -eq $test.id -and $again.id -ne $test.id -and $again.inputHash -eq $test.inputHash -and $again.values.gap -eq 0.30) 'sensitivity replay preserves the intervention and records a new run'

    $published = Send-AreRequest @{command='demo';example='django'}
    $study = Send-AreRequest @{command='inspect';study=$published.studyId}
    Assert-Are (($study.trace.status -join ',') -eq 'matched,sensitivity') 'published example runs without repairs'
    $values = $study.trace[0].values
    Assert-Are ($values.genuine -eq 44 -and $values.reviewed -eq 50 -and $values.precision -eq 88) 'published Table 2, 44 of 50 cases'
    Assert-Are ($published.values.genuine -eq 43 -and $published.values.precision -eq 86 -and $published.values.reviewed -eq 50) 'one changed label moves precision by two percentage points'
    # Files without an importable extension (like LICENSE) stay in the distributed example.
    $authors = Get-AreTree (Join-Path $examples 'django/files') -CodeAndData
    Assert-Are ((Get-AreTree (Join-Path $library "studies/$($published.studyId)/files") -CodeAndData) -eq $authors) 'author code and review labels stay unchanged'
    $debt = Invoke-AreCommand @('demo','debt')
    $audit = Send-AreRequest @{command='inspect';study=$debt.studyId;run=$debt.id}
    $short = $audit.trace[0]
    Assert-Are (($audit.trace.status -join ',') -eq 'matched,sensitivity' -and $short.readings[0].raw -eq '-0.0222') 'errata mean before restoring omitted rows'
    Assert-Are ($short.values.countries -eq 7 -and $short.values.country_years -eq 71 -and $short.execution.stdout.Contains('Belgium (L47, 25 years)')) 'only Belgium has an omitted numeric value'
    Assert-Are ($debt.readings[0].raw -eq '0.3014' -and $debt.readings[0].rawDelta -eq '0.3236' -and $debt.values.countries -eq 8 -and $debt.values.country_years -eq 96) 'full range uses eight countries with equal weight'
    Assert-Are ($debt.variation.file -eq 'range.csv' -and $debt.variation.column -eq 'last_row' -and $debt.variation.value -eq '49' -and $debt.execution.stdout.Contains('AVERAGE(L30:L49)')) 'only the final row changed'
    $same = Send-AreRequest @{command='sensitivity';study=$debt.studyId;run=$short.id;test=@{file='range.csv';column='last_row';mode='replace';row=1;value='46'}}
    Assert-Are ($same.readings[0].rawDelta -eq '0' -and $same.values.countries -eq 7) 'Denmark and Canada contribute no numbers'
    $changed = Send-AreRequest @{command='sensitivity';study=$debt.studyId;run=$short.id;test=@{file='range.csv';column='last_row';mode='replace';row=1;value='47'}}
    Assert-Are ($changed.readings[0].raw -eq '0.3014' -and $changed.values.countries -eq 8) 'row 47 alone accounts for the change'
    $bad = Send-AreRequest @{command='sensitivity';study=$debt.studyId;run=$short.id;test=@{file='range.csv';column='last_row';mode='replace';row=1;value='50'}}
    Assert-Are ($bad.status -eq 'blocked') 'invalid workbook range must not produce a mean'
    Send-AreRequest @{command='sensitivity';study=$debt.studyId;run=$short.id;test=@{file='range.csv';mode='drop-row';row=1}} 'invalid_input'
    Send-AreRequest @{command='sample';example='../debt'} 'invalid_input'
    $repeat = Send-AreRequest @{command='replay';study=$debt.studyId;run=$debt.id}
    Assert-Are ($repeat.inputHash -eq $debt.inputHash -and $repeat.readings[0].raw -eq '0.3014') 'debt study has stable replay'
    Assert-Are ((Get-AreTree (Join-Path $library "studies/$($debt.studyId)/files")) -eq (Get-AreTree (Join-Path $examples 'debt/files'))) 'all short range input bytes remain unchanged'
    $rangeBytes = [IO.File]::ReadAllBytes((Join-Path $examples 'debt/files/range.csv'))
    $changedBytes = $utf8.GetBytes($utf8.GetString($rangeBytes).Replace('30,44', '30,49'))
    $changedSha = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($changedBytes))
    Assert-Are ($debt.changedFileSha256 -eq $changedSha -and $changedSha -ne (Get-FileHash (Join-Path $examples 'debt/files/range.csv')).Hash) 'independent digest of the edited CSV'
    Assert-Are ($repeat.changedFileSha256 -eq $changedSha -and $repeat.baselineSha256 -eq $debt.baselineSha256 -and $debt.baselineSha256 -match '^[0-9a-f]{64}$') 'replay retains the original baseline and file digests'
    $shortFile = Join-Path $library "studies/$($debt.studyId)/runs/$($short.id).json"
    $shortJson = [IO.File]::ReadAllText($shortFile)
    $altered = $shortJson.Replace('"observed": -0.0222', '"observed": 9')
    Assert-Are ($altered -ne $shortJson) 'baseline edit fixture actually changed'
    try {
        [IO.File]::WriteAllText($shortFile, $altered, $utf8)
        Send-AreRequest @{command='replay';study=$debt.studyId;run=$debt.id} 'integrity'
        Send-AreRequest @{command='report';study=$debt.studyId;run=$debt.id} 'integrity'
        # A changed log can still produce the same numbers. The baseline digest must catch it.
        [IO.File]::WriteAllText($shortFile, $shortJson.Replace('Belgium (L47', 'Edited (L47'), $utf8)
        Send-AreRequest @{command='inspect';study=$debt.studyId;run=$debt.id} 'integrity'
    } finally { [IO.File]::WriteAllText($shortFile, $shortJson, $utf8) }
    Write-Host 'PASS  Three examples, repair, sensitivity, omissions and replay'

    foreach ($format in 'html','md','json') {
        $report = Join-Path $scratch "audit copy.$format"
        $export = Invoke-AreCommand @('report',$sid,'--run',$test.id,'--out',$report)
        $content = [IO.File]::ReadAllText($report)
        Assert-Are ($export.sha256 -eq (Get-FileHash -LiteralPath $report).Hash -and $export.bytes -eq (Get-Item -LiteralPath $report).Length) "$format report digest and size"
        Assert-Are ($content.Contains($original.id) -and $content.Contains($base.id) -and $content.Contains($test.id) -and $content.Contains($base.snapshot)) "$format report traces original, baseline and intervention"
        Assert-Are ($content.Contains($test.changedFileSha256) -and $content.Contains($test.baselineSha256)) "$format includes the edited file and baseline digests"
        switch ($format) {
            'html' { Assert-Are ($content -match '<table' -and $content -match '<!doctype html>') 'HTML table' }
            'md' { Assert-Are ($content -match '(?m)^# Score comparison' -and $content.Contains('| Score gap |')) 'Markdown evidence rows' }
            'json' {
                $evidence = ConvertFrom-Json -InputObject $content -AsHashtable
                Assert-Are ($evidence.attempts.Count -eq 3 -and $evidence.attempts[2].values.gap -eq 0.30) 'JSON evidence contains only the selected run chain'
            }
        }
        Send-AreRequest @{command='report';study=$sid;run=$base.id;out=$report} 'invalid_input'
        Assert-Are ($export.sha256 -eq (Get-FileHash -LiteralPath $report).Hash) 'report export refuses overwrites'
    }
    Write-Host 'PASS  Evidence exports and protection against overwriting reports'

    $case = Join-Path $fixtures 'plans'
    [void][IO.Directory]::CreateDirectory($case)
    $doc = Join-Path $fixtures 'claims.txt'
    [IO.File]::WriteAllText($doc, "Table 2. Rounded reading 1.24. Prior estimate 1.20.", $utf8)
    [IO.File]::WriteAllText((Join-Path $case 'read.py'), "print('reading = 1.245')`nprint('duplicate = 1')`nprint('duplicate = 2')`n", $utf8)
    $draft = Invoke-AreCommand @('import','--paper',$doc,'--folder',$case,'--entry','read.py','--title','Reading Δ')
    $id = $draft.id
    $discovery = Send-AreRequest @{command='run';study=$id}
    Assert-Are ($discovery.status -eq 'unverified' -and $discovery.values.reading -eq 1.245) 'successful execution alone does not verify a claim'
    $plan = Invoke-AreCommand @('plan',$id,'--metric','reading','--expected','1.20','--locator','Table 2','--tolerance','0.01')
    $different = Invoke-AreCommand @('run',$id) 2
    Assert-Are ($plan.claims[0].tolerance -eq 0.01 -and $different.status -eq 'different' -and $different.readings[0].difference -eq 0.045) 'out-of-tolerance measurement is a numerical disagreement'
    Send-AreRequest @{command='plan';study=$id;metric='reading';expected=1.24;digits=2;tolerance=0.01;locator='Table 2'} 'invalid_input'
    $null = Send-AreRequest @{command='plan';study=$id;metric='reading';expected=1.24;digits=2;locator='Table 2'}
    $rounded = Send-AreRequest @{command='run';study=$id}
    Assert-Are ($rounded.status -eq 'matched' -and $rounded.readings[0].observed -eq 1.245) 'half-even rounding preserves the measured value'
    $prior = Send-AreRequest @{command='replay';study=$id;run=$different.id}
    Assert-Are ($prior.status -eq 'different' -and $prior.inputHash -eq $different.inputHash -and $prior.claims[0].expected -eq 1.2) 'changing a plan does not rewrite earlier comparisons'
    $null = Send-AreRequest @{command='plan';study=$id;claims=@(
        @{key='duplicate';expected=1;locator='Table 2'}, @{key='missing';expected=8;locator='Table 3'}
    )}
    $review = Invoke-AreCommand @('run',$id) 4
    Assert-Are ($review.status -eq 'review' -and -not $review.values.Contains('duplicate') -and $review.readings.Count -eq 2) 'missing and repeated values need review'
    Assert-Are ($review.readings[0].note -ne $review.readings[1].note -and $null -eq $review.readings[0]['observed']) 'ambiguous output stays distinct from missing output'
    Write-Host 'PASS  Plan changes, rounding, tolerance, exit codes and missing or duplicate measurements'

    $first = New-ArePathCase 'first' 11
    $second = New-ArePathCase 'second' 12
    $fresh = New-ArePathCase 'third' 13
    $ambiguous = New-ArePathCase 'several' 14 -Ambiguous
    $otherFolder = New-ArePathCase 'outside' 15 -SourceFolder 'other'
    $duplicateData = New-ArePathCase 'renamed' 11
    $initialFiles = Get-AreTree $fixtures
    $blocked = Invoke-AreCommand @('run',$first.id) 3
    Assert-Are ($blocked.status -eq 'blocked' -and $blocked.suggestion.kind -eq 'path') 'blocked calculation gives a unique repair'
    $fixed = Send-AreRequest @{command='repair';study=$first.id;run=$blocked.id}
    Assert-Are ($fixed.status -eq 'matched' -and $fixed.values.total -eq 11) 'first manual repair'
    Send-AreRequest @{command='learn';study=$first.id;run=$fixed.id} 'invalid_input'
    $rule = Send-AreRequest @{command='learn';study=$first.id;run=$fixed.id;approve=$true}
    Send-AreRequest @{command='learn';study=$first.id;run=$fixed.id;approve=$true} 'invalid_input'
    Send-AreRequest @{command='activate';rule=$rule.id} 'invalid_input'
    $sameData = Send-AreRequest @{command='run';study=$duplicateData.id}
    $copyRepair = Send-AreRequest @{command='repair';study=$duplicateData.id;run=$sameData.id}
    Send-AreRequest @{command='learn';study=$duplicateData.id;run=$copyRepair.id;approve=$true} 'invalid_input'
    $pending = Send-AreRequest @{command='run';study=$second.id;reuse=$true}
    Assert-Are ($pending.status -eq 'blocked') 'one review cannot trigger automatic repair'
    $confirmed = Send-AreRequest @{command='repair';study=$second.id;run=$pending.id}
    $candidate = Send-AreRequest @{command='learn';study=$second.id;run=$confirmed.id;approve=$true}
    Assert-Are ($candidate.id -eq $rule.id -and $candidate.reviews.Count -eq 2 -and -not $candidate.active) 'two independent reviews still require activation'
    $active = Send-AreRequest @{command='activate';rule=$rule.id}
    Assert-Are ($active.active) 'reviewed rule activation'
    $manual = Send-AreRequest @{command='run';study=$fresh.id}
    Assert-Are ($manual.status -eq 'blocked') 'ordinary runs require an explicit choice to apply a rule'
    $reused = Send-AreRequest @{command='run';study=$fresh.id;reuse=$true}
    Assert-Are ($reused.ruleId -eq $rule.id -and $reused.status -eq 'matched' -and $reused.applied.after -eq 'data/third.csv' -and $reused.values.total -eq 13) 'rule transfers across file names to unseen data'
    Send-AreRequest @{command='learn';study=$fresh.id;run=$reused.id;approve=$true} 'invalid_input'
    $unclear = Send-AreRequest @{command='run';study=$ambiguous.id;reuse=$true}
    Assert-Are ($unclear.status -eq 'blocked' -and $null -eq $unclear['suggestion']) 'same file name in two folders must block automatic repair'
    Send-AreRequest @{command='repair';study=$ambiguous.id;run=$unclear.id} 'invalid_input'
    $outside = Send-AreRequest @{command='run';study=$otherFolder.id;reuse=$true}
    Assert-Are ($outside.status -eq 'blocked' -and $outside.suggestion.from -eq 'other/' -and $null -eq $outside['applied']) 'a different source folder never matches'
    $rulesFile = Join-Path $library 'rules.json'
    $ruleJson = [IO.File]::ReadAllText($rulesFile)
    $duplicate = ConvertFrom-Json -InputObject $ruleJson -AsHashtable -NoEnumerate
    $duplicate[0].reviews[1] = $duplicate[0].reviews[0]
    try {
        [IO.File]::WriteAllText($rulesFile, (ConvertTo-Json -InputObject $duplicate -Depth 10), $utf8)
        Send-AreRequest @{command='activate';rule=$rule.id} 'integrity'
        $unsupported = Send-AreRequest @{command='inspect';study=$fresh.id;run=$manual.id}
        Assert-Are ($null -eq $unsupported['suggestedRule']) 'duplicate saved evidence cannot authorize reuse'
    } finally { [IO.File]::WriteAllText($rulesFile, $ruleJson, $utf8) }
    $off = Send-AreRequest @{command='disable';rule=$rule.id}
    $after = Send-AreRequest @{command='run';study=$fresh.id;reuse=$true}
    Assert-Are (-not $off.active -and $after.status -eq 'blocked' -and $null -eq $after['applied']) 'a disabled lesson cannot be reused'
    Write-Host 'PASS  Review, independent support, opt-in learning, transfer, ambiguity and deactivation'

    # Modify only this test run's private library copies, never the inputs.
    $null = Send-AreRequest @{command='activate';rule=$rule.id}
    [IO.File]::AppendAllText((Join-Path $library "studies/$($first.id)/files/data/first.csv"), "50`n", $utf8)
    $stale = Send-AreRequest @{command='run';study=$fresh.id;reuse=$true}
    Assert-Are ($stale.status -eq 'blocked' -and $null -eq $stale['applied'] -and $null -ne $stale.suggestion) 'a changed supporting file stops automatic reuse and preserves manual review'
    Send-AreRequest @{command='repair';study=$fresh.id;run=$stale.id;reuse=$true} 'invalid_input'
    $null = Send-AreRequest @{command='disable';rule=$rule.id}
    Send-AreRequest @{command='activate';rule=$rule.id} 'integrity'
    Send-AreRequest @{command='replay';study=$first.id;run=$fixed.id} 'integrity'
    [IO.File]::AppendAllText((Join-Path $library "studies/$sid/$($details.study.paper)"), 'Changed', $utf8)
    Send-AreRequest @{command='run';study=$sid} 'integrity'
    Assert-Are ((Get-AreTree $fixtures) -eq $initialFiles -and (Get-AreTree $examples) -eq $initialExamples) 'original fixtures and example files are unchanged'
    Write-Host 'PASS  Tampered inputs, supporting data and original file preservation'
    $session.StandardInput.Close()
    if (-not $session.WaitForExit(10000) -or $session.ExitCode -ne 0) { throw 'The CLI server failed to shut down cleanly.' }
    Write-Host "PASS  $checks acceptance checks"
} finally {
    if (-not $session.HasExited) { $session.Kill($true); $session.WaitForExit() }
    $session.Dispose()
    $diagnostics = $sessionErrors.GetAwaiter().GetResult()
    if ($diagnostics) { Write-Warning $diagnostics }
}
