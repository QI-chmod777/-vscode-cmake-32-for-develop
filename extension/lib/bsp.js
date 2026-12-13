'use strict';

const fs = require('fs');
const path = require('path');

const REQUIRED_FIELDS = ['id', 'vendor', 'family', 'core', 'library'];
const REQUIRED_CMAKE_VARIABLES = [
    'BSP_MCU_FLAGS',
    'BSP_SOURCES',
    'BSP_INCLUDE_DIRS',
    'BSP_DEFINITIONS',
    'BSP_LINKER_SCRIPT'
];

function hasBspDirectory(root) {
    try {
        return fs.statSync(path.join(root, 'BSP')).isDirectory();
    } catch {
        return false;
    }
}

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function validateBsp(root, directoryName) {
    const directory = path.join(root, 'BSP', directoryName);
    const descriptor = path.join(directory, 'bsp.json');
    const errors = [];
    if (!/^[A-Za-z0-9_-]+$/.test(directoryName)) {
        return { id: directoryName, directory, target: undefined, errors: [`非法 BSP id: ${directoryName}`] };
    }
    let bsp;
    try {
        bsp = readJson(descriptor);
    } catch (error) {
        return { id: directoryName, directory, target: undefined, errors: [`bsp.json 无法读取: ${error.message}`] };
    }
    if (!bsp || typeof bsp !== 'object' || Array.isArray(bsp)) {
        return { id: directoryName, directory, target: undefined, errors: ['bsp.json 必须是 JSON 对象'] };
    }
    for (const field of REQUIRED_FIELDS) {
        if (!bsp[field] || typeof bsp[field] !== 'string') {
            errors.push(`缺少字符串字段 ${field}`);
        }
    }
    if (String(bsp.id || '').toUpperCase() !== String(directoryName).toUpperCase()) {
        errors.push(`bsp.json 的 id (${bsp.id || '空'}) 必须与目录名 (${directoryName}) 一致`);
    }
    const flash = Number(bsp.memory?.flash);
    const ram = Number(bsp.memory?.ram);
    if (!Number.isFinite(flash) || flash <= 0) {
        errors.push('memory.flash 必须是正数');
    }
    if (!Number.isFinite(ram) || ram <= 0) {
        errors.push('memory.ram 必须是正数');
    }
    if (!bsp.openocd?.target) {
        errors.push('缺少 openocd.target');
    }
    if (bsp.svd) {
        const svdFromRoot = path.resolve(root, bsp.svd);
        const svdFromBsp = path.resolve(directory, bsp.svd);
        if (!fs.existsSync(svdFromRoot) && !fs.existsSync(svdFromBsp)) {
            errors.push(`svd 文件不存在: ${bsp.svd}`);
        }
    }
    const cmakeName = 'bsp.cmake';
    if (bsp.cmake && bsp.cmake !== cmakeName) {
        errors.push(`BSP 配置文件名固定为 ${cmakeName}`);
    }
    const cmakePath = path.join(directory, cmakeName);
    if (!fs.existsSync(cmakePath)) {
        errors.push(`缺少 ${cmakeName}`);
    } else {
        const cmakeText = fs.readFileSync(cmakePath, 'utf8');
        for (const variable of REQUIRED_CMAKE_VARIABLES) {
            if (!new RegExp(`\\b${variable}\\b`).test(cmakeText)) {
                errors.push(`${cmakeName} 缺少 ${variable}`);
            }
        }
    }
    const target = errors.length === 0 ? {
        device: String(bsp.id),
        bspId: String(bsp.id),
        openocdTarget: bsp.openocd?.target,
        flash,
        ram,
        svdFile: bsp.svd,
        core: bsp.core,
        library: bsp.library
    } : undefined;
    return { id: directoryName, directory, target, errors };
}

function inspectBspTargets(root) {
    const bspRoot = path.join(root, 'BSP');
    let entries;
    try {
        entries = fs.readdirSync(bspRoot, { withFileTypes: true });
    } catch {
        return { exists: false, targets: [], invalid: [] };
    }
    const targets = [];
    const invalid = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) {
            continue;
        }
        const result = validateBsp(root, entry.name);
        if (result.target) {
            targets.push(result.target);
        } else {
            invalid.push(result);
        }
    }
    return { exists: true, targets, invalid };
}

function loadBspTargets(root) {
    return inspectBspTargets(root).targets;
}

module.exports = { hasBspDirectory, validateBsp, inspectBspTargets, loadBspTargets };
