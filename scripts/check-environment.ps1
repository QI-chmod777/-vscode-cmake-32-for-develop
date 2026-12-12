param(
    [string]$ToolsRoot = $(if ($env:STM32_TOOLS_ROOT) { $env:STM32_TOOLS_ROOT } else { 'D:\vs code\tools' })
)

$ErrorActionPreference = 'Stop'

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
