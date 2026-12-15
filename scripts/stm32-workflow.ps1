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

$defaultToolsRoot = 'D:\vs code\tools'
$toolsRoot = $env:STM32_TOOLS_ROOT
if (-not $toolsRoot) {
    $cmakeCommand = Get-Command cmake.exe -ErrorAction SilentlyContinue
    if ($cmakeCommand) {
        $candidate = Split-Path (Split-Path (Split-Path $cmakeCommand.Source -Parent) -Parent) -Parent
        if ((Test-Path -LiteralPath (Join-Path $candidate 'ninja\ninja.exe')) -and
            (Test-Path -LiteralPath (Join-Path $candidate 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe'))) {
            $toolsRoot = $candidate
        }
    }
}
if (-not $toolsRoot -and
    (Test-Path -LiteralPath (Join-Path $defaultToolsRoot 'cmake\bin\cmake.exe')) -and
    (Test-Path -LiteralPath (Join-Path $defaultToolsRoot 'ninja\ninja.exe')) -and
    (Test-Path -LiteralPath (Join-Path $defaultToolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe'))) {
    $toolsRoot = $defaultToolsRoot
}
if (-not $toolsRoot) {
    throw "Toolchain root not found; set STM32_TOOLS_ROOT, add CMake/Ninja/ARM GCC to PATH, or install the tools to $defaultToolsRoot"
}
$env:STM32_TOOLS_ROOT = $toolsRoot
$env:Path = @(
    (Join-Path $toolsRoot 'cmake\bin'),
    (Join-Path $toolsRoot 'ninja'),
    (Join-Path $toolsRoot 'gcc-arm-none-eabi\bin'),
    $env:Path
) -join ';'
$cmake = Join-Path $toolsRoot 'cmake\bin\cmake.exe'
$openocd = Join-Path $toolsRoot 'openocd\bin\openocd.exe'
$openocdScripts = Join-Path $toolsRoot 'openocd\openocd\scripts'

$config = [ordered]@{
    name          = Split-Path -Leaf $ProjectRoot
    buildPreset   = 'debug'
    openocdTarget = ''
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

function Get-BuildContext {
    $preset = [string]$config.buildPreset
    $mode = if ($config.buildDirectoryMode) { ([string]$config.buildDirectoryMode).ToLowerInvariant() } else { 'auto' }
    $external = $false
    if ($mode -eq 'external') {
        $external = $true
    }
    elseif ($mode -eq 'auto') {
        $threshold = if ($config.externalBuildPathThreshold) { [int]$config.externalBuildPathThreshold } else { 120 }
        $external = ([System.IO.Path]::GetFullPath($ProjectRoot).Length -gt $threshold)
    }
    if ($external) {
        $externalRoot = [string]$config.externalBuildRoot
        if (-not $externalRoot) {
            $externalRoot = if ($env:LOCALAPPDATA) { Join-Path $env:LOCALAPPDATA 'STM32Build' } else { Join-Path ([System.IO.Path]::GetTempPath()) 'STM32Build' }
        }
        $targetKey = if ($config.bsp) { [string]$config.bsp } else { [string]$config.device }
        $key = [System.IO.Path]::GetFullPath($ProjectRoot).ToLowerInvariant() + '|' + $targetKey.ToUpperInvariant()
        $sha1 = [System.Security.Cryptography.SHA1]::Create()
        try {
            $hashBytes = $sha1.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($key))
        }
        finally {
            $sha1.Dispose()
        }
        $hash = -join ($hashBytes[0..3] | ForEach-Object { $_.ToString('x2') })
        $directory = Join-Path (Join-Path $externalRoot $hash) $preset
    }
    elseif ($config.bsp) {
        $directory = Join-Path (Join-Path (Join-Path $ProjectRoot 'build') ([string]$config.bsp)) $preset
    }
    else {
        $directory = Join-Path $ProjectRoot ("build/" + $preset)
    }
    return [pscustomobject]@{
        directory = $directory
        elf       = Join-Path $directory ($config.name + '.elf')
        external  = $external
    }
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

function Assert-BuildPath([object]$Build) {
    if ($Build.directory.Length -gt 200) {
        throw "Build directory path is too long for CMake/Ninja: $($Build.directory). Use buildDirectoryMode=external with a short externalBuildRoot."
    }
}

function Test-DeviceMatch([string]$Device, [string]$Target) {
    $deviceValue = ([string]$Device).Trim().ToUpperInvariant()
    $targetValue = ([string]$Target).Trim().ToUpperInvariant()
    if (-not $deviceValue -or -not $targetValue) { return $false }
    if ($deviceValue -eq $targetValue) { return $true }
    if (-not $deviceValue.StartsWith($targetValue)) { return $false }
    return $deviceValue.Substring($targetValue.Length) -match '^[A-Z]\d(TR)?$'
}

function Assert-Bsp {
    $hasBspDir = Test-Path -LiteralPath (Join-Path $ProjectRoot 'BSP') -PathType Container
    if (-not $config.bsp) {
        if ($hasBspDir) {
            throw "BSP directory exists but stm32.project.json has no bsp field: $(Join-Path $ProjectRoot 'BSP')"
        }
        return
    }
    $bspId = [string]$config.bsp
    if ($bspId -notmatch '^[A-Za-z0-9_-]+$') {
        throw "Invalid BSP id: $bspId"
    }
    $bspDir = Join-Path (Join-Path $ProjectRoot 'BSP') $bspId
    $descriptor = Join-Path $bspDir 'bsp.json'
    if (-not (Test-Path -LiteralPath $descriptor)) {
        throw "BSP descriptor not found: $descriptor"
    }
    $bsp = Get-Content -LiteralPath $descriptor -Raw -Encoding UTF8 | ConvertFrom-Json
    if ([string]$bsp.id -notmatch '^[A-Za-z0-9_-]+$') {
        throw "Invalid BSP descriptor id: $($bsp.id)"
    }
    if ([string]$bsp.id -ne $bspId) {
        throw "BSP id ($($bsp.id)) does not match directory ($bspId)"
    }
    if ($config.device -and -not (Test-DeviceMatch $config.device $bsp.id)) {
        throw "Configured device $($config.device) does not match BSP $($bsp.id)"
    }
    if ($config.openocdTarget -and $bsp.openocd -and $bsp.openocd.target -and
        ([string]$config.openocdTarget).ToLowerInvariant() -ne ([string]$bsp.openocd.target).ToLowerInvariant()) {
        throw "Configured openocdTarget $($config.openocdTarget) does not match BSP $($bsp.id) openocd.target $($bsp.openocd.target)"
    }
    if (-not $bsp.memory -or [int64]$bsp.memory.flash -le 0 -or [int64]$bsp.memory.ram -le 0) {
        throw "BSP memory.flash/memory.ram must be positive: $bspId"
    }
    if (-not $bsp.openocd -or -not $bsp.openocd.target) {
        throw "BSP openocd.target is missing: $bspId"
    }
    $bspCmake = Join-Path $bspDir 'bsp.cmake'
    if (-not (Test-Path -LiteralPath $bspCmake)) {
        throw "BSP cmake file not found: $bspCmake"
    }
    $cmakeText = Get-Content -LiteralPath $bspCmake -Raw -Encoding UTF8
    foreach ($variable in @('BSP_MCU_FLAGS', 'BSP_SOURCES', 'BSP_INCLUDE_DIRS', 'BSP_DEFINITIONS', 'BSP_LINKER_SCRIPT')) {
        if ($cmakeText -notmatch "\b${variable}\b") {
            throw "BSP cmake is missing ${variable}: $bspCmake"
        }
    }
}

function Get-OpenOcdTarget {
    $target = [string]$config.openocdTarget
    if (-not $target) {
        if ($config.device -match '^STM32F1') {
            $target = 'target/stm32f1x.cfg'
        }
        elseif ($config.device -match '^STM32F4') {
            $target = 'target/stm32f4x.cfg'
        }
        else {
            throw "No OpenOCD target configured for device '$($config.device)'; add openocdTarget to stm32.project.json"
        }
    }
    if ($config.device -match '^STM32F1' -and $target -match 'stm32f4x') {
        throw "OpenOCD target $target does not match device $($config.device)"
    }
    if ($config.device -match '^STM32F4' -and $target -match 'stm32f1x') {
        throw "OpenOCD target $target does not match device $($config.device)"
    }
    return $target
}

$script:buildErrorCount = 0
$script:buildWarningCount = 0

function Write-BuildLogLine {
    param([object]$Line)

    $text = [string]$Line
    if ($text -match '(?i)^\s*CMake Error\b' -or $text -match '(?i)\b(?:fatal )?error:') {
        $script:buildErrorCount++
        Write-Host ('{0} ({1})' -f $text, $script:buildErrorCount) -ForegroundColor Red
    }
    elseif ($text -match '(?i)^\s*CMake Warning\b' -or $text -match '(?i)\bwarning:') {
        $script:buildWarningCount++
        Write-Host ('{0} ({1})' -f $text, $script:buildWarningCount) -ForegroundColor Yellow
    }
    elseif ($text -match '(?i)^\s*(FAILED:|ninja: build stopped)') {
        Write-Host $text -ForegroundColor Red
    }
    else {
        Write-Host $text
    }
}

function Write-BuildSummary([bool]$Succeeded, [string]$ElfPath) {
    $resultColor = if ($Succeeded) { 'Green' } else { 'Red' }
    Write-Host ''
    $displayPath = $ElfPath.Replace('/', '\')
    $rootPrefix = $ProjectRoot.TrimEnd([char[]]@('\', '/')) + '\'
    if ($displayPath.StartsWith($rootPrefix, [System.StringComparison]::OrdinalIgnoreCase)) {
        $displayPath = $displayPath.Substring($rootPrefix.Length)
    }
    Write-Host ('"{0}" - {1} Error(s), {2} Warning(s).' -f $displayPath, $script:buildErrorCount, $script:buildWarningCount) -ForegroundColor $resultColor
}

function Invoke-Build {
    Assert-Bsp
    $build = Get-BuildContext
    $buildDir = $build.directory
    Assert-BuildPath $build
    if ($config.device -and $config.device -notmatch '^STM32F[14]') {
        throw "Unsupported target '$($config.device)'; only STM32F1/STM32F4 BSPs are available in this version"
    }
    Assert-Tool $cmake 'CMake'
    Assert-Tool (Join-Path $toolsRoot 'ninja\ninja.exe') 'Ninja'
    Assert-Tool (Join-Path $toolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe') 'ARM GCC'
    Assert-Tool (Join-Path $toolsRoot 'gcc-arm-none-eabi\bin\arm-none-eabi-size.exe') 'ARM size'
    $script:buildErrorCount = 0
    $script:buildWarningCount = 0
    $buildSucceeded = $false
    $previousErrorAction = $ErrorActionPreference
    Push-Location $ProjectRoot
    try {
        $configureArgs = @('--preset', $config.buildPreset, '-B', $buildDir)
        if ($config.bsp) { $configureArgs += "-DBSP_ID=$($config.bsp)" }
        Write-Host "==> cmake $($configureArgs -join ' ')"
        $ErrorActionPreference = 'Continue'
        & $cmake @configureArgs 2>&1 | ForEach-Object { Write-BuildLogLine $_ }
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = $previousErrorAction
        if ($exitCode -ne 0) { throw "CMake configure failed ($exitCode)" }

        Write-Host "==> cmake --build $buildDir"
        $ErrorActionPreference = 'Continue'
        & $cmake --build $buildDir --parallel 2>&1 | ForEach-Object { Write-BuildLogLine $_ }
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = $previousErrorAction
        if ($exitCode -ne 0) { throw "CMake build failed ($exitCode)" }
        $buildSucceeded = $true
    }
    finally {
        $ErrorActionPreference = $previousErrorAction
        Pop-Location
        Write-BuildSummary $buildSucceeded $build.elf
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
    $build = Get-BuildContext
    $elf = $build.elf
    Assert-Tool $openocd 'OpenOCD'
    if (-not (Test-Path -LiteralPath $elf)) {
        throw "ELF not found: $elf"
    }
    $openocdTarget = Get-OpenOcdTarget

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
    Assert-Tool $openocdScripts 'OpenOCD scripts directory'
    foreach ($configFile in @($interfaceConfig, $openocdTarget)) {
        $configFilePath = if ([System.IO.Path]::IsPathRooted($configFile)) {
            $configFile
        } else {
            Join-Path $openocdScripts $configFile
        }
        if (-not (Test-Path -LiteralPath $configFilePath -PathType Leaf)) {
            throw "OpenOCD config file not found: $configFilePath"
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
        '-f', $openocdTarget,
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
            Assert-Bsp
            $build = Get-BuildContext
            $buildDir = $build.directory
            if (-not (Test-Path -LiteralPath (Join-Path $buildDir 'CMakeCache.txt'))) {
                Write-Host 'No configured build directory; nothing to clean.'
                exit 0
            }
            Assert-Tool $cmake 'CMake'
            Push-Location $ProjectRoot
            try {
                Write-Host "==> cmake --build $buildDir --target clean"
                & $cmake --build $buildDir --target clean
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
    if ($_.Exception.Message -notmatch '^CMake (configure|build) failed') {
        Write-Error $_
    }
    exit 1
}
