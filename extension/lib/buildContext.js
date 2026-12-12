'use strict';

const crypto = require('crypto');
const path = require('path');

function buildHash(root, device) {
    const key = `${path.resolve(root).toLowerCase()}|${String(device || '').toUpperCase()}`;
    return crypto.createHash('sha1').update(key).digest('hex').slice(0, 8);
}

function shouldUseExternal(root, config) {
    const mode = String(config.buildDirectoryMode || 'auto').toLowerCase();
    if (mode === 'local') {
        return false;
    }
    if (mode === 'external') {
        return true;
    }
    if (mode === 'auto') {
        const threshold = Number(config.externalBuildPathThreshold || 120);
        return path.resolve(root).length > threshold;
    }
    return false;
}

function resolveBuildContext(root, config) {
    const preset = config.buildPreset || 'debug';
    const name = config.name || path.basename(root);
    const external = shouldUseExternal(root, config);
    if (external && !config.externalBuildRoot) {
        throw new Error('externalBuildRoot is required when buildDirectoryMode is external (or when auto selects it)');
    }
    const directory = external
        ? path.join(config.externalBuildRoot, buildHash(root, config.device), preset)
        : path.join(root, 'build', preset);
    return {
        directory,
        elf: path.join(directory, `${name}.elf`),
        hex: path.join(directory, `${name}.hex`),
        bin: path.join(directory, `${name}.bin`),
        map: path.join(directory, `${name}.map`),
        external
    };
}

module.exports = { resolveBuildContext, buildHash, shouldUseExternal };
