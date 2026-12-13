# vscode-cmake-32-for-develop

一套面向 STM32 的 VS Code + CMake + Ninja + arm-none-eabi-gcc + OpenOCD 开发配置，基于实际运行的 STM32F103 工程整理。

包含：

- `develop32` VS Code Profile 的设置和扩展清单
- 本地扩展 `local.stm32-workflow` v0.8.8（Build / Flash / Clean / Debug / Serial / Target / Size）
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

## 快速开始

### 1. 准备工具链

推荐目录：

```text
D:\vs code\tools\
  cmake\bin\cmake.exe
  ninja\ninja.exe
  gcc-arm-none-eabi\bin\arm-none-eabi-gcc.exe
  openocd\bin\openocd.exe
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

如果工具放在其他位置，设置环境变量：

```powershell
$env:STM32_TOOLS_ROOT = 'D:\your-tools'
```

### 2. 安装 VS Code 扩展

```powershell
# 在仓库根目录执行
powershell -ExecutionPolicy Bypass -File .\scripts\install-extension.ps1
```

脚本会把 `packages\stm32-workflow-0.8.8.vsix` 安装到 `develop32` Profile。

主要扩展：

- `ms-vscode.cpptools`
- `ms-vscode.cmake-tools`
- `marus25.cortex-debug`
- `local.stm32-workflow`

完整清单见 `profiles/develop32/extensions.txt`。

### 3. 导入 develop32 Profile

参考 `profiles/develop32/settings.json`，或按 [配置教程](docs/TUTORIAL.md) 手动创建 Profile 并复制设置。

Profile 的关键设置：

```json
{
  "cmake.useCMakePresets": "always",
  "cmake.configureOnOpen": false,
  "stm32Workflow.toolsRoot": "",
  "cmake.generator": "Ninja",
  "cmake.buildDirectory": "${workspaceFolder}/build/${buildType}"
}
```

`stm32Workflow.toolsRoot` 留空时，扩展按 `STM32_TOOLS_ROOT` 或 `D:\vs code\tools` 自动检测；CMake 任务和 Debug 不再写死路径。`C_Cpp.default.compilerPath` 需要指向 ARM GCC，否则 Windows PATH 中的 MinGW gcc 可能被 C/C++ 扩展误选。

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
│  └─ stm32-workflow-0.8.8.vsix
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
