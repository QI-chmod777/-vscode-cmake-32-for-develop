cmake_minimum_required(VERSION 3.22)
project(main_controller C ASM)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

set(BSP_ID "STM32F103VE" CACHE STRING "BSP id")
set(BSP_DIR "${CMAKE_CURRENT_SOURCE_DIR}/BSP/${BSP_ID}")
if(NOT EXISTS "${BSP_DIR}/bsp.cmake")
    message(FATAL_ERROR "BSP not found: ${BSP_DIR}")
endif()
include("${BSP_DIR}/bsp.cmake")

set(APP_SOURCES
    User/main.c
    User/stm32f10x_it.c
    User/Hardware/Vofa/vofa.c
    User/Hardware/UART/uart.c
    User/Hardware/can/can.c
    ${BSP_SOURCES}
)

add_executable(${PROJECT_NAME} ${APP_SOURCES})
set_target_properties(${PROJECT_NAME} PROPERTIES SUFFIX ".elf")

target_include_directories(${PROJECT_NAME} PRIVATE
    User
    User/Hardware/Vofa
    User/Hardware/UART
    User/Hardware/can
    ${BSP_INCLUDE_DIRS}
)

target_compile_definitions(${PROJECT_NAME} PRIVATE
    ${BSP_DEFINITIONS}
)

target_link_libraries(${PROJECT_NAME} PRIVATE m)

target_compile_options(${PROJECT_NAME} PRIVATE
    ${BSP_MCU_FLAGS}
    -ffunction-sections
    -fdata-sections
    -Wall
    -Wextra
    $<$<CONFIG:Debug>:-Og>
    $<$<CONFIG:Debug>:-g3>
    $<$<CONFIG:Release>:-Os>
)

target_link_options(${PROJECT_NAME} PRIVATE
    ${BSP_MCU_FLAGS}
    -T${BSP_LINKER_SCRIPT}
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

