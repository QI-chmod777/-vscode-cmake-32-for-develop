'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveBuildContext, buildHash, defaultExternalBuildRoot } = require('../lib/buildContext');

test('build context derives every artifact from one directory', () => {
    const context = resolveBuildContext('C:\\project', { name: 'demo', buildPreset: 'release' });
    const directory = path.join('C:\\project', 'build', 'release');
    assert.equal(context.directory, directory);
    assert.equal(context.elf, path.join(directory, 'demo.elf'));
    assert.equal(context.hex, path.join(directory, 'demo.hex'));
    assert.equal(context.bin, path.join(directory, 'demo.bin'));
    assert.equal(context.map, path.join(directory, 'demo.map'));
    assert.equal(context.external, false);
});

test('different BSPs get different local build directories even for one device', () => {
    const one = resolveBuildContext('C:\\project', { name: 'demo', buildPreset: 'debug', bsp: 'STM32F103VE' });
    const two = resolveBuildContext('C:\\project', { name: 'demo', buildPreset: 'debug', bsp: 'STM32F103C8' });
    assert.equal(one.directory, path.join('C:\\project', 'build', 'STM32F103VE', 'debug'));
    assert.equal(two.directory, path.join('C:\\project', 'build', 'STM32F103C8', 'debug'));
    assert.notEqual(one.elf, two.elf);
});

test('external build mode uses a short hash directory', () => {
    const root = 'C:\\a\\very\\long\\project\\path';
    const context = resolveBuildContext(root, {
        name: 'demo',
        buildPreset: 'debug',
        device: 'STM32F103VE',
        buildDirectoryMode: 'external',
        externalBuildRoot: 'C:\\b'
    });
    assert.equal(context.external, true);
    assert.equal(context.directory, path.join('C:\\b', buildHash(root, 'STM32F103VE'), 'debug'));
    assert.equal(context.elf, path.join(context.directory, 'demo.elf'));
});

test('external hash includes the BSP so same-device BSPs stay isolated', () => {
    const root = 'C:\\project';
    const first = resolveBuildContext(root, { bsp: 'STM32F103VE', device: 'STM32F103VE', buildDirectoryMode: 'external', externalBuildRoot: 'C:\\b' });
    const second = resolveBuildContext(root, { bsp: 'STM32F103C8', device: 'STM32F103VE', buildDirectoryMode: 'external', externalBuildRoot: 'C:\\b' });
    assert.notEqual(first.directory, second.directory);
});

test('auto mode switches to external only when the path is long and uses a default root', () => {
    const short = resolveBuildContext('C:\\short', { name: 'demo', buildDirectoryMode: 'auto', externalBuildRoot: 'C:\\b' });
    assert.equal(short.external, false);
    const longRoot = `C:\\${'x'.repeat(130)}`;
    const long = resolveBuildContext(longRoot, { name: 'demo', buildDirectoryMode: 'auto' });
    assert.equal(long.external, true);
    assert.ok(long.directory.startsWith(defaultExternalBuildRoot()));
});
