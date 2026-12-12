# BSP 目录

每个芯片一个子目录，目录名应与 `bsp.json` 的 `id` 一致。

```text
BSP/
├── STM32F103VE/
│   ├── bsp.json     # 扩展读取的芯片/内存/OpenOCD/SVD 描述
│   └── bsp.cmake    # CMake 读取的编译参数、启动文件、链接脚本
└── STM32F103C8/
    ├── bsp.json
    └── bsp.cmake
```

`bsp.cmake` 需要提供：

- `BSP_MCU_FLAGS`：`-mcpu`、`-mthumb`、浮点参数
- `BSP_SOURCES`：启动文件、System 文件、外设库源文件
- `BSP_INCLUDE_DIRS`：CMSIS 和外设库头文件目录
- `BSP_DEFINITIONS`：芯片宏和外设库宏
- `BSP_LINKER_SCRIPT`：链接脚本

扩展会校验上述变量和 `bsp.json` 的 `id`、`memory`、`openocd.target`、`svd`。校验失败时该 BSP 不会出现在目标列表中，Build/Flash/Debug 会直接报错。

新增芯片时复制一个现有 BSP 目录，修改上述变量和 `bsp.json`，再在 `stm32.project.json` 中把 `bsp` 改成新目录名。不要直接修改扩展的 `TARGETS` 数组。
