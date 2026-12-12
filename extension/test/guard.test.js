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
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
