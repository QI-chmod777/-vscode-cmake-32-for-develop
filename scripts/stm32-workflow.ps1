param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('build', 'flash', 'clean', 'serial')]
    [string]$Action,

    [Parameter(Mandatory = $true)]
    [string]$ProjectRoot
)

$ErrorActionPreference = 'Stop'

$toolsRoot = if ($env:STM32_TOOLS_ROOT) { $env:STM32_TOOLS_ROOT } else { 'D:\vs code\tools' }
$cmake = Join-Path $toolsRoot 'cmake\bin\cmake.exe'
$openocd = Join-Path $toolsRoot 'openocd\bin\openocd.exe'
$openocdScripts = Join-Path $toolsRoot 'openocd\openocd\scripts'

$config = [ordered]@{
    name          = Split-Path -Leaf $ProjectRoot
    buildPreset   = 'debug'
    openocdTarget = 'target/stm32f1x.cfg'
}

$configPath = Join-Path $ProjectRoot 'stm32.project.json'
if (Test-Path -LiteralPath $configPath) {
    $loaded = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
    foreach ($property in $loaded.PSObject.Properties) {
        $config[$property.Name] = $property.Value
    }
}

$buildDir = Join-Path $ProjectRoot ("build/" + $config.buildPreset)
$elf = Join-Path $buildDir ($config.name + '.elf')

function Assert-Tool([string]$Path, [string]$Name) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "$Name not found: $Path"
    }
}

function Invoke-Build {
    Assert-Tool $cmake 'CMake'
    Push-Location $ProjectRoot
    try {
        Write-Host "==> cmake --preset $($config.buildPreset)"
        & $cmake --preset $config.buildPreset
        if ($LASTEXITCODE -ne 0) { throw "CMake configure failed ($LASTEXITCODE)" }

        Write-Host "==> cmake --build --preset $($config.buildPreset)"
        & $cmake --build --preset $config.buildPreset --parallel
        if ($LASTEXITCODE -ne 0) { throw "CMake build failed ($LASTEXITCODE)" }
    }
    finally {
        Pop-Location
    }
}

function Invoke-Serial {
    if (-not $config.serial -or -not $config.serial.port) {
        throw 'No serial port configured; select one in the VS Code status bar'
    }
    $port = [string]$config.serial.port
    $baud = if ($config.serial.baudRate) { [int]$config.serial.baudRate } else { 115200 }
    Write-Host "==> serial $port @ $baud 8N1 (Ctrl+C to stop)"
    $serial = New-Object System.IO.Ports.SerialPort -ArgumentList @(
        $port,
        $baud,
        [System.IO.Ports.Parity]::None,
        8,
        [System.IO.Ports.StopBits]::One
    )
    $serial.ReadTimeout = 200
    try {
        $serial.Open()
        while ($true) {
            try {
                $data = $serial.ReadExisting()
                if ($data.Length -gt 0) {
                    [Console]::Out.Write($data)
                    [Console]::Out.Flush()
                }
            }
            catch [System.TimeoutException] {
            }
            Start-Sleep -Milliseconds 40
        }
    }
    finally {
        if ($serial.IsOpen) { $serial.Close() }
        $serial.Dispose()
    }
}

try {
    switch ($Action) {
        'build' {
            Invoke-Build
        }
        'clean' {
            if (-not (Test-Path -LiteralPath (Join-Path $buildDir 'CMakeCache.txt'))) {
                Write-Host 'No configured build directory; nothing to clean.'
                exit 0
            }
            Assert-Tool $cmake 'CMake'
            Push-Location $ProjectRoot
            try {
                Write-Host "==> cmake --build --preset $($config.buildPreset) --target clean"
                & $cmake --build --preset $config.buildPreset --target clean
                if ($LASTEXITCODE -ne 0) { throw "CMake clean failed ($LASTEXITCODE)" }
            }
            finally {
                Pop-Location
            }
        }
        'flash' {
            Invoke-Build
            Assert-Tool $openocd 'OpenOCD'
            if (-not (Test-Path -LiteralPath $elf)) {
                throw "ELF not found: $elf"
            }
            $elfForOpenocd = $elf -replace '\\', '/'
            $arguments = @(
                '-s', $openocdScripts,
                '-f', 'interface/cmsis-dap.cfg',
                '-f', $config.openocdTarget,
                '-c', 'transport select swd',
                '-c', 'adapter speed 100',
                '-c', 'reset_config srst_only srst_nogate connect_assert_srst',
                '-c', "program {$elfForOpenocd} verify reset exit"
            )
            Write-Host "==> openocd program $elf"
            & $openocd @arguments
            if ($LASTEXITCODE -ne 0) { throw "OpenOCD flash failed ($LASTEXITCODE)" }
        }
        'serial' {
            Invoke-Serial
        }
    }
    exit 0
}
catch {
    Write-Error $_
    exit 1
}
