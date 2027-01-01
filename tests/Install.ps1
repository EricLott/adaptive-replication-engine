#Requires -Version 7.4
[CmdletBinding()]
param(
    [string]$Setup='artifacts/Adaptive-Replication-Engine-Setup-0.1.1-x64.exe',
    [string]$Payload='.build/publish',
    [switch]$Keep,
    [switch]$VerifyPreservation
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if(!$IsWindows) { throw 'Test the installer on Windows.' }
$project=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$setupFile=[IO.Path]::GetFullPath($Setup,$project)
$src=[IO.Path]::GetFullPath($Payload,$project)
$root=Join-Path $project ('.build/setup-'+[guid]::NewGuid().ToString('N').Substring(0,9))
$dest=Join-Path $root 'Adaptive Test'
if (!(Test-Path -LiteralPath $setupFile) -or !(Test-Path -LiteralPath (Join-Path $src 'are.exe'))) { throw 'Finish the release build before this test.' }
if(Test-Path -LiteralPath $root){throw 'A new test directory is required.'}
[void][IO.Directory]::CreateDirectory($root)
Write-Output "Testing $dest"
$before=Get-FileHash -LiteralPath $setupFile
$registration='HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\AdaptiveReplicationEngine'
$already=Test-Path -LiteralPath $registration
$install=Start-Process -FilePath $setupFile -ArgumentList "/S /TESTMODE /D=$dest" -Wait -PassThru -WindowStyle Hidden
if($install.ExitCode -ne 0){throw "Setup failed with exit code $($install.ExitCode)."}
if($already -ne (Test-Path -LiteralPath $registration)){throw 'Test mode changed the registration state.'}
$marker=Get-Content -LiteralPath (Join-Path $dest '.are-install.ini') -Raw
if($marker -notmatch '(?im)^Mode=test\s*$'){throw 'A test-mode installation marker was expected.'}
$count=0
foreach($item in Get-ChildItem -LiteralPath $src -File -Recurse -Force){
    $relative=[IO.Path]::GetRelativePath($src,$item.FullName)
    $target=Join-Path $dest $relative
    if((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $item.FullName).Hash) {throw "Package difference in $relative"}
    $count++
}
Write-Output "Matched all $count application files. Installer SHA-256 $($before.Hash)"
$oldRuntime=$env:ARE_RUNTIME
$oldLibrary=$env:ARE_HOME
$env:ARE_RUNTIME=$null
$env:ARE_HOME=Join-Path $root 'test library'
$engine=Join-Path $dest 'are.exe'
try{
    $status=& $engine doctor --json | ConvertFrom-Json
    if(!$status.ok -or !$status.data.python -or $status.data.models.provider -ne 'offline') {throw 'The packaged CLI is missing a local component.'}
    Write-Output "Engine $($status.data.engine)"
    foreach($sample in 'scores','django','debt'){
        $item=(& $engine demo $sample --json|ConvertFrom-Json).data
        if($item.status -ne 'sensitivity'){throw "Failed $sample demo, $($item.summary)"}
        if($item.engineVersion -ne $status.data.engine -or !$item.changedFileSha256 -or !$item.baselineSha256){throw "Missing evidence or inconsistent engine version in $sample"}
        $trail=(& $engine inspect $item.studyId --run $item.id --json|ConvertFrom-Json).data.trace
        if($trail[-2].status -ne 'matched'){throw "Failed $sample baseline"}
        if($trail[-2].execution.stderr -or $item.execution.stderr) {throw "Unexpected interpreter diagnostics in $sample"}
        if($sample -eq 'scores' -and ($trail[0].status -ne 'blocked' -or $trail[-2].readings[0].observed -ne 0.42 -or $item.readings[0].observed -ne 0.30)){throw 'Tutorial mismatch'}
        if($sample -eq 'django' -and ($trail[-2].readings[0].observed -ne 88 -or $item.readings[0].observed -ne 86)){throw 'Publication mismatch'}
        if($sample -eq 'debt' -and ($trail[-2].readings[0].raw -ne '-0.0222' -or $item.readings[0].raw -ne '0.3014' -or $item.readings[2].raw -ne '96')){throw 'Workbook range mismatch'}
        foreach($extension in 'html','json','md'){
            $report=Join-Path $root "$sample.$extension"
            $record=(& $engine report $item.studyId --run $item.id --out $report --json|ConvertFrom-Json).data
            if($record.sha256 -ne (Get-FileHash -LiteralPath $report).Hash){throw "Incorrect $extension report digest"}
        }
        Write-Output "PASS $sample $($trail.status -join ', ') with all three reports."
    }
} finally {
    $env:ARE_HOME=$oldLibrary
    $env:ARE_RUNTIME=$oldRuntime
}
if(!$Keep){
    if($VerifyPreservation){
        Copy-Item -LiteralPath (Join-Path $root 'scores.md') -Destination (Join-Path $dest 'local-notes.md')
        # Deliberately modify an example in this fresh test copy only.
        Copy-Item -LiteralPath (Join-Path $root 'django.md') -Destination (Join-Path $dest 'README.md') -Force
    }
    $resolved=(Resolve-Path -LiteralPath $dest).Path
    if($resolved -ne $dest -or (Split-Path $resolved -Parent) -ne $root -or (Get-Item -LiteralPath $dest).Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)){throw 'Unexpected test location.'}
    $remove=Start-Process -FilePath (Join-Path $dest 'Uninstall.exe') -ArgumentList '/S /TESTMODE' -Wait -PassThru -WindowStyle Hidden
    if($remove.ExitCode -ne 0 -or (Test-Path -LiteralPath $engine)){throw 'Test uninstaller failed.'}
    if($VerifyPreservation){
        $left=@(Get-ChildItem -LiteralPath $dest -Recurse -File -Force|Sort-Object Name)
        if($left.Count -ne 2 -or $left[0].Name -ne 'local-notes.md' -or $left[1].Name -ne 'README.md'){throw "Unexpected retained files in $dest"}
        if((Get-FileHash $left[1].FullName).Hash -ne (Get-FileHash (Join-Path $root 'django.md')).Hash){throw 'Modified documentation was lost.'}
    }elseif(Test-Path -LiteralPath $dest){throw 'Test uninstall left an unexpected file.'}
    Write-Output 'Uninstall passed.'
}
if($before.Hash -ne (Get-FileHash -LiteralPath $setupFile).Hash){throw 'Installer changed during verification.'}
Write-Output "PASS $($before.Hash)"
