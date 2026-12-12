set(BSP_MCU_FLAGS -mcpu=cortex-m3 -mthumb -mfloat-abi=soft)

file(GLOB BSP_FWLIB_SOURCES CONFIGURE_DEPENDS
    "${PROJECT_SOURCE_DIR}/Libraries/FWlib/src/*.c"
)

set(BSP_SOURCES
    ${PROJECT_SOURCE_DIR}/Libraries/CMSIS/system_stm32f10x.c
    ${PROJECT_SOURCE_DIR}/Libraries/CMSIS/startup/startup_stm32f10x_md_gcc.S
    ${BSP_FWLIB_SOURCES}
)

set(BSP_INCLUDE_DIRS
    ${PROJECT_SOURCE_DIR}/Libraries/CMSIS
    ${PROJECT_SOURCE_DIR}/Libraries/FWlib/inc
)

set(BSP_DEFINITIONS
    STM32F10X_MD
    USE_STDPERIPH_DRIVER
)

set(BSP_LINKER_SCRIPT ${PROJECT_SOURCE_DIR}/ld/STM32F103C8_FLASH.ld)
