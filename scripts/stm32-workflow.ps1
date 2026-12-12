param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('build', 'flash', 'clean', 'serial')]
    [string]$Action,

    [Parameter(Mandatory = $true)]
    [string]$ProjectRoot
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$OutputEncoding = [Console]::OutputEncoding

$toolsRoot = if ($env:STM32_TOOLS_ROOT) { $env:STM32_TOOLS_ROOT } else { 'D:\vs code\tools' }
$env:STM32_TOOLS_ROOT = $toolsRoot
$cmake = Join-Path $toolsRoot 'cmake\bin\cmake.exe'
$openocd = Join-Path $toolsRoot 'openocd\bin\openocd.exe'
$openocdScripts = Join-Path $toolsRoot 'openocd\openocd\scripts'

$config = [ordered]@{
    name          = Split-Path -Leaf $ProjectRoot
    buildPreset   = 'debug'
    openocdTarget = 'target/stm32f1x.cfg'
}

$configPath = Join-Path $ProjectRoot 'stm32.project.json'
$loaded = $null
if (Test-Path -LiteralPath $configPath) {
    $loaded = Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($property in $loaded.PSObject.Properties) {
        $config[$property.Name] = $property.Value
    }
}

if ($loaded -and -not ($loaded.PSObject.Properties.Name -contains 'name')) {
    $cmakeLists = Join-Path $ProjectRoot 'CMakeLists.txt'
    if (Test-Path -LiteralPath $cmakeLists) {
        $cmakeText = Get-Content -LiteralPath $cmakeLists -Raw -Encoding UTF8
        if ($cmakeText -match 'project\s*\(\s*([^\s\)]+)') {
            $config.name = $matches[1]
        }
    }
    if (-not $config.name) {
        throw 'stm32.project.json is missing name and CMakeLists.txt has no project() target'
    }
}

if (-not $config.openocdTarget -or $config.openocdTarget -eq '') {
    $config.openocdTarget = if ($config.device -match '^STM32F4') { 'target/stm32f4x.cfg' } else { 'target/stm32f1x.cfg' }
}
if ($config.device -match '^STM32F4' -and $config.openocdTarget -match 'stm32f1x') {
    throw "OpenOCD target $($config.openocdTarget) does not match device $($config.device)"
}

$buildDir = Join-Path $ProjectRoot ("build/" + $config.buildPreset)
$elf = Join-Path $buildDir ($config.name + '.elf')
if ($ProjectRoot.Length -gt 160 -or $buildDir.Length -gt 200) {
    throw "Project path is too long for CMake/Ninja: $ProjectRoot (build: $buildDir). Move the project to a shorter path."
}

function Assert-Tool([string]$Path, [string]$Name) {
    if (-not (Test-Path -LiteralPath $Path)) {
        throw "$Name not found: $Path"
    }
}

function ConvertTo-BoolConfig($Value, [bool]$Default) {
    if ($null -eq $Value) { return $Default }
    if ($Value -is [bool]) { return $Value }
    $text = ([string]$Value).Trim().ToLowerInvariant()
    if ($text -eq 'true') { return $true }
    if ($text -eq 'false') { return $false }
    throw "Expected boolean configuration value, got: $Value"
}

function Invoke-Build {
    Assert-Tool $cmake 'CMake'
    Assert-Tool (Join-Path $toolsRoot 'ninja\ninja.exe') 'Ninja'
    Assert-Tool (Join-Path $toolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe') 'ARM GCC'
    Assert-Tool (Join-Path $toolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-size.exe') 'ARM size'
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
    $lineEnding = if ($null -ne $config.serial.lineEnding) { [string]$config.serial.lineEnding } else { "`n" }
    $timestamp = [bool]$config.serial.timestamp
    $autoReconnect = if ($null -ne $config.serial.autoReconnect) {
        ConvertTo-BoolConfig $config.serial.autoReconnect $true
    } else { $true }
    $maxReconnectAttempts = if ($config.serial.maxReconnectAttempts) { [int]$config.serial.maxReconnectAttempts } else { 5 }
    $reconnectAttempts = 0
    $logFile = if ($config.serial.logFile) {
        $candidate = [string]$config.serial.logFile
        if ([System.IO.Path]::IsPathRooted($candidate)) { $candidate } else { Join-Path $ProjectRoot $candidate }
    } else { $null }

    Write-Host "==> serial $port @ $baud 8N1 (Ctrl+C to stop)"
    if ($logFile) {
        $logDir = Split-Path -Parent $logFile
        if ($logDir -and -not (Test-Path -LiteralPath $logDir)) {
            New-Item -ItemType Directory -Force $logDir | Out-Null
        }
        Write-Host "==> log: $logFile"
    }

    $inputBuffer = New-Object System.Text.StringBuilder
    $canReadKeys = $true

    while ($true) {
        $serial = New-Object System.IO.Ports.SerialPort -ArgumentList @(
            $port,
            $baud,
            [System.IO.Ports.Parity]::None,
            8,
            [System.IO.Ports.StopBits]::One
        )
        $serial.ReadTimeout = 200
        $serial.Encoding = New-Object System.Text.UTF8Encoding($false)
        try {
            $serial.Open()
            $reconnectAttempts = 0
            while ($true) {
                if ($canReadKeys) {
                    try {
                        while ([Console]::KeyAvailable) {
                            $key = [Console]::ReadKey($true)
                            if ($key.Key -eq 'Enter') {
                                $text = $inputBuffer.ToString() + $lineEnding
                                $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
                                $serial.Write($bytes, 0, $bytes.Length)
                                $inputBuffer.Clear() | Out-Null
                                [Console]::Out.Write('')
                            }
                            elseif ($key.Key -eq 'Backspace') {
                                if ($inputBuffer.Length -gt 0) {
                                    $inputBuffer.Length = $inputBuffer.Length - 1
                                    [Console]::Out.Write("`b `b")
                                }
                            }
                            else {
                                [void]$inputBuffer.Append($key.KeyChar)
                                [Console]::Out.Write($key.KeyChar)
                            }
                        }
                    }
                    catch {
                        $canReadKeys = $false
                    }
                }

                try {
                    $data = $serial.ReadExisting()
                    if ($data.Length -gt 0) {
                        if ($timestamp) {
                            [Console]::Out.Write("[$(Get-Date -Format 'HH:mm:ss.fff')] ")
                        }
                        [Console]::Out.Write($data)
                        [Console]::Out.Flush()
                        if ($logFile) {
                            [System.IO.File]::AppendAllText($logFile, $data, (New-Object System.Text.UTF8Encoding($false)))
                        }
                    }
                }
                catch [System.TimeoutException] {
                }
                Start-Sleep -Milliseconds 40
            }
        }
        catch {
            if (-not $autoReconnect) {
                throw
            }
            $reconnectAttempts++
            if ($reconnectAttempts -ge $maxReconnectAttempts) {
                throw "serial reconnect failed after $maxReconnectAttempts attempts: $($_.Exception.Message)"
            }
            Write-Host "`n==> serial disconnected; reconnecting in 1s ($reconnectAttempts/$maxReconnectAttempts)"
            Start-Sleep -Seconds 1
        }
        finally {
            if ($serial.IsOpen) { $serial.Close() }
            $serial.Dispose()
        }
    }
}

function Invoke-Flash {
    Assert-Tool $openocd 'OpenOCD'
    if (-not (Test-Path -LiteralPath $elf)) {
        throw "ELF not found: $elf"
    }

    $flashConfig = $config.flash
    $probe = if ($flashConfig -and $flashConfig.probe) { [string]$flashConfig.probe } else { 'cmsis-dap' }
    $interfaceConfig = if ($flashConfig -and $flashConfig.interfaceConfig) {
        [string]$flashConfig.interfaceConfig
    } else {
        switch ($probe) {
            'cmsis-dap' { 'interface/cmsis-dap.cfg' }
            'stlink' { 'interface/stlink.cfg' }
            'jlink' { 'interface/jlink.cfg' }
            default { throw "Unknown flash probe: $probe" }
        }
    }
    $transport = if ($flashConfig -and $flashConfig.interface) { [string]$flashConfig.interface } else { 'swd' }
    if ($transport -notin @('swd', 'jtag')) {
        throw "Unsupported transport: $transport"
    }
    $speed = 100
    if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'adapterSpeed') {
        $speed = [int]$flashConfig.adapterSpeed
        if ($speed -lt 1 -or $speed -gt 4000) {
            throw "adapterSpeed must be between 1 and 4000 kHz, got: $speed"
        }
    }
    $verify = if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'verify') {
        ConvertTo-BoolConfig $flashConfig.verify $true
    } else { $true }
    $resetAfterFlash = if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'resetAfterFlash') {
        ConvertTo-BoolConfig $flashConfig.resetAfterFlash $true
    } else { $true }
    $resetConfig = 'srst_only srst_nogate connect_assert_srst'
    if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'resetConfig') {
        $resetConfig = [string]$flashConfig.resetConfig
    }

    $elfForOpenocd = $elf -replace '\\', '/'
    $program = "program {$elfForOpenocd}"
    if ($verify) { $program += ' verify' }
    if ($resetAfterFlash) { $program += ' reset' }
    $program += ' exit'

    $arguments = @(
        '-s', $openocdScripts,
        '-f', $interfaceConfig,
        '-c', "transport select $transport",
        '-f', $config.openocdTarget,
        '-c', "adapter speed $speed"
    )
    if ($resetConfig) {
        $arguments += @('-c', "reset_config $resetConfig")
    }
    $arguments += @('-c', $program)

    Write-Host "==> openocd $probe / $transport / ${speed}kHz"
    Write-Host "==> $program"
    & $openocd @arguments
    if ($LASTEXITCODE -ne 0) { throw "OpenOCD flash failed ($LASTEXITCODE)" }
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
            Invoke-Flash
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
