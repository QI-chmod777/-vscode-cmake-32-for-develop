# develop32 Profile

用于 STM32 开发的 VS Code Profile 参考配置。

## 文件

- `settings.json`：Profile 设置（CMake/Debug 路径自动解析；`C_Cpp.default.compilerPath` 需指向 ARM GCC，避免 MinGW 被误选）
- `extensions.json`：Profile 扩展状态快照（包含本机路径，不建议直接覆盖）
- `extensions.txt`：已安装扩展及版本清单

## 创建方式

1. `Ctrl+Shift+P` → `Profiles: Create Profile`
2. 名称：`develop32`
3. 切换到该 Profile
4. `Preferences: Open Profile Settings (JSON)`
5. 复制 `settings.json` 内容；工具链不在默认目录时设置 `stm32Workflow.toolsRoot`，同时把 `C_Cpp.default.compilerPath` 指向该工具链的 `arm-none-eabi-gcc.exe`

Profile 实际目录：

```text
%APPDATA%\Code\User\profiles\<profile-id>\
```

`<profile-id>` 在每台电脑上不同，不能直接复用固定哈希目录。

## 建议扩展

```text
ms-vscode.cpptools
ms-vscode.cmake-tools
marus25.cortex-debug
local.stm32-workflow
```

`local.stm32-workflow` 从 `packages/stm32-workflow-0.8.6.vsix` 安装。
