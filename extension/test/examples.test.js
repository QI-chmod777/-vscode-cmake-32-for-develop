'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { discoverProjectRoots } = require('../lib/projects');
const { resolveBuildContext } = require('../lib/buildContext');

test('examples contain the expected project collection', () => {
    const examples = path.join(__dirname, '..', '..', 'examples');
    const roots = discoverProjectRoots(examples).map((root) => path.basename(root)).sort();
    assert.deepEqual(roots, [
        '01_F103VE_LED',
        '02_F103C8_LED',
        '03_F103VE_UART',
        '04_F103VE_CAN',
        'MainController',
        'SubController'
    ]);
});

test('same project name in different roots gets different ELF paths', () => {
    const config = { name: 'same_name', bsp: 'STM32F103VE', buildPreset: 'debug' };
    const left = resolveBuildContext('C:\\examples\\left', config);
    const right = resolveBuildContext('C:\\examples\\right', config);
    assert.notEqual(left.elf, right.elf);
    assert.ok(left.elf.includes('left'));
    assert.ok(right.elf.includes('right'));
});

test('BSP id is part of the same-root build path', () => {
    const ve = resolveBuildContext('C:\\examples\\one', { name: 'same_name', bsp: 'STM32F103VE', buildPreset: 'debug' });
    const c8 = resolveBuildContext('C:\\examples\\one', { name: 'same_name', bsp: 'STM32F103C8', buildPreset: 'debug' });
    assert.notEqual(ve.directory, c8.directory);
});

test('Chinese and space project paths remain separate', () => {
    const context = resolveBuildContext('C:\\示例 工程\\board', { name: 'same_name', bsp: 'STM32F103VE', buildPreset: 'debug' });
    assert.ok(context.directory.includes('示例 工程'));
    assert.ok(context.elf.endsWith('same_name.elf'));
});
