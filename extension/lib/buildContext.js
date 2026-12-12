'use strict';

const crypto = require('crypto');
const os = require('os');
const path = require('path');

function defaultExternalBuildRoot() {
    return path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'STM32Build');
}

function targetKey(config) {
    return String(config.bsp || config.device || '').toUpperCase();
}

function buildHash(root, configOrDevice) {
    const config = typeof configOrDevice === 'string' ? { device: configOrDevice } : (configOrDevice || {});
    const key = `${path.resolve(root).toLowerCase()}|${targetKey(config)}`;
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
    const bsp = config.bsp ? String(config.bsp) : '';
    const directory = external
        ? path.join(config.externalBuildRoot || defaultExternalBuildRoot(), buildHash(root, config), preset)
        : bsp
            ? path.join(root, 'build', bsp, preset)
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

module.exports = { resolveBuildContext, buildHash, shouldUseExternal, defaultExternalBuildRoot };
