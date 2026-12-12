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
    @{ Name = 'CMake'; Path = Join-Path $ToolsRoot 'cmake\bin\cmake.exe'; VersionArgs = @('--version'); VersionPattern = 'cmake version' },
    @{ Name = 'Ninja'; Path = Join-Path $ToolsRoot 'ninja\ninja.exe'; VersionArgs = @('--version'); VersionPattern = '^\d+\.\d+' },
    @{ Name = 'ARM GCC'; Path = Join-Path $ToolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe'; VersionArgs = @('--version'); VersionPattern = 'arm-none-eabi-gcc' },
    @{ Name = 'ARM GDB'; Path = Join-Path $ToolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gdb.exe'; VersionArgs = @('--version'); VersionPattern = 'GNU gdb' },
    @{ Name = 'ARM size'; Path = Join-Path $ToolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-size.exe'; VersionArgs = @('--version'); VersionPattern = 'GNU size' },
    @{ Name = 'OpenOCD'; Path = Join-Path $ToolsRoot 'openocd\bin\openocd.exe'; VersionArgs = @('--version'); VersionPattern = 'Open On-Chip Debugger' },
    @{ Name = 'OpenOCD scripts'; Path = Join-Path $ToolsRoot 'openocd\openocd\scripts'; Kind = 'dir' },
    @{ Name = 'Workflow script'; Path = Join-Path $ToolsRoot 'stm32-workflow\stm32-workflow.ps1' }
)

$failed = $false
foreach ($check in $checks) {
    if (-not (Test-Path -LiteralPath $check.Path)) {
        Write-Host "[MISS] $($check.Name): $($check.Path)" -ForegroundColor Yellow
        $failed = $true
        continue
    }
    if ($check.Kind -eq 'dir' -or -not $check.VersionArgs) {
        Write-Host "[OK]   $($check.Name): $($check.Path)"
        continue
    }
    try {
        $previousErrorAction = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        $output = & $check.Path @($check.VersionArgs) 2>&1
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = $previousErrorAction
        $version = ($output | Select-Object -First 1)
        $outputText = $output -join "`n"
        $versionMatches = $false
        if ($check.VersionPattern) {
            $versionMatches = $outputText -match $check.VersionPattern
        }
        if ($exitCode -ne 0 -and -not $versionMatches) {
            throw "exit $exitCode"
        }
        Write-Host "[OK]   $($check.Name): $($check.Path) ($version)"
    }
    catch {
        Write-Host "[INVALID] $($check.Name): $($check.Path) ($($_.Exception.Message))" -ForegroundColor Yellow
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
