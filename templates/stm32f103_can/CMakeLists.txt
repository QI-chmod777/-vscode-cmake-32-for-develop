cmake_minimum_required(VERSION 3.22)
project(stm32f103_can C ASM)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

set(MCU_FLAGS -mcpu=cortex-m3 -mthumb -mfloat-abi=soft)

file(GLOB FWLIB_SOURCES CONFIGURE_DEPENDS
    "${CMAKE_CURRENT_SOURCE_DIR}/Libraries/FWlib/src/*.c"
)

set(APP_SOURCES
    User/main.c
    User/stm32f10x_it.c
    User/Hardware/Vofa/vofa.c
    User/Hardware/UART/uart.c
    User/Hardware/can/can.c
    Libraries/CMSIS/system_stm32f10x.c
    Libraries/CMSIS/startup/startup_stm32f10x_hd_gcc.S
    ${FWLIB_SOURCES}
)

add_executable(${PROJECT_NAME} ${APP_SOURCES})
set_target_properties(${PROJECT_NAME} PROPERTIES SUFFIX ".elf")

target_include_directories(${PROJECT_NAME} PRIVATE
    Libraries/CMSIS
    Libraries/FWlib/inc
    User
    User/Hardware/Vofa
    User/Hardware/UART
    User/Hardware/can
)

target_compile_definitions(${PROJECT_NAME} PRIVATE
    STM32F10X_HD
    USE_STDPERIPH_DRIVER
)

target_link_libraries(${PROJECT_NAME} PRIVATE m)

target_compile_options(${PROJECT_NAME} PRIVATE
    ${MCU_FLAGS}
    -ffunction-sections
    -fdata-sections
    -Wall
    -Wextra
    $<$<CONFIG:Debug>:-Og>
    $<$<CONFIG:Debug>:-g3>
    $<$<CONFIG:Release>:-Os>
)

target_link_options(${PROJECT_NAME} PRIVATE
    ${MCU_FLAGS}
    -T${CMAKE_CURRENT_SOURCE_DIR}/ld/STM32F103VE_FLASH.ld
    -Wl,--gc-sections
    -Wl,-Map=${PROJECT_NAME}.map
    -Wl,--print-memory-usage
    -Wl,--no-warn-rwx-segments
    -u _printf_float
    --specs=nano.specs
    --specs=nosys.specs
)

add_custom_command(TARGET ${PROJECT_NAME} POST_BUILD
    BYPRODUCTS
        "${CMAKE_CURRENT_BINARY_DIR}/${PROJECT_NAME}.hex"
        "${CMAKE_CURRENT_BINARY_DIR}/${PROJECT_NAME}.bin"
        "${CMAKE_CURRENT_BINARY_DIR}/${PROJECT_NAME}.map"
    WORKING_DIRECTORY "$<TARGET_FILE_DIR:${PROJECT_NAME}>"
    COMMAND ${CMAKE_OBJCOPY} -O ihex $<TARGET_FILE_NAME:${PROJECT_NAME}> ${PROJECT_NAME}.hex
    COMMAND ${CMAKE_OBJCOPY} -O binary $<TARGET_FILE_NAME:${PROJECT_NAME}> ${PROJECT_NAME}.bin
    COMMAND ${CMAKE_SIZE} $<TARGET_FILE_NAME:${PROJECT_NAME}>
    COMMENT "Generating HEX/BIN and size report"
)
