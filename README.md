# vscode-cmake-32-for-develop

一套面向 STM32 的 VS Code + CMake + Ninja + arm-none-eabi-gcc + OpenOCD 开发配置，基于实际运行的 STM32F103 工程整理。

包含：

- `develop32` VS Code Profile 的设置和扩展清单
- 本地扩展 `local.stm32-workflow` v0.5.0（Build / Flash / Clean / Debug / Serial / Target / Size）
- 统一 PowerShell 工作流脚本（编译、烧录、清理、串口监视）
- STM32F103VET6 标准外设库 CMake 工程模板
- DAPLink + OpenOCD 烧录/调试配置
- SVD 外设寄存器查看、RTT/SWO 调试配置（硬件 halt 未通过前仅作配置）
- Flash/RAM 使用率、Target/Probe 选择
- 多工程切换、CH340/DAPLink VID/PID 识别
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

脚本会把 `packages\stm32-workflow-0.5.0.vsix` 安装到 `develop32` Profile。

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
  "C_Cpp.default.compilerPath": "D:/vs code/tools/gcc-arm-none-eabi/bin/arm-none-eabi-gcc.exe",
  "cmake.cmakePath": "D:/vs code/tools/cmake/bin/cmake.exe",
  "cmake.generator": "Ninja",
  "cmake.buildDirectory": "${workspaceFolder}/build/${buildType}"
}
```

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

有多个工程时还会显示工程切换项。

### 5. 工程配置

每个工程根目录使用 `stm32.project.json`：

```json
{
    "name": "stm32f103_can",
    "device": "STM32F103VE",
    "buildPreset": "debug",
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
- `buildPreset`：`CMakePresets.json` 中的 preset
- `openocdTarget`：OpenOCD target 配置
- `serial`：串口选择、行尾、时间戳、自动重连
- `flash`：探针、传输方式、速率、校验和复位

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
│  └─ stm32-workflow-0.5.0.vsix
├─ scripts/
│  ├─ stm32-workflow.ps1       # Build/Flash/Clean/Serial 脚本
│  ├─ install-extension.ps1
│  ├─ install-profile.ps1
│  ├─ check-environment.ps1
│  └─ env.example.ps1
└─ templates/
   └─ stm32f103_can/           # F103 标准库 CMake 工程模板
```

## 文档

- [项目概览与功能清单](docs/OVERVIEW.md)\n- [完整配置教程](docs/TUTORIAL.md)
- [常见问题与排错](docs/TROUBLESHOOTING.md)
- [硬件验证记录](docs/HARDWARE-VALIDATION.md)
- [STM32F103 模板说明](templates/stm32f103_can/README-CMAKE.md)

## 说明

- 本配置在 Windows 10/11 上验证。
- F103 模板使用 STM32F10x 标准外设库、`STM32F10X_HD`、`USE_STDPERIPH_DRIVER`。
- F407/CW32/GD32 等芯片需要按芯片替换启动文件、链接脚本、宏定义和 OpenOCD/pyOCD 配置；本仓库的构建/串口框架可以复用，但不能直接套用 F103 参数。
- DAPLink 的 NRST 必须接到目标板，本板 OpenOCD 使用 `reset_config srst_only srst_nogate connect_assert_srst`。
