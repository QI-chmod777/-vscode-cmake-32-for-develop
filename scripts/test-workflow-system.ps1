param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$env:STM32_TOOLS_ROOT = if ($env:STM32_TOOLS_ROOT) { $env:STM32_TOOLS_ROOT } else { 'D:\vs code\tools' }
$workflow = Join-Path $repo 'scripts\stm32-workflow.ps1'
$examples = @(
    '01_F103VE_LED',
    '02_F103C8_LED',
    '03_F103VE_UART',
    '04_F103VE_CAN',
    'MultiBoard\MainController',
    'MultiBoard\SubController'
)

$testFiles = Get-ChildItem (Join-Path $repo 'extension\test') -Filter '*.test.js' | ForEach-Object { $_.FullName }
& node --test @testFiles
if ($LASTEXITCODE -ne 0) {
    throw "Node regression tests failed ($LASTEXITCODE)"
}

if (-not $SkipBuild) {
    foreach ($relative in $examples) {
        $project = Join-Path (Join-Path $repo 'examples') $relative
        Write-Host "==> build $relative"
        & powershell -NoProfile -ExecutionPolicy Bypass -File $workflow -Action build -ProjectRoot $project
        if ($LASTEXITCODE -ne 0) {
            throw "Example build failed: $relative ($LASTEXITCODE)"
        }
    }
}

Write-Host 'STM32 workflow system checks passed.'
