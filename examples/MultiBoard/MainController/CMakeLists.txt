cmake_minimum_required(VERSION 3.22)
project(main_controller C ASM)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)

option(STM32_PRINTF_FLOAT "Enable newlib-nano float formatting" ON)

set(BSP_ID "STM32F103VE" CACHE STRING "BSP id")
if(NOT BSP_ID MATCHES "^[A-Za-z0-9_-]+$")
    message(FATAL_ERROR "Invalid BSP_ID '${BSP_ID}': expected ^[A-Za-z0-9_-]+$")
endif()

set(BSP_DIR "${CMAKE_CURRENT_SOURCE_DIR}/BSP/${BSP_ID}")
set(BSP_JSON "${BSP_DIR}/bsp.json")
set(BSP_CMAKE "${BSP_DIR}/bsp.cmake")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${BSP_JSON}")
if(NOT EXISTS "${BSP_JSON}" OR NOT EXISTS "${BSP_CMAKE}")
    message(FATAL_ERROR "BSP not found: ${BSP_DIR}")
endif()

file(READ "${BSP_JSON}" BSP_JSON_CONTENT)
string(JSON BSP_JSON_ID ERROR_VARIABLE BSP_JSON_ERROR GET "${BSP_JSON_CONTENT}" id)
if(NOT BSP_JSON_ERROR STREQUAL "NOTFOUND")
    message(FATAL_ERROR "Invalid BSP JSON '${BSP_JSON}': ${BSP_JSON_ERROR}")
endif()
string(TOLOWER "${BSP_ID}" BSP_ID_LOWER)
string(TOLOWER "${BSP_JSON_ID}" BSP_JSON_ID_LOWER)
if(NOT "${BSP_ID_LOWER}" STREQUAL "${BSP_JSON_ID_LOWER}")
    message(FATAL_ERROR "BSP JSON id '${BSP_JSON_ID}' does not match BSP_ID '${BSP_ID}'")
endif()
string(JSON BSP_CORE ERROR_VARIABLE BSP_JSON_ERROR GET "${BSP_JSON_CONTENT}" core)
if(NOT BSP_JSON_ERROR STREQUAL "NOTFOUND")
    message(FATAL_ERROR "Invalid BSP JSON '${BSP_JSON}': ${BSP_JSON_ERROR}")
endif()
if(BSP_CORE STREQUAL "")
    message(FATAL_ERROR "BSP JSON core is required: ${BSP_JSON}")
endif()

include("${BSP_CMAKE}")

foreach(BSP_REQUIRED_VAR BSP_MCU_FLAGS BSP_SOURCES BSP_INCLUDE_DIRS BSP_DEFINITIONS BSP_LINKER_SCRIPT)
    if(NOT DEFINED ${BSP_REQUIRED_VAR} OR "${${BSP_REQUIRED_VAR}}" STREQUAL "")
        message(FATAL_ERROR "${BSP_REQUIRED_VAR} must be defined and nonempty by ${BSP_CMAKE}")
    endif()
endforeach()
if(NOT EXISTS "${BSP_LINKER_SCRIPT}")
    message(FATAL_ERROR "BSP linker script does not exist: ${BSP_LINKER_SCRIPT}")
endif()

string(JOIN " " BSP_MCU_FLAGS_STRING ${BSP_MCU_FLAGS})
foreach(BSP_REQUIRED_FLAG "-mcpu=" "-mthumb" "-mfloat-abi=" "-mcpu=${BSP_CORE}")
    string(FIND "${BSP_MCU_FLAGS_STRING}" "${BSP_REQUIRED_FLAG}" BSP_FLAG_POS)
    if(BSP_FLAG_POS EQUAL -1)
        message(FATAL_ERROR "BSP_MCU_FLAGS must contain ${BSP_REQUIRED_FLAG}")
    endif()
endforeach()

set(BSP_STARTUP_SOURCES)
foreach(BSP_SOURCE IN LISTS BSP_SOURCES)
    if(NOT EXISTS "${BSP_SOURCE}")
        message(FATAL_ERROR "BSP source does not exist: ${BSP_SOURCE}")
    endif()
    get_filename_component(BSP_SOURCE_NAME "${BSP_SOURCE}" NAME)
    if(BSP_SOURCE_NAME MATCHES "^startup_.*_gcc\\.[sS]$")
        list(APPEND BSP_STARTUP_SOURCES "${BSP_SOURCE}")
    endif()
endforeach()
foreach(BSP_INCLUDE_DIR IN LISTS BSP_INCLUDE_DIRS)
    if(NOT IS_DIRECTORY "${BSP_INCLUDE_DIR}")
        message(FATAL_ERROR "BSP include directory does not exist: ${BSP_INCLUDE_DIR}")
    endif()
endforeach()
list(LENGTH BSP_STARTUP_SOURCES BSP_STARTUP_COUNT)
if(NOT BSP_STARTUP_COUNT EQUAL 1)
    message(FATAL_ERROR "BSP must provide exactly one startup_.*_gcc.[sS] source; found ${BSP_STARTUP_COUNT}")
endif()
list(GET BSP_STARTUP_SOURCES 0 BSP_STARTUP_SOURCE)
file(READ "${BSP_STARTUP_SOURCE}" BSP_STARTUP_CONTENT)
string(TOLOWER "${BSP_STARTUP_CONTENT}" BSP_STARTUP_CONTENT_LOWER)
string(TOLOWER ".cpu ${BSP_CORE}" BSP_CPU_DIRECTIVE)
string(FIND "${BSP_STARTUP_CONTENT_LOWER}" "${BSP_CPU_DIRECTIVE}" BSP_CPU_POS)
if(BSP_CPU_POS EQUAL -1)
    message(FATAL_ERROR "BSP startup must contain '${BSP_CPU_DIRECTIVE}': ${BSP_STARTUP_SOURCE}")
endif()

message(STATUS "BSP ID: ${BSP_ID}")
message(STATUS "MCU Flags: ${BSP_MCU_FLAGS_STRING}")
message(STATUS "Link Script: ${BSP_LINKER_SCRIPT}")
message(STATUS "Build Dir: ${CMAKE_CURRENT_BINARY_DIR}")

set(USER_SOURCES
    User/main.c
    User/stm32f10x_it.c
    User/Hardware/Vofa/vofa.c
    User/Hardware/UART/uart.c
    User/Hardware/CAN/can.c
    User/syscalls.c
)

set(APP_SOURCES
    ${USER_SOURCES}
    ${BSP_SOURCES}
)

add_executable(${PROJECT_NAME} ${APP_SOURCES})
set_target_properties(${PROJECT_NAME} PROPERTIES SUFFIX ".elf")
set_property(TARGET ${PROJECT_NAME} APPEND PROPERTY LINK_DEPENDS "${BSP_LINKER_SCRIPT}")

set_source_files_properties(${USER_SOURCES} PROPERTIES
    COMPILE_OPTIONS "-Wpedantic;-Wshadow;-Wformat=2;-Werror=return-type"
)

target_include_directories(${PROJECT_NAME} PRIVATE
    User
    User/Hardware/Vofa
    User/Hardware/UART
    User/Hardware/CAN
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
    --specs=nano.specs
    --specs=nosys.specs
    -Wl,-z,noexecstack
)

if(STM32_PRINTF_FLOAT)
    target_link_options(${PROJECT_NAME} PRIVATE -u _printf_float)
endif()

add_custom_command(TARGET ${PROJECT_NAME} POST_BUILD
    BYPRODUCTS
        "${CMAKE_CURRENT_BINARY_DIR}/${PROJECT_NAME}.hex"
        "${CMAKE_CURRENT_BINARY_DIR}/${PROJECT_NAME}.bin"
    WORKING_DIRECTORY "$<TARGET_FILE_DIR:${PROJECT_NAME}>"
    COMMAND ${CMAKE_OBJCOPY} -O ihex $<TARGET_FILE_NAME:${PROJECT_NAME}> ${PROJECT_NAME}.hex
    COMMAND ${CMAKE_OBJCOPY} -O binary $<TARGET_FILE_NAME:${PROJECT_NAME}> ${PROJECT_NAME}.bin
    COMMAND ${CMAKE_SIZE} $<TARGET_FILE_NAME:${PROJECT_NAME}>
    COMMENT "Generating HEX/BIN and size report"
    VERBATIM
)
