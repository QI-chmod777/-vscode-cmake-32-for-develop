# STM32 VS Code 配置教程

本文以 `STM32F103VET6 + DAPLink + CMake/Ninja + arm-none-eabi-gcc + OpenOCD` 为完整示例。其他 Cortex-M 芯片可以复用工作流，但必须替换芯片相关的启动文件、链接脚本、宏和烧录配置。

## 1. 工具链

### 1.1 推荐目录

```text
D:\vs code\tools\
├─ cmake\
│  └─ bin\cmake.exe
├─ ninja\
│  └─ ninja.exe
├─ gcc-arm-none-eabi\
│  └─ bin\arm-none-eabi-gcc.exe
├─ openocd\
│  ├─ bin\openocd.exe
│  └─ openocd\scripts\
└─ stm32-workflow\
   └─ stm32-workflow.ps1
```

已验证版本（括号内为最低要求）：

- CMake 4.5.1（≥ 3.22：工程 `cmake_minimum_required`，使用 preset schema 3）
- Ninja 1.13.2（生成器固定为 Ninja）
- xPack GNU Arm Embedded GCC 15.2.1（链接脚本使用 `(READONLY)` 输出段属性，需要支持该属性的 binutils；本机验证 ld 2.45.1，旧版本未验证）
- xPack OpenOCD 0.12.0+dev（必须是 `openocd\bin\openocd.exe` + `openocd\openocd\scripts` 布局；官方安装包的 `share\openocd\scripts` 不兼容）
- VS Code 1.150.0（扩展要求 ≥ 1.80）

### 1.2 下载地址

- CMake：<https://github.com/Kitware/CMake/releases>
- Ninja：<https://github.com/ninja-build/ninja/releases>
- xPack ARM GCC：<https://github.com/xpack-dev-tools/arm-none-eabi-gcc-xpack/releases>
- xPack OpenOCD：<https://github.com/xpack-dev-tools/openocd-xpack/releases>

解压后保持上面的目录结构即可。

### 1.3 工具链如何被找到

按顺序查找，显式配置不会被静默替换：

1. 工程 `stm32.project.json` 的 `toolsRoot`
2. 环境变量 `STM32_TOOLS_ROOT`
3. VS Code 设置 `stm32Workflow.toolsRoot`
4. 自动探测：PATH 中的 CMake/Ninja/ARM GCC 布局 → `D:\vs code\tools` → `%USERPROFILE%\.stm32-tools` → `%LOCALAPPDATA%\STM32Tools`

自动探测只接受同时包含 `cmake\bin\cmake.exe`、`ninja\ninja.exe`、`gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe` 的目录；都找不到时命令会提示如何配置，而不会退回到一个不存在的路径。

因此工具装在 `D:\vs code\tools` 时无需任何配置；放在其他位置时设置环境变量：

```powershell
$env:STM32_TOOLS_ROOT = 'D:\your-tools'
```

需要永久设置时，在 Windows“系统属性 → 环境变量”中添加同名用户变量。

VS Code 也可以在 `develop32` Profile 设置中修改：

```json
"stm32Workflow.toolsRoot": "D:/your-tools"
```

环境变量优先级高于 Profile 设置。`tasks.json`、`launch.json` 不再随模板生成；静态调试配置仅作为 `.vscode/launch.example.json` 示例保留，需要时自行复制并同步路径。`stm32-workflow.ps1` 的构建/Flash/串口会自动使用解析到的工具链根目录。

## 2. VS Code Profile

### 2.1 创建 Profile

1. 打开 VS Code
2. `Ctrl+Shift+P`
3. 执行 `Profiles: Create Profile`
4. 名称填 `develop32`
5. 执行 `Profiles: Switch Profile`，选择 `develop32`

Profile 的存储位置类似：

```text
%APPDATA%\Code\User\profiles\<profile-id>\
```

`<profile-id>` 在不同电脑上会变化，不要直接依赖固定目录名。

### 2.2 导入设置

1. 在 `develop32` Profile 下执行 `Preferences: Open Profile Settings (JSON)`
2. 将 `profiles/develop32/settings.json` 的内容复制进去
3. 工具链不在默认目录时，设置 `stm32Workflow.toolsRoot`（或使用环境变量 `STM32_TOOLS_ROOT`）

关键设置：

```json
{
  "cmake.useCMakePresets": "always",
  "cmake.configureOnOpen": true,
  "stm32Workflow.toolsRoot": "",
  "C_Cpp.default.intelliSenseMode": "windows-gcc-arm",
  "C_Cpp.default.configurationProvider": "ms-vscode.cmake-tools"
}
```

IntelliSense 以 CMake Tools 为主配置提供程序，依据实际构建生成的 `compile_commands.json` 提供，不要再单独维护 `C_Cpp.default.compilerPath`，否则切换 BSP 后容易与实际编译不一致。每个工程的 `.vscode/c_cpp_properties.json` 里的 `STM32 Workflow fallback` 备用配置由 `selectTarget()` 在切换 BSP 后自动改写：`defines` 从当前 BSP 的 `bsp.cmake` / `compile_commands.json` 提取（F103VE 为 `STM32F10X_HD`，F103C8 为 `STM32F10X_MD`，均含 `USE_STDPERIPH_DRIVER`），`compileCommands` 用 `resolveBuildContext()` 的构建目录（兼容 Debug/Release/外部构建目录）。模板统一 `C_Cpp.default.cStandard: c11` 和 `files.associations: {"*.h": "c"}`。

### 2.3 安装扩展

先确认 `code` 命令行可用（`code --version`）；系统级安装的 VS Code 需要把其 `bin` 目录加入 PATH。

在仓库根目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-extension.ps1
```

或者手动安装：

```powershell
code --profile develop32 --install-extension .\packages\stm32-workflow-0.8.11.vsix --force
```

还需要在 `develop32` Profile 中安装：

```text
ms-vscode.cpptools
ms-vscode.cmake-tools
marus25.cortex-debug
mcu-debug.peripheral-viewer   # SVD 外设寄存器视图，可选
```

`profiles/develop32/extensions.txt` 是作者本机的完整扩展快照（含无关插件），不要整份照装。

## 3. 打开模板工程

复制：

```text
templates\stm32f103_can
```

到你的工作目录，例如：

```text
D:\Desktop\file\code\stm32\stm32f103_can
```

然后用 VS Code 的 `develop32` Profile 打开这个目录。

### 3.1 工程配置

编辑 `stm32.project.json`：

```json
{
    "name": "stm32f103_can",
    "bsp": "STM32F103VE",
    "device": "STM32F103VE",
    "buildPreset": "debug",
    "buildDirectoryMode": "auto",
    "externalBuildRoot": "",
    "openocdTarget": "target/stm32f1x.cfg",
    "debugConfig": "DAPLink: STM32F103VE",
    "serial": {
        "port": "",
        "baudRate": 115200,
        "lineEnding": "\n",
        "timestamp": false,
        "autoReconnect": true
    },
    "flash": {
        "probe": "cmsis-dap",
        "interface": "swd",
        "adapterSpeed": 100,
        "verify": true,
        "resetAfterFlash": true,
        "resetConfig": "srst_only srst_nogate connect_assert_srst"
    }
}
```

- `name` 必须与 `CMakeLists.txt` 的 target 一致
- `bsp` 对应 `BSP/<id>/`；有 BSP 目录时，Build/Flash 会使用该 BSP 的芯片参数
- `buildPreset` 对应 `CMakePresets.json`
- `buildDirectoryMode` 为 `local` / `external` / `auto`；`auto` 在工程路径超过 120 字符时使用 `externalBuildRoot/<hash>/<preset>`
- `externalBuildRoot` 留空时默认 `%LOCALAPPDATA%\STM32Build`，也可以显式指定短路径
- `openocdTarget` 由芯片系列决定：F1 用 `target/stm32f1x.cfg`，F4 用 `target/stm32f4x.cfg`
- `serial` 由状态栏选择串口时自动写入
- `flash` 控制烧录探针、传输方式、速率、校验和复位；见 3.3

### 3.2 编译

命令行等价于：

```powershell
cmake --preset debug
cmake --build --preset debug --parallel
```

VS Code 里也可以直接点击状态栏 `Build`。

构建日志会把 `error:` 行标红、`warning:` 行标黄，并在行尾标出同类序号（如 `(1)`），最后一行为 Keil 风格的 `"<elf 路径>" - 0 Error(s), 0 Warning(s).`；日志里的 `文件:行:列` 可在终端 Ctrl+Click 跳转。

编译警告分级：自编代码启用 `-Wall -Wextra -Wpedantic -Wshadow -Wformat=2` 和 `-Werror=return-type`，厂商库只用 `-Wall -Wextra`；`STM32_PRINTF_FLOAT` 按需开启（`-DSTM32_PRINTF_FLOAT=ON`）；默认构建为 `debug`。

`User/syscalls.c` 提供 newlib-nano 的 8 个系统调用桩（`_close`、`_fstat`、`_getpid`、`_isatty`、`_kill`、`_lseek`、`_read`、`_write`），用来消除 `--specs=nosys.specs` 的 `is not implemented and will always fail` 链接警告；以后做 UART printf 重定向时改 `_write`。

产物：

```text
build\STM32F103VE\debug\stm32f103_can.elf
build\STM32F103VE\debug\stm32f103_can.hex
build\STM32F103VE\debug\stm32f103_can.bin
build\STM32F103VE\debug\stm32f103_can.map
```

### 3.3 烧录

确保 DAPLink 和目标板连接：

| DAPLink | STM32 |
|---|---|
| SWDIO | SWDIO / PA13 |
| SWCLK | SWCLK / PA14 |
| GND | GND |
| 3V3 | 3V3（按板子电平选择） |
| NRST | NRST（本板必须接） |

点击状态栏 `Flash`，或运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stm32-workflow.ps1 `
  -Action flash -ProjectRoot .\templates\stm32f103_can
```

本板已验证的 OpenOCD 关键参数：

```text
transport select swd
adapter speed 100
reset_config srst_only srst_nogate connect_assert_srst
program <elf> verify reset exit
```

`flash` 字段可配置：

```json
"flash": {
    "probe": "cmsis-dap",
    "interface": "swd",
    "adapterSpeed": 100,
    "verify": true,
    "resetAfterFlash": true,
    "resetConfig": "srst_only srst_nogate connect_assert_srst"
}
```

- `probe`：`cmsis-dap` / `stlink` / `jlink`
- `interface`：`swd` / `jtag`
- `adapterSpeed`：单位 kHz
- `verify`：烧录后校验
- `resetAfterFlash`：烧录后复位
- `resetConfig`：OpenOCD `reset_config` 参数；不需要时设为空字符串

### 3.4 调试

点击状态栏 `Debug`（或 `Ctrl+Alt+D`）。扩展按 `stm32.project.json` 动态生成调试配置，不读取 `.vscode/launch.json`。

调试前总是先执行一次增量 `Build`；构建失败、构建期间切换工程或目标时不会启动调试。

如果希望用 F5 调试，在 `develop32` Profile 的 `keybindings.json` 中加入：

```json
[
    {
        "key": "f5",
        "command": "stm32Workflow.debug",
        "when": "stm32Workflow.hasProject && !inDebugMode"
    }
]
```

模板与示例中的 `.vscode/launch.example.json` 只是可选的静态示例，不参与日常流程；需要静态 F5 时自行复制为 `launch.json` 并同步 ELF 路径。

### 3.4.1 SVD 外设寄存器

模板包含：

```text
Doc/STM32F103xx.svd
```

主 Debug 配置已加入：

```json
"svdFile": "${workspaceFolder}/Doc/STM32F103xx.svd"
```

调试后打开 `XPERIPHERALS` 视图即可查看外设寄存器。安装的 `mcu-debug.peripheral-viewer` 扩展负责显示。当前硬件验证中 DAPLink halt 失败，实际 SVD 界面尚未验证。

### 3.4.2 RTT / SWO

`stm32.project.json` 的 `debugConfig` 包含 `RTT` 或 `SWO` 时，状态栏 `Debug` 会启用对应解码器：

- 普通：`DAPLink: STM32F103VE`
- RTT：`debugConfig` 含 `RTT`
- SWO：`debugConfig` 含 `SWO`

RTT 需要目标固件集成 SEGGER RTT；SWO 需要固件打开 ITM/SWO 输出，并且探针支持 SWO。没有相应固件时，普通 Debug 配置仍可正常使用。

### 3.5 串口

点击状态栏 `Select Port`：

- 选择串口：列表按 `COMx - 设备名` 显示，例如 `COM3 - USB-SERIAL CH340`，右侧显示厂商与 `VID/PID`；CH340/DAPLink 排在最前
- 选择波特率
- 选择发送行尾：`None` / `CR` / `CRLF` / `LF`
- 开关时间戳
- 打开串口监视器

枚举串口需要查询一次 Windows 设备信息，通常耗时数秒；列表底部可`重新扫描`。查询失败时提示具体错误，不会改动已保存的串口配置。

串口监视器支持：

- 在终端输入内容，按 Enter 发送到串口
- 输出时间戳可开关
- 串口掉线自动重连
- 可选日志文件

选择结果写入当前工程的 `stm32.project.json`，不同工程互不影响。

串口监视器通过：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\stm32-workflow.ps1 `
  -Action serial -ProjectRoot <工程目录>
```

## 3.6 工具链自检

扩展启动时会检查 CMake、Ninja、ARM GCC、OpenOCD 和工作流脚本。缺工具时状态栏显示：

```text
⚠ STM32 Env
```

点击可打开 `STM32 Workflow` 输出面板查看缺失路径。也可以在命令面板执行：

```text
STM32: 检查工具链环境
```

## 3.7 目标、探针与多工程

状态栏 `$(chip)` 项可以切换：

- 目标芯片：当前工程 `BSP/*/bsp.json` 中列出的芯片；没有 BSP 目录时回退到内置 STM32F103VE / STM32F103C8 / STM32F407VE / STM32F407VG 描述
- 烧录探针：CMSIS-DAP / ST-Link / J-Link
- 目标选择会写入 `bsp`、`device`、`memory`、`svdFile`；CMake 通过 `-DBSP_ID` 使用对应 BSP
- 未知芯片或缺少 BSP 的芯片会被阻止 Build/Flash/Debug

有多个 `stm32.project.json` 工程时，扩展会在单根工作区内递归查找（默认 4 层，跳过 `build`、`.git`、`node_modules`、`Output`、`Listing`），状态栏会显示工程切换按钮。

## 3.8 从模板新建工程

命令：

```text
STM32: 从模板新建工程
```

在设置中指定模板目录，或运行时选择目录：

```json
"stm32Workflow.templatePath": "D:/path/to/templates/stm32f103_can"
```

## 3.9 导入 Keil 工程信息

命令：

```text
STM32: 导入 Keil 工程信息
```

选择一个 `.uvprojx` 和目标目录后，会：

- 按 `<Target>` 分块读取；有多个 Target 时先选择要迁移的目标
- 读取 `Device`、`TargetName`、宏定义、Include 路径、文件分组和源文件统计
- 仅在匹配到 BSP 时写入 `stm32.project.json`
- 写入 `.vscode/keil-import.json` 作为后续 CMake 迁移的清单；未匹配 BSP 时只生成清单并给出警告
- 在输出面板显示 C/C++/ASM/Header 数量和分组统计

注意：导入不会自动生成完整的 CMakeLists；需要按工程的实际库结构和启动文件补齐。

## 4. 工作流脚本

脚本位置：

```text
scripts\stm32-workflow.ps1
```

支持的 Action：

```text
build   编译
flash   编译 + OpenOCD 烧录
clean   清理构建目录
serial  打开串口监视器
```

脚本从 `stm32.project.json` 读取 target、build preset、BSP 和 OpenOCD target。工具链根目录解析顺序：项目 `toolsRoot` → `STM32_TOOLS_ROOT` → VS Code `stm32Workflow.toolsRoot` → 自动检测（PATH 中的 CMake/Ninja 布局、`%USERPROFILE%\.stm32-tools`、`%LOCALAPPDATA%\STM32Tools`）。显式配置（项目、环境变量、VS Code 设置）不会被静默替换；工具缺失时直接报出具体路径。

## 5. 本地扩展

源码在 `extension/`，安装包在 `packages/stm32-workflow-0.8.11.vsix`。

状态栏提供：

```text
Build  Flash  Clean  Debug  🔌 Select Port
```

- `Build`：编译
- `Flash`：编译并烧录
- `Clean`：清理
- `Debug`：启动 Cortex-Debug（使用当前 BSP 构建目录的 ELF）
- `Select Port`：串口选择、波特率、串口监视器
- `Size`：按 ELF 已分配 section 计算 Flash/RAM

快捷键（仅识别到 STM32 工程时）：`Ctrl+Alt+B` Build、`Ctrl+Alt+F` Flash、`Ctrl+Alt+K` Clean、`Ctrl+Alt+D` Debug、`Ctrl+Alt+S` Serial。

脚本路径可以用环境变量覆盖：

```powershell
$env:STM32_WORKFLOW_SCRIPT = 'D:\your-tools\stm32-workflow\stm32-workflow.ps1'
```

## 6. 其他芯片

当前模板内置两个 BSP：

- `BSP/STM32F103VE`：`STM32F10X_HD`、512 KB Flash / 64 KB RAM
- `BSP/STM32F103C8`：`STM32F10X_MD`、64 KB Flash / 20 KB RAM

两者都使用 `-mcpu=cortex-m3`、`-mfloat-abi=soft`、`target/stm32f1x.cfg`，但启动文件和链接脚本不同。

新增 F407 或其他芯片时，复制一个最接近的 `BSP/<型号>` 目录，修改 `bsp.json` 和 `bsp.cmake` 中的 CPU、启动文件、链接脚本、宏、内存、OpenOCD 和 SVD，然后把 `stm32.project.json` 的 `bsp` 改为新目录名。CW32/GD32 还需要厂商的启动文件、链接脚本和烧录算法；不要直接复用 F103 的链接脚本。

## 7. 安全

仓库不包含：

- API Key、Token、账号密码
- `build/`、`Output/`、`Listing/`
- 工具链二进制
- 个人 VS Code 全局配置

如果更换工具链路径，只改本地配置或环境变量，不要提交个人路径和密钥。
