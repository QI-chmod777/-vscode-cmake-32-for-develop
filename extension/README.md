# STM32 Workflow 扩展源码

版本：`0.3.1`

## 文件

- `extension.js`：状态栏和命令实现
- `package.json`：扩展清单
- `extension.vsixmanifest`：VSIX 清单
- `[Content_Types].xml`：VSIX 内容类型

## 功能

```text
Build  Flash  Clean  Debug  🔌 Select Port
```

- 编译、烧录、清理、DAPLink 调试
- 串口选择、波特率选择、串口监视器
- 每个工程独立保存串口配置到 `stm32.project.json`

## 构建 VSIX

在仓库根目录运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-extension.ps1
```

或者使用已有的 `packages/stm32-workflow-0.3.1.vsix`。

## 脚本路径

默认脚本路径：

```text
D:\vs code\tools\stm32-workflow\stm32-workflow.ps1
```

可用环境变量覆盖：

```powershell
$env:STM32_WORKFLOW_SCRIPT = 'D:\your-tools\stm32-workflow\stm32-workflow.ps1'
```
