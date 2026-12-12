# STM32 Workflow 示例工程

这些工程用于回归和工作流演示，均可直接用 `scripts/stm32-workflow.ps1` 构建。

| 工程 | BSP | 用途 |
|---|---|---|
| `01_F103VE_LED` | STM32F103VE | GPIO 闪烁 |
| `02_F103C8_LED` | STM32F103C8 | C8 BSP/启动文件/64K+20K 链接脚本验证 |
| `03_F103VE_UART` | STM32F103VE | USART1 PA9/PA10 发送 |
| `04_F103VE_CAN` | STM32F103VE | 原 CAN 回环应用 |
| `MultiBoard/MainController` | STM32F103VE | 多板工程主控 |
| `MultiBoard/SubController` | STM32F103C8 | 多板工程从控 |

## 构建

```powershell
powershell -ExecutionPolicy Bypass -File ..\..\scripts\stm32-workflow.ps1 `
  -Action build -ProjectRoot .\01_F103VE_LED
```

或打开 `examples` 父目录，用 `develop32` Profile 的状态栏切换工程后点击 Build。

## MultiBoard

`MultiBoard` 根目录故意不放 `stm32.project.json`，只放两个子工程，用于验证单根工作区递归发现：

```text
MultiBoard/
├── MainController/
│   └── stm32.project.json
└── SubController/
    └── stm32.project.json
```
