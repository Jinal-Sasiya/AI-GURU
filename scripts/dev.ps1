$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$devScript = Join-Path $PSScriptRoot "dev.mjs"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($nodeCmd) {
    $nodeExe = $nodeCmd.Source
} elseif (Test-Path "C:\Program Files\nodejs\node.exe") {
    $nodeExe = "C:\Program Files\nodejs\node.exe"
} else {
    Write-Error "Node.js was not found. Please install Node.js and ensure 'node' is on your PATH."
    exit 1
}

Push-Location $repoRoot
try {
    & $nodeExe $devScript
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
