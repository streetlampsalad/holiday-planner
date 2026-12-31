# Checks connect-claude.ps1 against made-up settings folders (specs/0007, AI-14).
# Runs with the PowerShell of Windows, or with pwsh anywhere.
$ErrorActionPreference = 'Stop'
$script = Join-Path $PSScriptRoot 'connect-claude.ps1'
$shell = (Get-Process -Id $PID).Path
$windows = $env:OS -eq 'Windows_NT'
$root = Join-Path ([IO.Path]::GetTempPath()) ('hp-connect-' + [Guid]::NewGuid().ToString('N'))
$utf8 = New-Object System.Text.UTF8Encoding $false
$script:failed = 0

function Check($ok, $what) {
  if ($ok) { Write-Host "ok    $what" } else { Write-Host "FAIL  $what"; $script:failed += 1 }
}
function Write-File($path, $text) {
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $path) | Out-Null
  [IO.File]::WriteAllText($path, $text, $utf8)
}
function Read-Json($path) { [IO.File]::ReadAllText($path) | ConvertFrom-Json }

New-Item -ItemType Directory -Force -Path $root | Out-Null
# Stands in for Docker, and says the planner is running.
if ($windows) {
  $docker = Join-Path $root 'docker.cmd'
  Write-File $docker "@echo true`r`n"
} else {
  $docker = Join-Path $root 'docker'
  Write-File $docker "#!/bin/sh`necho true`n"
  chmod +x $docker
}

# A pretend computer: its own APPDATA and LOCALAPPDATA.
function New-Computer($label) {
  $env:APPDATA = Join-Path (Join-Path $root $label) 'Roaming'
  $env:LOCALAPPDATA = Join-Path (Join-Path $root $label) 'Local'
  New-Item -ItemType Directory -Force -Path $env:APPDATA, $env:LOCALAPPDATA | Out-Null
  Join-Path (Join-Path $env:APPDATA 'Claude') 'claude_desktop_config.json'
}
function Connect($dockerPath = $docker, $running = 'C:\Users\x\.local\bin\claude.exe') {
  $options = @('-NoProfile')
  if ($windows) { $options += '-ExecutionPolicy', 'Bypass' }
  $said = & $shell @options -File $script -Docker $dockerPath -Running $running
  New-Object psobject -Property @{ Code = $LASTEXITCODE; Said = ($said -join "`n") }
}
function Backups($file) { @(Get-ChildItem -LiteralPath (Split-Path -Parent $file) -Filter '*.backup-*.json') }

try {
  $file = New-Computer 'fresh'
  $run = Connect
  Check ($run.Code -eq 0) "AI-14: connects with no settings file ($($run.Said))"
  $entry = (Read-Json $file).mcpServers.'holiday-planner'
  Check ($entry.command -eq $docker) 'AI-14: the connection starts Docker by its full path'
  Check ((@($entry.args) -join ' ') -eq 'exec -i holiday-planner-app-1 node src/mcp/main.ts') 'AI-14: it runs the connection in the app''s container'
  Check ([IO.File]::ReadAllBytes($file)[0] -eq [byte][char]'{') 'AI-14: the file has no byte order mark'

  $file = New-Computer 'used'
  $word = 'Z' + [char]0x00FC + 'rich'
  $old = '{"preferences":{"theme":"dark","folders":["one"],"none":[],"off":false,"place":"' + $word + '"},"mcpServers":{"other":{"command":"npx","args":["-y","thing"],"env":{"A":"1"}}}}'
  Write-File $file $old
  $run = Connect
  $new = Read-Json $file
  Check ($run.Code -eq 0) "AI-14: connects beside other settings ($($run.Said))"
  Check ($new.preferences.theme -eq 'dark' -and $new.preferences.place -eq $word -and $new.preferences.off -eq $false) 'AI-14: other settings stay'
  $written = [IO.File]::ReadAllText($file) -replace '\s', ''
  Check ($written.Contains('"folders":["one"]') -and $written.Contains('"none":[]')) 'AI-14: lists of one and of none stay lists'
  Check ($new.mcpServers.other.command -eq 'npx' -and (@($new.mcpServers.other.args) -join ' ') -eq '-y thing' -and $new.mcpServers.other.env.A -eq '1') 'AI-14: other connections stay'
  $copies = Backups $file
  Check ($copies.Count -eq 1 -and [IO.File]::ReadAllText($copies[0].FullName) -ceq $old) 'AI-14: a copy of the old file is kept'
  $before = [IO.File]::ReadAllText($file)
  $run = Connect
  Check ($run.Code -eq 0 -and $run.Said -match 'already connected' -and [IO.File]::ReadAllText($file) -ceq $before -and (Backups $file).Count -eq 1) 'AI-14: running it again changes nothing'

  $file = New-Computer 'store'
  $private = Join-Path $env:LOCALAPPDATA 'Packages/Claude_abc/LocalCache/Roaming/Claude/claude_desktop_config.json'
  New-Item -ItemType Directory -Force -Path (Join-Path $env:LOCALAPPDATA 'Packages/Claude_abc') | Out-Null
  Write-File $file '{"mcpServers":{"other":{"command":"npx"}}}'
  $run = Connect
  Check ($run.Code -eq 0) "AI-14: connects a Microsoft Store app ($($run.Said))"
  foreach ($one in $file, $private) {
    $servers = (Read-Json $one).mcpServers
    Check ($servers.other.command -eq 'npx' -and $servers.'holiday-planner'.command -eq $docker) "AI-14: both connections are in $one"
  }
  Write-File $private '{"mine":true}'
  Write-File $file '{"theirs":true}'
  $run = Connect
  Check ((Read-Json $private).mine -and -not (Read-Json $private).theirs -and (Read-Json $file).theirs -and -not (Read-Json $file).mine) 'AI-14: each file keeps its own settings'

  foreach ($broken in '{"mcpServers": ', '[1, 2]', '{"mcpServers": "none"}') {
    $file = New-Computer ('broken' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Force -Path (Join-Path $env:LOCALAPPDATA 'Packages/Claude_abc') | Out-Null
    $private = Join-Path $env:LOCALAPPDATA 'Packages/Claude_abc/LocalCache/Roaming/Claude/claude_desktop_config.json'
    Write-File $file '{}'
    Write-File $private $broken
    $run = Connect
    Check ($run.Code -eq 1 -and $run.Said -match 'Nothing was changed' -and [IO.File]::ReadAllText($file) -ceq '{}' -and [IO.File]::ReadAllText($private) -ceq $broken) "AI-14: a file it cannot read is left as it was: $broken"
  }

  $file = New-Computer 'nodocker'
  $run = Connect (Join-Path $root 'not-installed')
  Check ($run.Code -eq 1 -and $run.Said -match 'Docker was not found' -and -not (Test-Path -LiteralPath $file)) 'AI-14: with no Docker, nothing is changed'

  foreach ($app in 'C:\Program Files\WindowsApps\Claude_1.0_x64__abc\app\Claude.exe', 'C:\Users\x\AppData\Local\AnthropicClaude\app-1.0\claude.exe') {
    $file = New-Computer ('open' + [Guid]::NewGuid().ToString('N'))
    $run = Connect $docker $app
    Check ($run.Code -eq 1 -and $run.Said -match 'still open' -and -not (Test-Path -LiteralPath $file)) "AI-14: with the app open, nothing is changed: $app"
  }
} finally {
  Remove-Item -LiteralPath $root -Recurse -Force
}

if ($script:failed) { Write-Host "$script:failed failed"; exit 1 }
Write-Host 'The connect script does what AI-14 says.'
exit 0
