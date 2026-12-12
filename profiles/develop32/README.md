# develop32 Profile

用于 STM32 开发的 VS Code Profile 参考配置。

## 文件

- `settings.json`：Profile 设置（只保留可复用设置；工具链路径需要按本机修改）
- `extensions.json`：Profile 扩展状态快照（包含本机路径，不建议直接覆盖）
- `extensions.txt`：已安装扩展及版本清单

## 创建方式

1. `Ctrl+Shift+P` → `Profiles: Create Profile`
2. 名称：`develop32`
3. 切换到该 Profile
4. `Preferences: Open Profile Settings (JSON)`
5. 复制 `settings.json` 内容，替换工具链路径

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

`local.stm32-workflow` 从 `packages/stm32-workflow-0.5.0.vsix` 安装。
