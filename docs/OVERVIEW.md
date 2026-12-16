# STM32 VS Code 工作流概览

适用仓库：`vscode-cmake-32-for-develop`  
扩展版本：`local.stm32-workflow@0.8.11`
参考工程：`templates/stm32f103_can`（STM32F103VE / STM32F103C8）  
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

当前定位是 **带 BSP 目录的 STM32F103 工作流模板**。F103VE 和 STM32F103C8 的编译参数、启动文件、链接脚本已下沉到各自 `BSP/<id>`；F407、CW32、GD32 仍需各自提供 BSP，不能直接套用 F103 参数。

## 功能清单

### 状态栏与命令

扩展 v0.8.11 注册 19 个命令，状态栏提供：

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
| Project | 状态栏（多工程时） | 已实现 | 单根工作区递归发现 `stm32.project.json`，默认深度 4；也支持多根工作区 |
| Target / Probe | 状态栏 `$(chip)` | 已实现 | 从项目 `BSP/*/bsp.json` 读取并校验目标；选择后同时写 `device`/`bsp`/`memory`/`svd`，CMake 按 `BSP_ID` 切换 |
| Size | 状态栏 `$(dashboard)` / 命令面板 | 已实现 | `arm-none-eabi-size -A` 按已分配 section 计算 Flash/RAM，避免 `-B` 的 data/bss 歧义；支持外部构建目录 |
| STM32 Env | 缺工具时状态栏 | 已实现 | 检查路径并执行 `--version`，区分缺失和无效工具 |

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

- 目标来源：项目 `BSP/*/bsp.json`；`BSP/` 存在时只允许通过校验的 BSP，缺少 `bsp.cmake`、内存/OpenOCD 字段或 SVD 的 BSP 会被拒绝；没有 BSP 目录时只保留当前工程的内置 legacy 目标
- 探针：CMSIS-DAP、ST-Link、J-Link
- Size：按 ELF 已分配 section 计算，`Flash = text + data`，`RAM = data + bss`
- 有 BSP 时，`selectTarget()` 会更新 `device`、`bsp`、`memory`、`svdFile`；CMake 通过 `-DBSP_ID=<bsp>` 使用对应 `bsp.cmake`
- 未知芯片、BSP 校验失败或 `device`/`bsp` 不一致会被 Build/Flash/Debug 明确阻止，不再静默使用 F1 配置

### 工具链与构建目录

- 工具链解析优先级：项目 `toolsRoot` → `STM32_TOOLS_ROOT` → VS Code `stm32Workflow.toolsRoot` → 自动探测（PATH、`D:\vs code\tools`、`%USERPROFILE%\.stm32-tools`、`%LOCALAPPDATA%\STM32Tools`）；只有包含 CMake/Ninja/ARM GCC 的目录才会被自动采用，显式配置不会被静默替换
- IntelliSense 以 CMake Tools（`C_Cpp.default.configurationProvider`）为主配置提供程序；不维护 `C_Cpp.default.compilerPath`
- 每个工程的 `.vscode/c_cpp_properties.json` 含 `STM32 Workflow fallback`；`defines` 取自当前 BSP 的实际定义，`selectTarget()` 切换 BSP 后同步改写（F103VE=STM32F10X_HD，F103C8=STM32F10X_MD）；`compileCommands` 由 `resolveBuildContext()` 生成，兼容 Debug/Release/外部目录
- 模板统一 `C_Cpp.default.cStandard: c11`、`files.associations: {"*.h": "c"}`
- 所有 Build/Flash/Serial/Size/Debug 共用同一个工具链对象
- 构建目录 `local` / `external` / `auto`；`auto` 在工程路径超过 120 字符时使用 `externalBuildRoot/<hash>/<preset>`，留空时默认 `%LOCALAPPDATA%\STM32Build`
- 构建目录包含 BSP id，F103VE/F103C8 或同一工程切换 BSP 时不会复用旧 CMake 缓存和 ELF
- 外部构建目录由扩展和 PowerShell 脚本使用同一 SHA-1 短哈希，避免 Build/Flash/Debug/Size 找不到同一个 ELF
- 快捷键：`Ctrl+Alt+B` Build、`Ctrl+Alt+F` Flash、`Ctrl+Alt+K` Clean、`Ctrl+Alt+D` Debug、`Ctrl+Alt+S` Serial（仅在识别到工程时生效）

### 工程工具

- **新工程**：从模板复制，更新工程名、CMake `project()` 和 `launch.json` executable
- **Keil 导入**：按 `<Target>` 分块解析；多 Target 时先选择；读取 Device/TargetName/Define/IncludePath/分组文件，写 `stm32.project.json` 和 `.vscode/keil-import.json`；不生成完整 CMakeLists
- **多工程**：单根工作区递归发现嵌套 `stm32.project.json`（跳过 `build/.git/node_modules/Output/Listing`），支持状态栏切换
- **BSP**：每个 `BSP/<id>/` 包含 `bsp.json` 和 `bsp.cmake`；当前内置 F103VE/F103C8，新增同系列芯片优先新增 BSP 目录
- **examples**：`examples/` 提供六个可构建回归工程，包含多板 `MultiBoard` 目录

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
| F103VE BSP 模板编译 | 通过（`BSP/STM32F103VE`，Flash 17,696 B / RAM 2,400 B） |
| STM32F103C8 BSP 模板编译 | 通过（`BSP/STM32F103C8`，Flash 17,632 B / 64KB，RAM 2,400 B / 20KB） |
| examples 六个工程 | 通过（F103VE/C8 LED、UART、CAN、MultiBoard） |
| 外部短构建目录 | 通过（同一 SHA-1 哈希目录） |
| 多工程发现 | 单元测试通过，VS Code 端到端待验证 |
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

1. BSP 框架已落地，当前内置 `STM32F103VE` 和 `STM32F103C8`；F407/GD32/CW32 需要新增并验证各自 BSP。
2. Target/Probe 选择在 BSP 存在时才会切换 `BSP_ID`；没有 BSP 的芯片会被阻止，不会自动生成启动文件或链接脚本。
3. Keil 导入只做工程信息提取，不自动生成完整 CMakeLists。
4. 外部构建目录可以规避构建产物路径过长，但源码路径本身仍受 Windows/工具链限制；扩展不会自动修改注册表。
5. DAPLink 调试 halt 在当前硬件上失败，Debug/SVD/RTT/SWO 还不能作为已验证能力。
6. RTT 需要目标固件集成 SEGGER RTT；SWO 需要固件 ITM 支持。
