param(
    [string]$Version = '0.8.1'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$source = Join-Path $repo 'extension'
$stage = Join-Path $repo 'build\vsix-stage'
$output = Join-Path $repo "packages\stm32-workflow-$Version.vsix"

if (Test-Path $stage) {
    Remove-Item $stage -Recurse -Force
}
$extensionStage = Join-Path $stage 'extension'
New-Item -ItemType Directory -Force $extensionStage | Out-Null

foreach ($name in @('package.json', 'extension.js', 'extension.vsixmanifest', '[Content_Types].xml', 'README.md')) {
    $file = Join-Path $source $name
    if (Test-Path -LiteralPath $file) {
        Copy-Item -LiteralPath $file -Destination (Join-Path $extensionStage $name) -Force
    }
}
Copy-Item -LiteralPath (Join-Path $source 'lib') -Destination (Join-Path $extensionStage 'lib') -Recurse -Force
New-Item -ItemType Directory -Force (Join-Path $extensionStage 'scripts') | Out-Null
Copy-Item -LiteralPath (Join-Path $repo 'scripts\stm32-workflow.ps1') -Destination (Join-Path $extensionStage 'scripts\stm32-workflow.ps1') -Force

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
