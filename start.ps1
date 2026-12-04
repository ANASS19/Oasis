$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$url = 'http://127.0.0.1:8765'
$venvPython = Join-Path $projectRoot '.venv\Scripts\python.exe'
$pythonCommand = if (Test-Path -LiteralPath $venvPython) { $venvPython } else { 'python' }

Write-Host 'Starting Oasis local assistant…' -ForegroundColor Green
Write-Host 'Keep this PowerShell window open while you use the app.' -ForegroundColor DarkGray
Write-Host "Workspace files: $projectRoot\workspace" -ForegroundColor DarkGray
Start-Process $url
& $pythonCommand (Join-Path $projectRoot 'server.py')
