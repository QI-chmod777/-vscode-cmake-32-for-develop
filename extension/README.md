# STM32 Workflow 扩展源码

版本：`0.8.10`

## 文件

- `extension.js`：状态栏和命令实现
- `lib/`：目标、工具链、构建上下文、调试配置等纯函数
- `scripts/stm32-workflow.ps1`：随 VSIX 打包的工作流脚本
- `package.json`：扩展清单
- `extension.vsixmanifest`：VSIX 清单
- `[Content_Types].xml`：VSIX 内容类型

## 功能

```text
Build  Flash  Clean  Debug  🔌 Select Port
```

- 编译、烧录、清理、DAPLink 调试
- 串口选择、波特率、行尾、时间戳、自动重连、串口监视器
- 每个工程独立保存串口和烧录配置到 `stm32.project.json`
- 烧录探针/传输方式/速率/校验/复位配置
- 工具链环境检查（路径 + `--version`，区分缺失和无效）
- Debug 前检查 ELF，必要时自动编译；只使用当前 BSP 构建目录的 ELF
- Flash/RAM 使用率（`arm-none-eabi-size -A`，按已分配 section 计算）
- Target / Probe 快速选择，BSP 文件和配置校验
- 多工程自动发现与切换（单根工作区内递归查找，支持父子工程）
- 从模板新建工程、导入 Keil `.uvprojx` 信息（保留已有工程名，区分目标级/文件级参数）
- 目标芯片无 BSP、BSP 校验失败或 device/bsp 不一致时阻止 Build/Flash/Debug
- 快捷键：`Ctrl+Alt+B` / `F` / `K` / `D` / `S`
- SVD 外设文件入口、RTT/SWO 调试配置

## 构建 VSIX

在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-extension.ps1
```

或者使用已有的 `packages/stm32-workflow-0.8.10.vsix`。

## 脚本路径

扩展优先使用 VSIX 内置脚本，其次使用环境变量和工具链目录：

```text
<extension>/scripts/stm32-workflow.ps1
%STM32_WORKFLOW_SCRIPT%
<STM32_TOOLS_ROOT>/stm32-workflow/stm32-workflow.ps1
```
