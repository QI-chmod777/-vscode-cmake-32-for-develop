'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveBuildContext, buildHash } = require('../lib/buildContext');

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

test('auto mode switches to external only when the path is long', () => {
    const short = resolveBuildContext('C:\\short', { name: 'demo', buildDirectoryMode: 'auto', externalBuildRoot: 'C:\\b' });
    assert.equal(short.external, false);
    const longRoot = `C:\\${'x'.repeat(130)}`;
    const long = resolveBuildContext(longRoot, { name: 'demo', buildDirectoryMode: 'auto', externalBuildRoot: 'C:\\b' });
    assert.equal(long.external, true);
});
