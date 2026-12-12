# Copy this file to a local file and adjust paths.
$env:STM32_TOOLS_ROOT = 'D:\vs code\tools'
$env:STM32_WORKFLOW_SCRIPT = Join-Path $env:STM32_TOOLS_ROOT 'stm32-workflow\stm32-workflow.ps1'

$env:Path = @(
    (Join-Path $env:STM32_TOOLS_ROOT 'cmake\bin'),
    (Join-Path $env:STM32_TOOLS_ROOT 'ninja'),
    (Join-Path $env:STM32_TOOLS_ROOT 'gcc-arm-none-eabi\bin'),
    (Join-Path $env:STM32_TOOLS_ROOT 'openocd\bin'),
    $env:Path
) -join ';'
