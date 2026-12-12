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
    $lineEnding = if ($null -ne $config.serial.lineEnding) { [string]$config.serial.lineEnding } else { "`n" }
    $timestamp = [bool]$config.serial.timestamp
    $autoReconnect = if ($null -ne $config.serial.autoReconnect) { [bool]$config.serial.autoReconnect } else { $true }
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
        try {
            $serial.Open()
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
            Write-Host "`n==> serial disconnected; reconnecting in 1s"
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
    $speed = if ($flashConfig -and $flashConfig.adapterSpeed) { [int]$flashConfig.adapterSpeed } else { 100 }
    $verify = if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'verify') { [bool]$flashConfig.verify } else { $true }
    $resetAfterFlash = if ($flashConfig -and $flashConfig.PSObject.Properties.Name -contains 'resetAfterFlash') { [bool]$flashConfig.resetAfterFlash } else { $true }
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
        '-f', $config.openocdTarget,
        '-c', "transport select $transport",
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
