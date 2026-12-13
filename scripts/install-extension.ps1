param(
    [Alias('Profile')]
    [string]$VsCodeProfile = 'develop32',
    [string]$VsixPath,
    [string]$ToolsRoot = $env:STM32_TOOLS_ROOT
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent

if (-not $VsixPath) {
    $package = Get-Content -LiteralPath (Join-Path $repo 'extension\package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    $VsixPath = Join-Path $repo "packages\stm32-workflow-$($package.version).vsix"
}
if (-not (Test-Path -LiteralPath $VsixPath)) {
    throw "VSIX not found: $VsixPath"
}

$code = Get-Command code.cmd -ErrorAction SilentlyContinue
if (-not $code) {
    $code = Get-Command code -ErrorAction SilentlyContinue
}
if (-not $code) {
    $candidates = @(
        "$env:LOCALAPPDATA\Programs\Microsoft VS Code\bin\code.cmd"
    )
    $found = $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if (-not $found) {
        throw 'VS Code code.cmd not found; add VS Code bin to PATH'
    }
    $code = Get-Command $found
}

Write-Host "Installing $VsixPath into profile $VsCodeProfile"
& $code.Source --profile $VsCodeProfile --install-extension $VsixPath --force
if ($LASTEXITCODE -ne 0) {
    throw "Extension installation failed ($LASTEXITCODE)"
}
if ($ToolsRoot) {
    $workflowSource = Join-Path $repo 'scripts\stm32-workflow.ps1'
    $workflowTargetDir = Join-Path $ToolsRoot 'stm32-workflow'
    $workflowTarget = Join-Path $workflowTargetDir 'stm32-workflow.ps1'
    if (Test-Path -LiteralPath $workflowSource) {
        New-Item -ItemType Directory -Force $workflowTargetDir | Out-Null
        Copy-Item -LiteralPath $workflowSource -Destination $workflowTarget -Force
        Write-Host "Workflow script installed: $workflowTarget"
    }
} else {
    Write-Host 'STM32_TOOLS_ROOT not set; skipped installing the workflow script into the tools directory.'
}
Write-Host 'STM32 Workflow installed.'
