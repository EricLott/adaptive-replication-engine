#Requires -Version 7.0
# Get the five MIT-licensed upstream files, without checking out or executing a repository.
$ErrorActionPreference = 'Stop'
$rev='64b60a86ea8450295fcb1c161e9ce18c570c6993'
$expected = [ordered]@{
  'LICENSE'='1ab3481e9514b056031dbc7e4f903c65de3e81d8'
  'validation/compute_precision.py'='863c9a49bf92a691eb46b46d43f0bfc183f6d752'
  'validation/sample_occurrences.py'='4bffc069a04af641ad5f76bd456a7d9aebf6255a'
  'evaluation/generate_paper_data.py'='8e5de0c0bd944568f96df8dc33d523d0a8391383'
  'evaluation/data/rq3_manual_validation.csv'='8bf11b9b108de6735f936f21a265245615df4758'
}
$dest=Join-Path $PSScriptRoot '../examples/django/files'
$http = [Net.Http.HttpClient]::new()
$http.MaxResponseContentBufferSize = 2MB
try {
  foreach ($entry in $expected.GetEnumerator()) {
    $name=$entry.Key
    $p=[IO.Path]::GetFullPath((Join-Path $dest $name))
    $exists=Test-Path -LiteralPath $p
    if($exists){ $bytes=[IO.File]::ReadAllBytes($p) }
    else { $bytes=$http.GetByteArrayAsync("https://raw.githubusercontent.com/STAR-RG/django-smells/$rev/$name").GetAwaiter().GetResult() }
    $prefix=[Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)$([char]0)")
    $hash=[Convert]::ToHexString([Security.Cryptography.SHA1]::HashData([byte[]]($prefix+$bytes)))
    if($hash -ne $entry.Value){ throw "Upstream file differs from the pinned Git object: $name" }
    if(!$exists){
      [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($p))
      $out=[IO.File]::Open($p,[IO.FileMode]::CreateNew)
      try { $out.Write($bytes) } finally { $out.Dispose() }
    }
    Write-Output "Verified $name ($($bytes.Length) bytes)"
  }
} finally { $http.Dispose() }
