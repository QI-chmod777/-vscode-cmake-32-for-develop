# STM32 VS Code 工作流概览

适用仓库：`vscode-cmake-32-for-develop`  
扩展版本：`local.stm32-workflow@0.5.0`  
参考工程：`templates/stm32f103_can`（STM32F103VET6）  
最后验证：2026-12-12

## 项目介绍

一套 Windows 上的 STM32 开发工作流：

```text
VS Code + CMake + Ninja + arm-none-eabi-gcc + OpenOCD
```

仓库提供：

- `develop32` VS Code Profile 的参考设置和扩展清单
- 本地扩展 `local.stm32-workflow`
- 统一 PowerShell 构建/烧录/清理/串口脚本
- STM32F103 标准外设库 CMake 模板
- DAPLink / CMSIS-DAP 烧录配置
- SVD 外设文件、RTT/SWO 调试配置
- 模板新建工程、Keil `.uvprojx` 信息导入
- 中文安装、配置和排错教程

当前定位是 **STM32F103 参数化模板**。F407、CW32、GD32 等芯片需要替换启动文件、链接脚本、芯片宏、OpenOCD/pyOCD 配置和调试配置，不能直接套用 F103 参数。

## 功能清单

### 状态栏与命令

扩展 v0.5.0 注册 19 个命令，状态栏提供：

```text
Build  Flash  Clean  Debug  Select Port  [Project]  Target·Probe  Size  [STM32 Env]
```

| 功能 | 入口 | 状态 | 说明 |
|---|---|---|---|
| Build | 状态栏 / 命令面板 | 已实现 | CMake configure + build |
| Flash | 状态栏 / 命令面板 | 已实现，DAPLink 已验证 | 先 Build，再 OpenOCD `program verify reset` |
| Clean | 状态栏 / 命令面板 | 已实现 | `cmake --build --preset <preset> --target clean` |
| Debug | 状态栏 / 命令面板 | 实现未通过硬件验证 | 检查 ELF 是否过期，必要时先 Build；本板 halt 仍失败 |
| Select Port | 状态栏 / 命令面板 | 已实现 | 串口、波特率、行尾、时间戳、监视器 |
| Project | 多根工作区状态栏 | 已实现 | 在顶层工作区工程之间切换 |
| Target / Probe | 状态栏 `$(chip)` | 配置级实现 | 写 `stm32.project.json`，不切换完整 BSP |
| Size | 状态栏 `$(dashboard)` / 命令面板 | 已实现 | `arm-none-eabi-size` 计算 Flash/RAM 百分比 |
| STM32 Env | 缺工具时状态栏 | 已实现 | 检查 CMake、Ninja、GCC、GDB、size、OpenOCD、脚本 |

### 串口

- 端口枚举：`System.IO.Ports.SerialPort` + PnP 设备信息
- CH340 / DAPLink VID/PID 识别和优先排序
- 波特率：9600 ~ 921600
- 行尾：None / CR / LF / CRLF
- 时间戳、自动重连、日志文件
- 终端输入后按 Enter 发送到串口
- 每个工程独立保存 `serial` 配置

### 烧录

`stm32.project.json` 的 `flash` 字段支持：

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

支持 `cmsis-dap` / `stlink` / `jlink`、`swd` / `jtag`、自定义 `interfaceConfig`。

### Target / Probe / Size

- 目标预设：STM32F103VE、STM32F103C8、STM32F407VE、STM32F407VG
- 探针：CMSIS-DAP、ST-Link、J-Link
- Size：`Flash = text + data`，`RAM = data + bss`
- 目标选择只更新配置文件，不会改变 CMake 的 `-mcpu`、启动文件或链接脚本

### 工程工具

- **新工程**：从模板复制，更新工程名、CMake `project()` 和 `launch.json` executable
- **Keil 导入**：读取 `.uvprojx` 的 Device/TargetName/Define/IncludePath/FilePath，写 `stm32.project.json` 和 `.vscode/keil-import.json`；不生成完整 CMakeLists
- **多工程**：多根工作区顶层工程切换

### SVD / RTT / SWO

- `Doc/STM32F103xx.svd`：CMSIS-SVD v1.3，53 个外设
- 主 Debug 配置包含 `svdFile`
- `DAPLink: STM32F103VE (RTT)`、`(SWO)` 为可选调试配置
- 当前固件没有 RTT/ITM 输出；实际 SVD 视图/RTT/SWO 仍需调试链路和固件支持

## 使用入口

```powershell
# 安装扩展
powershell -ExecutionPolicy Bypass -File .\scripts\install-extension.ps1

# 构建
powershell -ExecutionPolicy Bypass -File .\scripts\stm32-workflow.ps1 `
  -Action build -ProjectRoot .\templates\stm32f103_can

# 烧录
powershell -ExecutionPolicy Bypass -File .\scripts\stm32-workflow.ps1 `
  -Action flash -ProjectRoot .\templates\stm32f103_can
```

## 验证状态

| 项目 | 状态 |
|---|---|
| F103 编译 | 通过 |
| Flash/RAM Size | 通过 |
| DAPLink/CMSIS-DAP 烧录 | 通过，`Verified OK` |
| CH340 COM3 识别/打开 | 通过 |
| 串口业务数据 | 当前固件未启用 UART，未验证 |
| DAPLink halt/断点调试 | 失败，待排查 NRST/复位/探针 |
| SVD 文件/配置 | 通过 |
| SVD 实际视图 | 依赖 Debug halt，未验证 |
| RTT/SWO | 仅配置，未验证实际输出 |
| 模板新建/Keil 导入 | 代码和解析已测试，端到端未覆盖 |

## 已知限制

1. 本仓库是 F103 参数化模板，不是完整的多芯片 BSP 生成器。
2. Target/Probe 选择主要写配置；切换芯片需要同步修改 CMake、启动文件、链接脚本和 SVD。
3. Keil 导入只做工程信息提取，不自动生成完整 CMakeLists。
4. 长路径（工程根超过约 160 字符）可能超过 CMake/Ninja 的 Windows 路径限制。
5. DAPLink 调试 halt 在当前硬件上失败，Debug/SVD/RTT/SWO 还不能作为已验证能力。
6. RTT 需要目标固件集成 SEGGER RTT；SWO 需要固件 ITM 支持。
