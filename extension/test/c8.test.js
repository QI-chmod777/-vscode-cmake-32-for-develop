'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { inspectBspTargets } = require('../lib/bsp');

test('F103C8 BSP exposes 64K/20K memory and switches startup, linker and macro files', () => {
    const root = path.join(__dirname, '..', '..', 'templates', 'stm32f103_can');
    const targets = inspectBspTargets(root).targets;
    const c8 = targets.find((target) => target.device === 'STM32F103C8');
    assert.ok(c8);
    assert.equal(c8.flash, 65536);
    assert.equal(c8.ram, 20480);
    const cmake = fs.readFileSync(path.join(root, 'BSP', 'STM32F103C8', 'bsp.cmake'), 'utf8');
    assert.ok(cmake.includes('startup_stm32f10x_md_gcc.S'));
    assert.ok(cmake.includes('STM32F10X_MD'));
    assert.ok(cmake.includes('STM32F103C8_FLASH.ld'));
});
