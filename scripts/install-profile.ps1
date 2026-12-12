param(
    [Parameter(Mandatory = $true)]
    [string]$ProfilePath
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$source = Join-Path $repo 'profiles\develop32\settings.json'
$target = Join-Path $ProfilePath 'settings.json'

if (-not (Test-Path -LiteralPath $ProfilePath)) {
    throw "Profile path not found: $ProfilePath"
}
if (-not (Test-Path -LiteralPath $source)) {
    throw "Settings template not found: $source"
}

if (Test-Path -LiteralPath $target) {
    $backup = "$target.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
    Copy-Item -LiteralPath $target -Destination $backup -Force
    Write-Host "Backup: $backup"
}
Copy-Item -LiteralPath $source -Destination $target -Force
Write-Host "Profile settings copied to $target"
Write-Host 'Review and replace D:/vs code/tools with your local toolchain path.'
