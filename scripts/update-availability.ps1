param(
  [string]$From = '2026-10',
  [string]$To = '2027-01',
  [string]$Rooms = '16,17,18,19,20,22',
  [string]$Out = (Join-Path $PSScriptRoot '..\availability.json'),
  [string]$Node = ''
)

$ErrorActionPreference = 'Stop'
$Rooms = (($Rooms -replace '\s+', ',') -replace ',+', ',').Trim(',')

if (-not $Node) {
  $cmd = Get-Command node -ErrorAction SilentlyContinue
  if ($cmd) {
    $Node = $cmd.Source
  } else {
    $roots = @(
      (Join-Path $env:USERPROFILE '.copilot\session-state'),
      (Join-Path $env:LOCALAPPDATA 'Programs')
    )
    foreach ($root in $roots) {
      if (-not (Test-Path $root)) { continue }
      $found = Get-ChildItem -Path $root -Recurse -Filter node.exe -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
      if ($found) { $Node = $found.FullName; break }
    }
  }
}

if (-not $Node -or -not (Test-Path $Node)) {
  throw 'Keine node.exe gefunden. Bitte den Pfad mit -Node übergeben.'
}

$js = Join-Path $PSScriptRoot 'update-availability.js'
& $Node $js --from $From --to $To --rooms $Rooms --out $Out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
