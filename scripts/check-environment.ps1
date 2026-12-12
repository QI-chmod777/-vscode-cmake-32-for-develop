param(
    [string]$ToolsRoot = $env:STM32_TOOLS_ROOT
)

$ErrorActionPreference = 'Stop'
if (-not $ToolsRoot) {
    $cmakeCommand = Get-Command cmake.exe -ErrorAction SilentlyContinue
    if ($cmakeCommand) {
        $ToolsRoot = Split-Path (Split-Path (Split-Path $cmakeCommand.Source -Parent) -Parent) -Parent
    }
}
if (-not $ToolsRoot) {
    throw 'Toolchain not found; set STM32_TOOLS_ROOT or pass -ToolsRoot'
}

$checks = @(
    @{ Name = 'CMake'; Path = Join-Path $ToolsRoot 'cmake\bin\cmake.exe' },
    @{ Name = 'Ninja'; Path = Join-Path $ToolsRoot 'ninja\ninja.exe' },
    @{ Name = 'ARM GCC'; Path = Join-Path $ToolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe' },
    @{ Name = 'OpenOCD'; Path = Join-Path $ToolsRoot 'openocd\bin\openocd.exe' },
    @{ Name = 'Workflow script'; Path = Join-Path $ToolsRoot 'stm32-workflow\stm32-workflow.ps1' }
)

$failed = $false
foreach ($check in $checks) {
    if (Test-Path -LiteralPath $check.Path) {
        Write-Host "[OK]   $($check.Name): $($check.Path)"
    } else {
        Write-Host "[MISS] $($check.Name): $($check.Path)" -ForegroundColor Yellow
        $failed = $true
    }
}

if ($failed) {
    Write-Host ''
    Write-Host 'Fix missing paths or set STM32_TOOLS_ROOT.'
} else {
    Write-Host ''
    Write-Host 'Environment looks complete.'
}
