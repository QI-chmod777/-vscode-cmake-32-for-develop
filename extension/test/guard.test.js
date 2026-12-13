'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function loadExtension(errors) {
    const originalLoad = Module._load;
    Module._load = function load(request, parent, isMain) {
        if (request === 'vscode') {
            return { window: { showErrorMessage: (message) => errors.push(message) } };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const file = path.join(__dirname, '..', 'extension.js');
        delete require.cache[require.resolve(file)];
        return require(file).__test;
    } finally {
        Module._load = originalLoad;
    }
}

function makeRoot() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-guard-'));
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

test('BSP directory with invalid descriptor produces no selectable target and clear error', () => {
    const root = makeRoot();
    try {
        fs.mkdirSync(path.join(root, 'BSP', 'BROKEN'), { recursive: true });
        fs.writeFileSync(path.join(root, 'BSP', 'BROKEN', 'bsp.json'), JSON.stringify({ id: 'BROKEN' }));
        const errors = [];
        const guard = loadExtension(errors);
        assert.deepEqual(guard.getAvailableTargets(root), []);
        assert.equal(guard.getBuildGuard(root, { bsp: 'BROKEN', device: 'BROKEN' }), undefined);
        assert.ok(errors.some((message) => message.includes('BSP 校验失败')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('project without a BSP directory only exposes its current legacy target', () => {
    const root = makeRoot();
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ device: 'STM32F103C8' }));
        const errors = [];
        const guard = loadExtension(errors);
        const targets = guard.getAvailableTargets(root);
        assert.equal(targets.length, 1);
        assert.equal(targets[0].device, 'STM32F103C8');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('actual template exposes both validated F103 BSPs', () => {
    const errors = [];
    const guard = loadExtension(errors);
    const template = path.join(__dirname, '..', '..', 'templates', 'stm32f103_can');
    const targets = guard.getAvailableTargets(template).map((target) => target.device).sort();
    assert.deepEqual(targets, ['STM32F103C8', 'STM32F103VE'].sort());
});

test('corrupt project config falls back and reports a clear error', () => {
    const root = makeRoot();
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), '{ broken json');
        const errors = [];
        const guard = loadExtension(errors);
        const config = guard.getProjectConfig(root);
        assert.equal(config.buildPreset, 'debug');
        assert.ok(errors.some((message) => message.includes('解析失败')));
        assert.equal(guard.getBuildGuard(root, config), undefined);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('BSP directory without a bsp field is rejected before CMake', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE');
        const errors = [];
        const guard = loadExtension(errors);
        const config = { device: 'STM32F103VE', buildPreset: 'debug' };
        assert.equal(guard.getBuildGuard(root, config), undefined);
        assert.ok(errors.some((message) => message.includes('缺少 bsp 字段')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('explicit bsp with a missing descriptor reports the exact path', () => {
    const root = makeRoot();
    try {
        fs.mkdirSync(path.join(root, 'BSP'), { recursive: true });
        const errors = [];
        const guard = loadExtension(errors);
        const config = { device: 'STM32F103VE', bsp: 'MISSING', buildPreset: 'debug' };
        assert.equal(guard.getBuildGuard(root, config), undefined);
        assert.ok(errors.some((message) => message.includes(path.join(root, 'BSP', 'MISSING', 'bsp.json'))));
        assert.ok(errors.some((message) => message.includes('不会自动修改')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('device, bsp and OpenOCD conflicts are rejected with both values', () => {
    const root = makeRoot();
    try {
        writeBsp(root, 'STM32F103VE');
        const errors = [];
        const guard = loadExtension(errors);
        assert.equal(guard.getBuildGuard(root, { device: 'STM32F103C8', bsp: 'STM32F103VE' }), undefined);
        assert.ok(errors.some((message) => message.includes('配置的 device') && message.includes('不一致')));
        assert.equal(guard.getBuildGuard(root, { device: 'STM32F103VE', bsp: 'STM32F103VE', openocdTarget: 'target/stm32f4x.cfg' }), undefined);
        assert.ok(errors.some((message) => message.includes('openocdTarget') && message.includes('stm32f4x.cfg')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
