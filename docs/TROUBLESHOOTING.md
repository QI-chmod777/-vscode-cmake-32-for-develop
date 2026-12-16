# 常见问题与排错

## VS Code 启动后没有窗口，退出码 0 或 0x80000003

常见原因是 VS Code 安装目录处于 Windows Low 完整性级别，Electron 子进程被限制。

检查：

```powershell
icacls "D:\vs code\Microsoft VS Code"
```

应看到：

```text
Mandatory Label\Medium Mandatory Level
```

修复：

```powershell
icacls "D:\vs code\Microsoft VS Code" /setintegritylevel "(OI)(CI)M"
```

不要长期使用 `--no-sandbox`；这不是根因修复。

## CMake 无法创建临时文件

如果报：

```text
Cannot create temporary file in C:\Users\...\AppData\Local\Temp: Permission denied
```

把当前终端临时目录改到可写目录：

```powershell
$env:TMP = 'D:\vs code\tools\tmp'
$env:TEMP = $env:TMP
New-Item -ItemType Directory -Force $env:TMP | Out-Null
```

VS Code 扩展启动的终端也会继承宿主环境；如果长期出现，检查系统 TEMP 权限或把 VS Code 放到 Medium 完整性目录。

## Ninja 报 EPERM

如果 Ninja 在受限沙箱里无法创建子进程，报 `EPERM`，通常是终端沙箱限制，不是工具链损坏。用普通 PowerShell 或 VS Code 终端重新运行。

## 中文路径下 HEX/BIN 生成失败

旧版工程把 objcopy 命令写成了带反斜杠的相对路径，中文/空格路径会被错误解析。

当前 `CMakeLists.txt` 使用：

```cmake
WORKING_DIRECTORY $<TARGET_FILE_DIR:${PROJECT_NAME}>
COMMAND ${CMAKE_OBJCOPY} -O ihex $<TARGET_FILE_NAME:${PROJECT_NAME}> ...
```

如果仍失败，检查路径是否包含中文，并确认使用最新模板。

## OpenOCD: unable to find a matching CMSIS-DAP device

1. 确认 DAPLink 已插入，设备管理器能看到 CMSIS-DAP
2. 确认没有被其他调试器/IDE 占用
3. 试：

```powershell
openocd -f interface/cmsis-dap.cfg -f target/stm32f1x.cfg
```

如果 CMSIS-DAP v2 显示未知设备，可能需要用 Zadig 安装 WinUSB 驱动；CMSIS-DAP v1（HID）一般免驱。

## OpenOCD: Error connecting DP / cannot read IDR

优先检查：

- 目标板是否供电
- SWDIO、SWCLK、GND 是否连接
- **NRST 是否接到目标板**

本板没有 NRST 时可能表现为 `cannot read IDR` 或 `timed out while waiting for target halted`。成功配置：

```text
reset_config srst_only srst_nogate connect_assert_srst
```

## 烧录后串口没有输出

- 确认串口工具没有抢占端口
- 确认固件确实运行（LED/调试器）
- 检查波特率：本工程示例为 `115200 8N1`
- 打开串口后先等待 1 秒再读取；串口打开与 MCU 复位存在竞态

## 状态栏没有 Serial 按钮

1. 确认安装的是 `local.stm32-workflow@0.8.11`
2. 重新加载 VS Code 窗口：`Developer: Reload Window`
3. 确认工作区根目录有 `stm32.project.json` 或 `CMakeLists.txt`

## 串口列表为空

检查：

```powershell
[System.IO.Ports.SerialPort]::GetPortNames()
```

如果为空，检查 USB 转串口驱动；CH340 通常显示为 `USB-SERIAL CH340 (COMx)`。

## 串口被占用

同一时刻只能有一个程序打开串口。关闭其他串口助手、Arduino Serial Monitor、PlatformIO Monitor 等再试。

## 终端提示 `&` 不是内部或外部命令

VS Code 默认终端可能是 `cmd.exe`，而工作流命令使用 PowerShell 语法。扩展已经显式使用 `powershell.exe`；如果手动运行，请在 PowerShell 终端执行。
