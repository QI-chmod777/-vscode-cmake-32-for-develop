'use strict';

const fs = require('fs');
const path = require('path');

function resolveToolsRoot(options) {
    const exists = options.exists || fs.existsSync;
    const candidates = [
        options.projectRoot,
        options.envRoot,
        options.settingRoot,
        ...(options.defaults || [])
    ].filter(Boolean);
    return candidates.find((candidate) => exists(candidate)) ||
        options.settingRoot ||
        options.envRoot ||
        candidates[0] ||
        '';
}

function createToolchain(root) {
    return {
        root,
        cmake: path.join(root, 'cmake', 'bin', 'cmake.exe'),
        ninja: path.join(root, 'ninja', 'ninja.exe'),
        gcc: path.join(root, 'gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gcc.exe'),
        gdb: path.join(root, 'gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gdb.exe'),
        armBin: path.join(root, 'gcc-arm-none-eabi', 'bin'),
        size: path.join(root, 'gcc-arm-none-eabi', 'bin', 'arm-none-eabi-size.exe'),
        openocd: path.join(root, 'openocd', 'bin', 'openocd.exe'),
        openocdScripts: path.join(root, 'openocd', 'openocd', 'scripts'),
        workflowScript: path.join(root, 'stm32-workflow', 'stm32-workflow.ps1')
    };
}

module.exports = { resolveToolsRoot, createToolchain };
