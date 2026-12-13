set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR arm)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)

set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_PACKAGE ONLY)

set(TOOLCHAIN_PREFIX arm-none-eabi-)
set(STM32_DEFAULT_TOOLS_ROOT "D:/vs code/tools")
set(TOOLCHAIN_ROOT "")
set(NINJA_HINTS "")

if(DEFINED ENV{STM32_TOOLS_ROOT} AND NOT "$ENV{STM32_TOOLS_ROOT}" STREQUAL "")
  set(TOOLCHAIN_ROOT "$ENV{STM32_TOOLS_ROOT}/gcc-arm-none-eabi/bin")
  set(NINJA_HINTS "$ENV{STM32_TOOLS_ROOT}/ninja")
elseif(EXISTS "${STM32_DEFAULT_TOOLS_ROOT}/gcc-arm-none-eabi/bin/${TOOLCHAIN_PREFIX}gcc.exe"
       AND EXISTS "${STM32_DEFAULT_TOOLS_ROOT}/ninja/ninja.exe"
       AND EXISTS "${STM32_DEFAULT_TOOLS_ROOT}/cmake/bin/cmake.exe")
  set(TOOLCHAIN_ROOT "${STM32_DEFAULT_TOOLS_ROOT}/gcc-arm-none-eabi/bin")
  set(NINJA_HINTS "${STM32_DEFAULT_TOOLS_ROOT}/ninja")
else()
  find_program(ARM_NONE_EABI_GCC NAMES arm-none-eabi-gcc.exe arm-none-eabi-gcc)
  if(ARM_NONE_EABI_GCC)
    get_filename_component(TOOLCHAIN_ROOT "${ARM_NONE_EABI_GCC}" DIRECTORY)
  endif()
endif()

if(NINJA_HINTS)
  find_program(CMAKE_MAKE_PROGRAM NAMES ninja.exe ninja HINTS "${NINJA_HINTS}" NO_DEFAULT_PATH)
else()
  find_program(CMAKE_MAKE_PROGRAM NAMES ninja.exe ninja)
endif()

set(STM32_MISSING_TOOLS "")
if(NOT EXISTS "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}gcc.exe")
  list(APPEND STM32_MISSING_TOOLS "arm-none-eabi-gcc (${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}gcc.exe)")
endif()
if(NOT CMAKE_MAKE_PROGRAM)
  list(APPEND STM32_MISSING_TOOLS "ninja")
endif()
if(STM32_MISSING_TOOLS)
  list(JOIN STM32_MISSING_TOOLS ", " STM32_MISSING_TOOLS_TEXT)
  message(FATAL_ERROR
    "STM32 toolchain incomplete: missing ${STM32_MISSING_TOOLS_TEXT}. "
    "Set STM32_TOOLS_ROOT, add the tools to PATH, or install them to ${STM32_DEFAULT_TOOLS_ROOT} "
    "(layout: cmake/bin, ninja, gcc-arm-none-eabi/bin, openocd/bin + openocd/openocd/scripts). "
    "Any following CMake errors about CMAKE_MAKE_PROGRAM or the compilers are consequences of this.")
endif()

set(CMAKE_C_COMPILER   "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}gcc.exe")
set(CMAKE_ASM_COMPILER "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}gcc.exe")
set(CMAKE_CXX_COMPILER "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}g++.exe")
set(CMAKE_AR           "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}ar.exe")
set(CMAKE_OBJCOPY      "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}objcopy.exe")
set(CMAKE_OBJDUMP      "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}objdump.exe")
set(CMAKE_SIZE         "${TOOLCHAIN_ROOT}/${TOOLCHAIN_PREFIX}size.exe")
