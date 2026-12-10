$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$releaseRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'release'))
$manifest = Get-Content -LiteralPath (Join-Path $projectRoot 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$name = 'ChatGPT-Navigator-v' + $manifest.version
$stage = [System.IO.Path]::GetFullPath((Join-Path $releaseRoot $name))
$zip = [System.IO.Path]::GetFullPath((Join-Path $releaseRoot ($name + '.zip')))
if (-not $stage.StartsWith($releaseRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid release target.' }
New-Item -ItemType Directory -Force -Path $releaseRoot | Out-Null

# Preserve any previous release. Never remove a pre-existing source or artifact.
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
if (Test-Path -LiteralPath $stage) {
  $previous = [System.IO.Path]::GetFullPath((Join-Path $releaseRoot ($name + '-previous-' + $stamp)))
  if (-not $previous.StartsWith($releaseRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid archive target.' }
  Move-Item -LiteralPath $stage -Destination $previous
}
if (Test-Path -LiteralPath $zip) { Move-Item -LiteralPath $zip -Destination (Join-Path $releaseRoot ($name + '-previous-' + $stamp + '.zip')) }
New-Item -ItemType Directory -Path $stage | Out-Null
foreach ($directory in @('src', 'assets', 'docs')) { Copy-Item -LiteralPath (Join-Path $projectRoot $directory) -Destination (Join-Path $stage $directory) -Recurse }
foreach ($file in @('manifest.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'package.json', 'package-lock.json', '.gitignore')) { Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination (Join-Path $stage $file) }
New-Item -ItemType Directory -Path (Join-Path $stage 'tests'), (Join-Path $stage 'scripts') | Out-Null
foreach ($file in @('fixtures.js', 'model.test.js', 'store.test.js', 'toolbar.test.js', 'history.test.js', 'browser.mjs', 'native-popup.mjs', 'drag-refresh.mjs', 'manager-actions.mjs', 'upgrade.mjs', 'toolbar.mjs', 'history-browser.mjs')) { Copy-Item -LiteralPath (Join-Path $projectRoot ('tests\' + $file)) -Destination (Join-Path $stage ('tests\' + $file)) }
foreach ($file in @('check.mjs', 'package.ps1', 'icons.py', 'report.mjs', 'verify-release.mjs')) { Copy-Item -LiteralPath (Join-Path $projectRoot ('scripts\' + $file)) -Destination (Join-Path $stage ('scripts\' + $file)) }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip)
$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)
try {
  foreach ($entry in $archive.Entries) {
    if ($entry.FullName -match '(^|[/\\])(node_modules|output|\.git|\.browsers|\.npm-cache|Default|User Data)([/\\]|$)') { throw ('Unexpected packaged path: ' + $entry.FullName) }
  }
  $count = $archive.Entries.Count
} finally { $archive.Dispose() }
$stream = [System.IO.File]::OpenRead($zip)
$sha = [System.Security.Cryptography.SHA256]::Create()
try { $hash = [System.BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
finally { $stream.Dispose(); $sha.Dispose() }
[System.IO.File]::WriteAllText((Join-Path $releaseRoot ($name + '.zip.sha256')), $hash + '  ' + $name + '.zip' + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))
Write-Output ('Loadable directory: ' + $stage)
Write-Output ('ZIP: ' + $zip)
Write-Output ('Entries: ' + $count + '; bytes: ' + (Get-Item -LiteralPath $zip).Length)
Write-Output ('SHA256: ' + $hash)
