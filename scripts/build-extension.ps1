param(
    [string]$Version = '0.5.0'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$source = Join-Path $repo 'extension'
$stage = Join-Path $repo 'build\vsix-stage'
$output = Join-Path $repo "packages\stm32-workflow-$Version.vsix"

if (Test-Path $stage) {
    Remove-Item $stage -Recurse -Force
}
New-Item -ItemType Directory -Force (Join-Path $stage 'extension') | Out-Null
Copy-Item -LiteralPath (Join-Path $source 'package.json') -Destination (Join-Path $stage 'extension\package.json') -Force
Copy-Item -LiteralPath (Join-Path $source 'extension.js') -Destination (Join-Path $stage 'extension\extension.js') -Force
Copy-Item -LiteralPath (Join-Path $source 'extension.vsixmanifest') -Destination (Join-Path $stage 'extension.vsixmanifest') -Force
Copy-Item -LiteralPath (Join-Path $source '[Content_Types].xml') -Destination (Join-Path $stage '[Content_Types].xml') -Force

$zip = Join-Path $repo 'build\stm32-workflow.zip'
if (Test-Path $zip) {
    Remove-Item $zip -Force
}
Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
New-Item -ItemType Directory -Force (Split-Path $output -Parent) | Out-Null
Copy-Item -LiteralPath $zip -Destination $output -Force
Remove-Item $zip -Force
Remove-Item $stage -Recurse -Force
Write-Host "Built $output"
