# develop32 Profile

用于 STM32 开发的 VS Code Profile 参考配置。

## 文件

- `settings.json`：Profile 设置（CMake Tools 提供 IntelliSense 配置；不写死工具链绝对路径）
- `keybindings.json`：可选，把 F5 绑定到 `stm32Workflow.debug` 的示例
- `extensions.txt`：作者本机的完整扩展快照（含无关插件），仅作记录，不要整份照装
- `extensions.json`：Profile 扩展状态快照（包含本机路径，不建议直接覆盖）

## 创建方式

1. `Ctrl+Shift+P` → `Profiles: Create Profile`
2. 名称：`develop32`
3. 切换到该 Profile
4. `Preferences: Open Profile Settings (JSON)`
5. 复制 `settings.json` 内容；工具链不在 PATH 上时设置 `stm32Workflow.toolsRoot` 或环境变量 `STM32_TOOLS_ROOT`

Profile 实际目录：

```text
%APPDATA%\Code\User\profiles\<profile-id>\
```

`<profile-id>` 在每台电脑上不同，不能直接复用固定哈希目录。

## 必需扩展

```text
ms-vscode.cpptools
ms-vscode.cmake-tools
marus25.cortex-debug
local.stm32-workflow
mcu-debug.peripheral-viewer   # SVD 外设寄存器视图，可选
```

`local.stm32-workflow` 从 `packages/stm32-workflow-<version>.vsix` 安装；当前仓库版本见 `extension/package.json`。安装脚本需要 `code` 命令行在 PATH 中，并且 `develop32` Profile 已创建。
