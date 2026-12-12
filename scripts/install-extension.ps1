param(
    [string]$Profile = 'develop32',
    [string]$VsixPath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'packages\stm32-workflow-0.3.1.vsix')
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
Write-Host 'STM32 Workflow installed.'
