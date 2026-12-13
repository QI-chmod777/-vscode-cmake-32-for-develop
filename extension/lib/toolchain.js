'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const BUILD_TOOLS = [
    ['cmake', 'bin', 'cmake.exe'],
    ['ninja', 'ninja.exe'],
    ['gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gcc.exe']
];

function isToolchainRoot(root, exists = fs.existsSync) {
    if (!root) {
        return false;
    }
    return BUILD_TOOLS.every((parts) => exists(path.join(root, ...parts)));
}

function resolveToolsRoot(options) {
    const exists = options.exists || fs.existsSync;
    const explicit = [options.projectRoot, options.envRoot, options.settingRoot].find(Boolean);
    if (explicit) {
        // An explicit but wrong path must produce a concrete missing-tool error,
        // not silently select a different toolchain.
        return explicit;
    }
    const candidates = [options.detectedRoot, ...(options.defaults || [])].filter(Boolean);
    // A directory that merely exists is not a toolchain; an unusable guess would
    // surface later as a missing-tool error for a path the user never configured.
    return candidates.find((candidate) => isToolchainRoot(candidate, exists)) || '';
}

function detectToolsRootFromPath(pathValue = process.env.PATH, exists = fs.existsSync) {
    for (const directory of String(pathValue || '').split(path.delimiter).filter(Boolean)) {
        if (!exists(path.join(directory, 'cmake.exe'))) {
            continue;
        }
        const candidate = path.resolve(directory, '..', '..');
        if (isToolchainRoot(candidate, exists)) {
            return candidate;
        }
    }
    return '';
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

function defaultRunner(file, args) {
    return new Promise((resolve, reject) => {
        execFile(file, args, { timeout: 5000, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                error.output = `${stdout || ''}${stderr || ''}`;
                reject(error);
                return;
            }
            resolve(`${stdout || ''}${stderr || ''}`);
        });
    });
}

async function inspectTools(definitions, options = {}) {
    const exists = options.exists || fs.existsSync;
    const run = options.run || defaultRunner;
    const results = [];
    for (const definition of definitions) {
        if (!exists(definition.path)) {
            results.push({ ...definition, status: 'missing' });
            continue;
        }
        if (definition.kind === 'dir' || !definition.versionArgs) {
            results.push({ ...definition, status: 'ok', version: '' });
            continue;
        }
        try {
            const output = await run(definition.path, definition.versionArgs);
            results.push({ ...definition, status: 'ok', version: String(output).split(/\r?\n/).find(Boolean) || '' });
        } catch (error) {
            const output = String(error.output || '');
            if (definition.versionPattern && new RegExp(definition.versionPattern, 'i').test(output)) {
                results.push({ ...definition, status: 'ok', version: output.split(/\r?\n/).find(Boolean) || '' });
            } else {
                results.push({ ...definition, status: 'invalid', error: error.message });
            }
        }
    }
    return results;
}

module.exports = { resolveToolsRoot, detectToolsRootFromPath, isToolchainRoot, createToolchain, inspectTools };