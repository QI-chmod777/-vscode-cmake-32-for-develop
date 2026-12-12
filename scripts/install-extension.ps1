param(
    [string]$Profile = 'develop32',
    [string]$VsixPath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'packages\stm32-workflow-0.5.0.vsix'),
    [string]$ToolsRoot = $(if ($env:STM32_TOOLS_ROOT) { $env:STM32_TOOLS_ROOT } else { 'D:\vs code\tools' })
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $VsixPath)) {
    throw "VSIX not found: $VsixPath"
}

$code = Get-Command code.cmd -ErrorAction SilentlyContinue
if (-not $code) {
    $code = Get-Command code -ErrorAction SilentlyContinue
}
if (-not $code) {
    $candidates = @(
        'D:\vs code\Microsoft VS Code\bin\code.cmd',
        "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd"
    )
    $found = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $found) {
        throw 'VS Code code.cmd not found; add VS Code bin to PATH'
    }
    $code = Get-Command $found
}

Write-Host "Installing $VsixPath into profile $Profile"
& $code.Source --profile $Profile --install-extension $VsixPath --force
if ($LASTEXITCODE -ne 0) {
    throw "Extension installation failed ($LASTEXITCODE)"
}
$workflowSource = Join-Path (Split-Path $PSScriptRoot -Parent) 'scripts\stm32-workflow.ps1'
$workflowTargetDir = Join-Path $ToolsRoot 'stm32-workflow'
$workflowTarget = Join-Path $workflowTargetDir 'stm32-workflow.ps1'
if (Test-Path -LiteralPath $workflowSource) {
    New-Item -ItemType Directory -Force $workflowTargetDir | Out-Null
    Copy-Item -LiteralPath $workflowSource -Destination $workflowTarget -Force
    Write-Host "Workflow script installed: $workflowTarget"
}
Write-Host 'STM32 Workflow installed.'
