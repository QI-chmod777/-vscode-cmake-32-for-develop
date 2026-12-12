# 硬件验证记录

日期：2026-12-12  
工程：`stm32f103_can`（STM32F103VET6）  
调试器：DAPLink / CMSIS-DAP  
串口：CH340

## 设备识别

### DAPLink

OpenOCD 识别结果：

```text
CMSIS-DAP: FW Version = 2.0.0
SWD DPIDR 0x1ba01477
[stm32f1x.cpu] Cortex-M3 r1p1 processor detected
target has 6 breakpoints, 4 watchpoints
```

### CH340

```text
USB-SERIAL CH340 (COM3)
VID_1A86
PID_7523
```

COM3 可以正常打开，115200 8N1。

## 验证结果

### 编译

```text
BUILD_EXIT=0
text 17228 B
data 468 B
bss 1940 B
Flash 17696 B / 524288 B = 3.38%
RAM 2408 B / 65536 B = 3.67%
```

### 烧录

```text
FLASH_EXIT=0
** Programming Started **
** Programming Finished **
** Verify Started **
** Verified OK **
** Resetting Target **
```

OpenOCD 提示：

```text
device id = 0x10036414
STM32 flash size failed, probe inaccurate - assuming 512k flash
flash size = 512 KiB
```

这是 OpenOCD 读取 Flash 容量失败的警告；实际按 512 KB 擦写并校验成功。

### 调试

OpenOCD 可以连接目标并完成 CPU 识别，但 `halt` 失败：

```text
target was in unknown state when halt was requested
external reset detected
Halt timed out
Error: timed out while waiting for target halted
```

尝试过 `halt`、`reset halt` 和多种 `reset_config`，问题相同。当前不能确认 Cortex-Debug 能正常停在断点；需要检查 NRST 接线、目标板复位电路或换一个 DAPLink 测试。

### 串口

串口监视器可以启动：

```text
==> serial COM3 @ 115200 8N1 (Ctrl+C to stop)
```

连续读取 3 秒没有数据。原因不是 CH340：当前 `User/main.c` 只执行 CAN loopback，没有调用 `UART_Init` / `UART_Send*`，所以没有串口输出可验证。

### SVD

`Doc/STM32F103xx.svd` 已加载：

```text
Device: STM32F103xx
Version: 1.3
Peripherals: 53
```

`launch.json` 已配置：

```json
"svdFile": "${workspaceFolder}/Doc/STM32F103xx.svd"
```

实际 `XPERIPHERALS` 视图需要 Cortex-Debug 正常 halt 后才能验证；当前 halt 未通过。

### RTT / SWO

已提供：

```text
DAPLink: STM32F103VE (RTT)
DAPLink: STM32F103VE (SWO)
```

当前固件没有 SEGGER RTT 或 ITM/SWO 输出代码，因此无法做实际数据验证；需要目标固件加入相应 instrumentation，且 SWO 需要探针支持。

## 结论

- DAPLink 烧录：**通过**
- 编译和 Flash/RAM 统计：**通过**
- DAPLink OpenOCD 连接：**通过**
- DAPLink halt/断点调试：**失败，待排查**
- CH340 识别和串口监视器启动：**通过**
- 串口业务输出：**无输出，当前固件未启用 UART**
- SVD 文件和配置：**通过**
- SVD 实际界面、RTT/SWO 实际输出：**待调试链路修复/固件支持**
