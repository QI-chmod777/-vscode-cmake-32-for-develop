# vscode-cmake-32-for-develop

一套面向 STM32 的 VS Code + CMake + Ninja + arm-none-eabi-gcc + OpenOCD 开发配置，基于实际运行的 STM32F103 工程整理。

包含：

- `develop32` VS Code Profile 的设置和扩展清单
- 本地扩展 `local.stm32-workflow` v0.8.11（Build / Flash / Clean / Debug / Serial / Target / Size）
- 统一 PowerShell 工作流脚本（编译、烧录、清理、串口监视）
- STM32F103VE / F103C8 标准外设库 CMake 工程模板（BSP 目录管理芯片参数）
- BSP 文件与配置校验、未知目标阻止、BSP 独立构建目录
- DAPLink + OpenOCD 烧录/调试配置
- SVD 外设寄存器查看、RTT/SWO 调试配置（硬件 halt 未通过前仅作配置）
- Flash/RAM 使用率、Target/Probe 选择
- 统一工具链解析、动态调试配置、外部短路径构建目录
- 单根工作区多工程自动发现、CH340/DAPLink VID/PID 识别
- 模板新建工程、Keil `.uvprojx` 信息导入
- 中文安装、配置和排错教程

> 仓库不包含 CMake、Ninja、ARM GCC、OpenOCD 的二进制包，也不包含构建产物和任何 API Key。工具链请按教程安装到本地目录。

## 从零开始（前置条件）

```powershell
git clone https://github.com/QI-chmod777/-vscode-cmake-32-for-develop.git
cd -vscode-cmake-32-for-develop
```

| 必需项 | 要求 | 说明 |
|---|---|---|
| Git | 任意近期版本 | 克隆仓库 |
| Windows + PowerShell 5.1 | Windows 10/11 | 工作流脚本只支持 Windows |
| VS Code | ≥ 1.80（已验证 1.150.0） | 扩展 `engines.vscode ^1.80.0` |
| `code` 命令行 | 需在 PATH 中 | `scripts\install-extension.ps1` 用它安装扩展；系统级安装时请手动把 VS Code 的 `bin` 加入 PATH |
| CMake | ≥ 3.22（已验证 4.5.1） | 工程声明 `cmake_minimum_required(VERSION 3.22)`，使用 preset schema 3 |
| Ninja | 任意近期版本（已验证 1.13.2） | 生成器固定为 Ninja |
| arm-none-eabi-gcc | xPack（已验证 15.2.1） | 链接脚本使用 `(READONLY)` 输出段属性，需要支持该属性的 binutils；本机验证 ld 2.45.1，旧版本未验证 |
| OpenOCD | xPack 布局（已验证 0.12.0+dev） | 必须是 `openocd\bin\openocd.exe` + `openocd\openocd\scripts`；官方安装包的 `share\openocd\scripts` 布局不兼容 |
| VS Code 插件 | 见下方“安装 VS Code 扩展” | `ms-vscode.cpptools`、`ms-vscode.cmake-tools`、`marus25.cortex-debug`、`local.stm32-workflow`；SVD 寄存器视图另需 `mcu-debug.peripheral-viewer` |
| 调试探针与驱动 | CMSIS-DAP / ST-Link / J-Link | 默认 `cmsis-dap`；CMSIS-DAP v2 可能需要 Zadig 安装 WinUSB，CH340 串口需要其驱动；DAPLink 的 NRST 必须接线 |

工具链如何被找到（按顺序，显式配置不会被静默替换）：

1. 工程 `stm32.project.json` 的 `toolsRoot`
2. 环境变量 `STM32_TOOLS_ROOT`
3. VS Code 设置 `stm32Workflow.toolsRoot`
4. 自动探测：PATH 中 CMake/Ninja/ARM GCC 的布局 → `D:\vs code\tools` → `%USERPROFILE%\.stm32-tools` → `%LOCALAPPDATA%\STM32Tools`

只有同时包含 `cmake\bin\cmake.exe`、`ninja\ninja.exe`、`gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe` 的目录才会被自动采用；都找不到时命令会直接提示如何配置，不会退回到一个不存在的路径。

## 快速开始

### 1. 准备工具链

推荐目录（放这里无需任何配置）：

```text
D:\vs code\tools\
  cmake\bin\cmake.exe
  ninja\ninja.exe
  gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe
  openocd\bin\openocd.exe
  openocd\openocd\scripts\
  stm32-workflow\stm32-workflow.ps1
```

已验证版本：

| 工具 | 版本 |
|---|---|
| CMake | 4.5.1 |
| Ninja | 1.13.2 |
| arm-none-eabi-gcc | 15.2.1 (xPack) |
| OpenOCD | 0.12.0+dev (xPack) |
| VS Code | 1.150.0 |

如果工具放在其他位置，设置环境变量（推荐永久设置）：

```powershell
$env:STM32_TOOLS_ROOT = 'D:\your-tools'
```

或把 `cmake\bin`、`ninja`、`gcc-arm-none-eabi\bin` 加入 PATH。

### 2. 创建 Profile 并安装 VS Code 扩展

先在 VS Code 中 `Ctrl+Shift+P` → `Profiles: Create Profile` → 名称 `develop32`，然后：

```powershell
# 在仓库根目录执行
powershell -ExecutionPolicy Bypass -File .\scripts\install-extension.ps1
```

脚本会把 `packages\stm32-workflow-0.8.11.vsix` 安装到 `develop32` Profile。

还需要在 `develop32` Profile 中安装：

- `ms-vscode.cpptools`
- `ms-vscode.cmake-tools`
- `marus25.cortex-debug`
- `mcu-debug.peripheral-viewer`（SVD 外设寄存器视图，可选）

`profiles/develop32/extensions.txt` 是作者本机的完整扩展快照（含无关插件），不要整份照装。

### 3. 导入 develop32 Profile

参考 `profiles/develop32/settings.json`，或按 [配置教程](docs/TUTORIAL.md) 手动创建 Profile 并复制设置。

Profile 的关键设置：

```json
{
  "cmake.useCMakePresets": "always",
  "cmake.configureOnOpen": true,
  "stm32Workflow.toolsRoot": ""
}
```

`stm32Workflow.toolsRoot` 留空时按上文“工具链如何被找到”的顺序自动探测；显式填写后不会被静默替换，工具缺失时直接报出具体路径。IntelliSense 以 CMake Tools 为主配置提供程序（`C_Cpp.default.configurationProvider: ms-vscode.cmake-tools`），仓库不再写死 `C_Cpp.default.compilerPath`，避免芯片宏与实际编译不一致。每个工程的 `.vscode/c_cpp_properties.json` 另有一个 `STM32 Workflow fallback` 备用配置：`defines` 从当前 BSP 的 `bsp.cmake`（或已生成的 `compile_commands.json`）提取，`selectTarget()` 切换 BSP 后自动改写为对应芯片的宏；模板统一 `C_Cpp.default.cStandard: c11` 并设置 `files.associations: {"*.h": "c"}`。

### 4. 打开模板工程

复制 `templates/stm32f103_can` 到你的工作目录，用 VS Code 的 `develop32` Profile 打开。

打开后：

1. 状态栏点击 `Select Port` 选择串口
2. 点击 `Build` 编译
3. 点击 `Flash` 烧录
4. 点击 `Debug` 启动 DAPLink 调试
5. 再次点击串口按钮可切换波特率或打开串口监视器

状态栏顺序：

```text
Build  Flash  Clean  Debug  🔌 COM3  [chip] STM32F103VE  [dashboard] 3.4% / 3.7%
```

有多个工程时还会显示工程切换项。快捷键：`Ctrl+Alt+B` / `F` / `K` / `D` / `S` 分别对应 Build、Flash、Clean、Debug、Serial。

日常流程只使用状态栏命令和上述快捷键：编译、烧录、清理、调试、串口都由扩展读取 `stm32.project.json` 后动态计算 BSP、工具链和 ELF 路径。模板与示例不再生成活动的 `launch.json` / `tasks.json`，`.vscode/launch.example.json` 仅作可选静态示例；需要 F5 时在 `develop32` Profile 的 `keybindings.json` 中把 F5 绑定到 `stm32Workflow.debug`（示例见 `profiles/develop32/keybindings.json`）。

## 5 分钟跑通第一个工程

1. 确认工具链可被找到：仓库根目录执行 `powershell -ExecutionPolicy Bypass -File .\scripts\check-environment.ps1`，全部 `[OK]` 且退出码为 0。
2. 复制 `templates/stm32f103_can` 到工作目录，用 `develop32` Profile 打开。
3. `Ctrl+Alt+B` 编译。成功判据：终端出现 `-- BSP ID: STM32F103VE` 与 `FLASH: ... / RAM: ...`，最后一行是 Keil 风格的 `"<elf 路径>" - 0 Error(s), N Warning(s).`，状态栏出现 `[dashboard] x% / y%`。
4. 状态栏 `Select Port`：列表形如 `COM3 - USB-SERIAL CH340`，右侧显示厂商与 `VID/PID`；枚举约需数秒，列表底部可“重新扫描”。
5. `Ctrl+Alt+F` 烧录（先编译再烧录）；`Ctrl+Alt+D` 调试（先增量编译，再启动 Cortex-Debug）。

## 常见失败与处理

| 现象 | 原因 | 处理 |
|---|---|---|
| `Toolchain root not found` | 既没有 `STM32_TOOLS_ROOT`，PATH 与默认目录也没有完整工具链 | 设置 `STM32_TOOLS_ROOT`，或把工具装到 `D:\vs code\tools`，或把 `cmake\bin`/`ninja`/`gcc-arm-none-eabi\bin` 加入 PATH |
| `STM32 toolchain incomplete: missing ...` | 工具链目录缺 CMake/Ninja/ARM GCC（其后 CMake 的 `CMAKE_MAKE_PROGRAM` / 编译器报错是连带现象） | 按提示补齐目录或修正 `STM32_TOOLS_ROOT` |
| 打开工程即弹出 CMake 报错 | 模板开启了 `cmake.configureOnOpen` | 先修好工具链；只需编译时也可在设置里改为 `false` |
| `OpenOCD scripts directory not found` / `OpenOCD config file not found` | OpenOCD 不是 xPack 布局或缺少对应 cfg | 使用 `openocd\openocd\scripts` 布局；ST-Link/J-Link 需在状态栏切换探针 |
| `VS Code code.cmd not found` | `code` 不在 PATH | 把 VS Code 的 `bin` 目录加入 PATH，或手动执行 `code --profile develop32 --install-extension .\packages\stm32-workflow-<version>.vsix --force` |
| `未安装 marus25.cortex-debug 扩展` / `调试需要 ARM GDB` | 调试前置条件不满足 | 在 `develop32` Profile 安装 `marus25.cortex-debug`，并确认工具链包含 `arm-none-eabi-gdb.exe` |
| 串口列表为空或 `无法枚举串口` | 未接串口设备、缺 CH340 驱动，或系统 WMI 查询失败 | 换 USB 口/装驱动后点“重新扫描”；仍失败时列表会退回仅显示端口号 |

### 5. 工程配置

每个工程根目录使用 `stm32.project.json`：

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

- `name`：CMake target 名称，也是 ELF 文件名
- `bsp`：`BSP/<id>/` 目录名；有 BSP 目录时只允许选择已存在的 BSP，避免误用 F103 参数
- `buildPreset`：`CMakePresets.json` 中的 preset
- `buildDirectoryMode`：`local` / `external` / `auto`；`auto` 在工程路径过长时使用外部构建目录
- `externalBuildRoot`：外部构建目录根；留空时默认 `%LOCALAPPDATA%\STM32Build`，也可显式设置为 `D:/b`
- `openocdTarget`：OpenOCD target 配置
- `serial`：串口选择、行尾、时间戳、自动重连
- `flash`：探针、传输方式、速率、校验和复位
- `toolsRoot`：可选，优先级高于环境变量和 VS Code 设置

## 目录结构

```text
.
├─ docs/
│  ├─ TUTORIAL.md              # 完整配置教程
│  ├─ TROUBLESHOOTING.md       # 常见问题
│  └─ HARDWARE-VALIDATION.md   # 硬件验证记录
├─ profiles/develop32/
│  ├─ settings.json            # Profile 设置
│  ├─ extensions.json          # 原始扩展状态
│  └─ extensions.txt           # 扩展列表
├─ extension/                  # 本地扩展源码
├─ packages/
│  └─ stm32-workflow-0.8.11.vsix
├─ scripts/
│  ├─ stm32-workflow.ps1       # Build/Flash/Clean/Serial 脚本
│  ├─ test-workflow-system.ps1 # 示例工程/回归测试入口
│  ├─ install-extension.ps1
│  ├─ install-profile.ps1
│  ├─ check-environment.ps1
│  └─ env.example.ps1
├─ templates/
│  └─ stm32f103_can/           # F103 标准库 CMake 工程模板
│     └─ BSP/
│        ├─ STM32F103VE/       # 512KB Flash / 64KB RAM
│        └─ STM32F103C8/       # 64KB Flash / 20KB RAM
└─ examples/                   # 可构建的回归示例工程
   ├─ 01_F103VE_LED/
   ├─ 02_F103C8_LED/
   ├─ 03_F103VE_UART/
   ├─ 04_F103VE_CAN/
   └─ MultiBoard/
      ├─ MainController/
      └─ SubController/
```

## 文档

- [项目概览与功能清单](docs/OVERVIEW.md)
- [完整配置教程](docs/TUTORIAL.md)
- [常见问题与排错](docs/TROUBLESHOOTING.md)
- [硬件验证记录](docs/HARDWARE-VALIDATION.md)
- [STM32F103 模板说明](templates/stm32f103_can/README-CMAKE.md)

## 说明

- 本配置在 Windows 10/11 上验证。
- F103 模板使用 STM32F10x 标准外设库、`STM32F10X_HD`、`USE_STDPERIPH_DRIVER`。
- 芯片相关参数已下沉到 `templates/stm32f103_can/BSP/<id>/`；新增同系列芯片优先复制 BSP 目录，不要把芯片参数写回扩展源码。
- 当前仓库内置 `STM32F103VE` 和 `STM32F103C8` 两个 BSP；F407/CW32/GD32 需要按芯片提供独立 BSP（启动文件、链接脚本、宏定义、OpenOCD/pyOCD 配置），不能直接套用 F103 参数。
- DAPLink 的 NRST 必须接到目标板，本板 OpenOCD 使用 `reset_config srst_only srst_nogate connect_assert_srst`。
