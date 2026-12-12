# STM32F103VE / STM32F103C8 CMake / VS Code 工程说明

本工程保留原 Keil `Project\RVMDK（uv5）` 工程不动，新增 CMake 构建。

## 参考项目

- `bmd-studio/stm32-for-vscode`：Build / Flash / Debug / Clean 命令与 CubeMX + Makefile 工作流（265 stars）
- `MYFSillyBa/auto-CMake`：F8 编译、F7 烧录、F6 调试与工作台按钮的本地 VS Code 扩展
- `csq66666666/vscode-stm32`：STM32CubeMX + CMake + Ninja + ARM GCC + OpenOCD + DAP-Link 教程

本工程没有直接安装第三方转换器，采用的本地扩展只封装本工程已有的 CMake/OpenOCD 命令。

## 泛用性测试结果

同目录 F407 工程在副本中完成验证（原始工程未修改）：

- F407 标准库：clean build 退出码 0，FLASH 28,868 B / 512 KB，RAM 5,160 B / 128 KB
- F407 HAL：clean build 退出码 0，FLASH 47,672 B / 512 KB，RAM 7,256 B / 128 KB

完整报告：`D:\vs code\tools\reports\02-generality.md`。
CW32/GD32 编译验证：`D:\vs code\tools\reports\04-cw32-gd32.md`。
当前 CMake 工程仍是按 F103 参数化的模板；F407/CW32/GD32 需要按报告中的参数化思路替换核心/FPU、芯片宏、启动文件、链接脚本和烧录配置。

## 目录

- `CMakeLists.txt`：源文件、头文件、编译/链接选项
- `BSP/STM32F103VE/bsp.json` / `BSP/STM32F103C8/bsp.json`：芯片、内存、OpenOCD、SVD 描述
- `BSP/STM32F103VE/bsp.cmake` / `BSP/STM32F103C8/bsp.cmake`：各芯片的编译参数、启动文件、外设库、链接脚本
- `CMakePresets.json`：`debug` / `release` / `debug-c8` / `release-c8`
- `cmake/arm-none-eabi.cmake`：ARM GCC 交叉编译工具链
- `ld/STM32F103VE_FLASH.ld`：512KB Flash / 64KB RAM 链接脚本
- `ld/STM32F103C8_FLASH.ld`：64KB Flash / 20KB RAM 链接脚本
- `Libraries/CMSIS/startup/startup_stm32f10x_hd_gcc.S` / `startup_stm32f10x_md_gcc.S`：GNU 汇编启动文件
- `.vscode/`：VS Code CMake、构建任务和 DAPLink 调试配置

## VS Code 按钮

`develop32` Profile 已安装本地扩展 `local.stm32-workflow`，底部状态栏提供：

- `Build`：编译当前工程
- `Flash`：编译并烧录
- `Clean`：清理构建目录
- `Debug`：启动 DAPLink 调试
- `Select Port` / `COM3`：选择串口；点击后可选串口、波特率、行尾、时间戳或打开串口监视器
- `$(chip)`：选择目标芯片和烧录探针
- `$(dashboard)`：显示 Flash/RAM 使用率
- 多工程时显示工程切换按钮

资源管理器标题栏和 C/C++ 编辑器标题栏也提供 `Build` / `Flash` 按钮。
扩展安装包：`D:\vs code\tools\stm32-workflow-0.8.4.vsix`

串口操作：

1. 点击状态栏 `Select Port`，从列表选择串口（显示设备名和厂商）
2. 再点击同一个按钮，可切换波特率、行尾、时间戳或打开串口监视器
3. 选择结果保存在当前工程的 `stm32.project.json`，不同工程互不影响

调试配置：

- 主配置包含 `svdFile`，调试后可在 `XPERIPHERALS` 查看外设寄存器
- `DAPLink: STM32F103VE (RTT)`：需要目标固件集成 SEGGER RTT
- `DAPLink: STM32F103VE (SWO)`：需要目标固件开启 ITM/SWO

按钮通过 VSIX 内置的 `scripts/stm32-workflow.ps1` 执行（找不到时回退到工具链目录），目标信息从项目根目录的 `stm32.project.json` 读取：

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
    "svdFile": "Doc/STM32F103xx.svd",
    "memory": {
        "flash": 524288,
        "ram": 65536
    },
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

后续换 F407 等工程时，复制这个文件并把 `name`、`openocdTarget` 改成对应值即可。

## 构建

在 VS Code 中使用 `develop32` Profile 打开本目录，然后：

1. `CMake: Select a Kit` 选择 `arm-none-eabi-gcc`
2. `CMake: Configure` 选择 `debug`
3. `CMake: Build`

命令行等价于：

```powershell
cmake --preset debug
cmake --build --preset debug
```

产物：

- `build\STM32F103VE\debug\stm32f103_can.elf`
- `build\STM32F103VE\debug\stm32f103_can.hex`
- `build\STM32F103VE\debug\stm32f103_can.bin`
- `build\STM32F103VE\debug\stm32f103_can.map`

## 烧录

DAPLink 使用 CMSIS-DAP：

```powershell
openocd -s "D:\vs code\tools\openocd\openocd\scripts" `
  -f interface/cmsis-dap.cfg -f target/stm32f1x.cfg `
  -c "transport select swd" `
  -c "adapter speed 100" `
  -c "reset_config srst_only srst_nogate connect_assert_srst" `
  -c "program build/STM32F103VE/debug/stm32f103_can.elf verify reset exit"
```

也可以在 VS Code 任务里运行 `OpenOCD: flash`。

## 烧录排查

本板实测需要 DAPLink 的 `NRST` 接到目标板 `NRST`，并使用：

```text
reset_config srst_only srst_nogate connect_assert_srst
```

否则会出现 `cannot read IDR` 或 `timed out while waiting for target halted`。

如果 OpenOCD 已经识别到 CMSIS-DAP，但报：

```text
Error: Error connecting DP: cannot read IDR
```

说明 DAPLink 本身和驱动正常，问题在目标板一侧，优先检查：

- 目标板 3.3V 电源是否正常
- DAPLink `GND` 与目标板 `GND` 是否共地
- `SWDIO` 是否接 `PA13`、`SWCLK` 是否接 `PA14`
- `SWDIO`/`SWCLK` 是否接反
- `NRST` 是否被外部拉低；未接 NRST 时不要启用 srst
- `BOOT0` 是否为低电平（从 Flash 启动）

## 目标参数

- MCU：STM32F103VET6，Cortex-M3
- Flash：512KB，起始 `0x08000000`
- RAM：64KB，起始 `0x20000000`
- 标准外设库：`STM32F10X_HD` + `USE_STDPERIPH_DRIVER`
- 启动文件：`startup_stm32f10x_hd_gcc.S`
