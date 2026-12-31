# Adds the holiday planner to the Claude desktop app's settings file (specs/0007, AI-14).
# Run it by double-clicking connect-claude.cmd. Runs on the PowerShell that comes with Windows.
# The parameters are for test.ps1.
param(
  [string]$Docker,
  [string[]]$Running = @(Get-Process -Name claude -ErrorAction SilentlyContinue | ForEach-Object { $_.Path })
)
$ErrorActionPreference = 'Stop'
$name = 'holiday-planner'
$container = 'holiday-planner-app-1'

function Stop-Unchanged($why) {
  Write-Host $why
  Write-Host 'Nothing was changed.'
  exit 1
}

# The desktop app, not the Claude Code command, which is also called claude.
if ($Running | Where-Object { $_ -match '[\\/](WindowsApps[\\/]Claude_|AnthropicClaude[\\/])' }) {
  Stop-Unchanged 'Claude is still open. Right click its icon by the clock, choose Quit, then run this again.'
}

if (-not $Docker) {
  if ($env:ProgramFiles) {
    $usual = Join-Path $env:ProgramFiles 'Docker\Docker\resources\bin\docker.exe'
    if (Test-Path -LiteralPath $usual) { $Docker = $usual }
  }
  if (-not $Docker) {
    $found = @(Get-Command docker.exe -CommandType Application -ErrorAction SilentlyContinue)
    if ($found) { $Docker = $found[0].Source }
  }
}
if (-not $Docker -or -not (Test-Path -LiteralPath $Docker)) {
  Stop-Unchanged 'Docker was not found. Install Docker Desktop, start the planner, then run this again.'
}
$arguments = @('exec', '-i', $container, 'node', 'src/mcp/main.ts')

# The usual settings file, and the private one of an app installed as a Microsoft Store package.
$usualFile = Join-Path (Join-Path $env:APPDATA 'Claude') 'claude_desktop_config.json'
$files = @($usualFile)
$packages = Join-Path $env:LOCALAPPDATA 'Packages'
if (Test-Path -LiteralPath $packages) {
  foreach ($package in Get-ChildItem -LiteralPath $packages -Directory -Filter 'Claude_*') {
    $files += Join-Path $package.FullName 'LocalCache\Roaming\Claude\claude_desktop_config.json'
  }
}

function Test-Object($value) { $value -is [System.Management.Automation.PSCustomObject] }

# Read every file before writing any, so one that cannot be read leaves all as they were.
$changes = @()
foreach ($file in $files) {
  # Until it has its own file, a packaged app reads the usual one, so start from that.
  $source = $file
  if (-not (Test-Path -LiteralPath $source)) { $source = $usualFile }
  $settings = New-Object psobject
  if (Test-Path -LiteralPath $source) {
    try {
      $text = [IO.File]::ReadAllText($source)
      if ($text.Trim()) { $settings = $text | ConvertFrom-Json }
    } catch {
      Stop-Unchanged "Could not read $source as settings: $($_.Exception.Message)"
    }
  }
  if (-not (Test-Object $settings)) { Stop-Unchanged "Could not read $source as settings." }
  if ($null -eq $settings.mcpServers) {
    $settings | Add-Member -NotePropertyName mcpServers -NotePropertyValue (New-Object psobject) -Force
  }
  if (-not (Test-Object $settings.mcpServers)) { Stop-Unchanged "Could not read the connections in $source." }

  $now = $settings.mcpServers.$name
  if ((Test-Path -LiteralPath $file) -and $now -and $now.command -eq $Docker -and (@($now.args) -join ' ') -eq ($arguments -join ' ')) {
    continue
  }
  $entry = New-Object psobject -Property @{ command = $Docker; args = $arguments }
  $settings.mcpServers | Add-Member -NotePropertyName $name -NotePropertyValue $entry -Force
  $changes += @{ File = $file; Json = (ConvertTo-Json -InputObject $settings -Depth 100) }
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($change in $changes) {
  $file = $change.File
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $file) | Out-Null
  if (Test-Path -LiteralPath $file) {
    $copy = Join-Path (Split-Path -Parent $file) "claude_desktop_config.backup-$stamp.json"
    Copy-Item -LiteralPath $file -Destination $copy
    Write-Host "Kept a copy of your settings: $copy"
  }
  # Without a byte order mark, which the app cannot read.
  [IO.File]::WriteAllText($file, $change.Json, (New-Object System.Text.UTF8Encoding $false))
  Write-Host "Added the holiday planner to $file"
}
if (-not $changes) { Write-Host 'Claude is already connected to the holiday planner.' }

$ErrorActionPreference = 'Continue'
$up = try { & $Docker inspect -f '{{.State.Running}}' $container 2>$null } catch { '' }
if ("$up".Trim() -ne 'true') {
  Write-Host ''
  Write-Host 'The planner is not running just now. Start Docker Desktop and run "docker compose up -d" in this folder.'
}
Write-Host ''
Write-Host 'Now open Claude and ask: What trips do I have in the holiday planner?'
exit 0
