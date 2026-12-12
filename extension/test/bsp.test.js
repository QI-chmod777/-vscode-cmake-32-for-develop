'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hasBspDirectory, inspectBspTargets, loadBspTargets } = require('../lib/bsp');

function makeRoot() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-bsp-'));
}

function writeBsp(root, id, overrides = {}) {
    const dir = path.join(root, 'BSP', id);
    fs.mkdirSync(dir, { recursive: true });
    const descriptor = {
        id,
        vendor: 'ST',
        family: 'STM32F1',
        core: 'cortex-m3',
        library: 'SPL',
        memory: { flash: 524288, ram: 65536 },
        openocd: { target: 'target/stm32f1x.cfg' },
        ...overrides
    };
    fs.writeFileSync(path.join(dir, 'bsp.json'), JSON.stringify(descriptor));
    fs.writeFileSync(path.join(dir, 'bsp.cmake'), [
        'set(BSP_MCU_FLAGS -mcpu=cortex-m3 -mthumb)',
        'set(BSP_SOURCES startup.S)',
        'set(BSP_INCLUDE_DIRS inc)',
        'set(BSP_DEFINITIONS STM32F10X_HD)',
        'set(BSP_LINKER_SCRIPT link.ld)'
    ].join('\n'));
}

test('hasBspDirectory only reports a real BSP directory', () => {
    const root = makeRoot();
    try {
        assert.equal(hasBspDirectory(root), false);
        fs.mkdirSync(path.join(root, 'BSP'));
        assert.equal(hasBspDirectory(root), true);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('valid BSP loads with memory and OpenOCD data', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE');
        const result = inspectBspTargets(root);
        assert.equal(result.exists, true);
        assert.equal(result.invalid.length, 0);
        assert.equal(result.targets[0].device, 'STM32F103VE');
        assert.equal(result.targets[0].flash, 524288);
        assert.equal(loadBspTargets(root).length, 1);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('invalid BSP is not silently usable', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE', { memory: {} });
        const result = inspectBspTargets(root);
        assert.equal(result.exists, true);
        assert.equal(result.targets.length, 0);
        assert.equal(result.invalid.length, 1);
        assert.ok(result.invalid[0].errors.some((message) => message.includes('memory.flash')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('missing bsp.cmake and missing SVD are validation errors', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE', { svd: 'Doc/missing.svd' });
        fs.rmSync(path.join(root, 'BSP', 'STM32F103VE', 'bsp.cmake'));
        const result = inspectBspTargets(root);
        assert.equal(result.targets.length, 0);
        assert.ok(result.invalid[0].errors.some((message) => message.includes('bsp.cmake')));
        assert.ok(result.invalid[0].errors.some((message) => message.includes('svd')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('BSP id must match its directory', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE', { id: 'STM32F103C8' });
        const result = inspectBspTargets(root);
        assert.equal(result.targets.length, 0);
        assert.ok(result.invalid[0].errors.some((message) => message.includes('目录名')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
