'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const workflow = path.join(__dirname, '..', '..', 'scripts', 'stm32-workflow.ps1');

function makeRoot(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), `stm32-${prefix}-`));
}

function run(action, root) {
    const result = spawnSync('powershell.exe', [
        '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', workflow, '-Action', action, '-ProjectRoot', root
    ], {
        encoding: 'utf8',
        timeout: 60000,
        env: { ...process.env, STM32_TOOLS_ROOT: process.env.STM32_TOOLS_ROOT || 'D:\\vs code\\tools' }
    });
    return { code: result.status, output: `${result.stdout || ''}${result.stderr || ''}`.replace(/\r?\n *\+? */g, '').replace(/ {2,}/g, ' ') };
}

function writeBsp(root, id) {
    const dir = path.join(root, 'BSP', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'bsp.json'), JSON.stringify({
        id,
        memory: { flash: 524288, ram: 65536 },
        openocd: { target: 'target/stm32f1x.cfg' }
    }));
    fs.writeFileSync(path.join(dir, 'bsp.cmake'), [
        'set(BSP_MCU_FLAGS -mcpu=cortex-m3 -mthumb)',
        'set(BSP_SOURCES startup.S)',
        'set(BSP_INCLUDE_DIRS inc)',
        'set(BSP_DEFINITIONS STM32F10X_HD)',
        'set(BSP_LINKER_SCRIPT link.ld)'
    ].join('\n'));
}

test('PowerShell rejects a BSP directory without a bsp field before CMake', () => {
    const root = makeRoot('ps-bspdir');
    try {
        fs.mkdirSync(path.join(root, 'BSP'), { recursive: true });
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ name: 'demo', device: 'STM32F103VE', buildPreset: 'debug' }));
        const result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /BSP directory exists but stm32\.project\.json has no bsp field/i);
        assert.doesNotMatch(result.output, /==> cmake/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('PowerShell reports a missing explicit BSP descriptor with its path', () => {
    const root = makeRoot('ps-missing');
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ name: 'demo', device: 'STM32F103VE', bsp: 'MISSING', buildPreset: 'debug' }));
        const result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /BSP descriptor not found/i);
        assert.match(result.output, /MISSING[\\/]bsp\.json/i);
        assert.doesNotMatch(result.output, /==> cmake/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('PowerShell legacy build does not pass -DBSP_ID', () => {
    const root = makeRoot('ps-legacy');
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ name: 'legacy', device: 'STM32F103VE', buildPreset: 'debug' }));
        const result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /==> cmake --preset debug/);
        assert.doesNotMatch(result.output, /-DBSP_ID/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('PowerShell clean rejects an out-of-tree bsp id before deleting anything', () => {
    const root = makeRoot('ps-clean');
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ name: 'demo', device: 'STM32F103VE', bsp: '..\\evil', buildPreset: 'debug' }));
        const result = run('clean', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /Invalid BSP id/i);
        assert.equal(fs.existsSync(path.join(root, 'build')), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('PowerShell build rejects conflicting device, openocdTarget and invalid model', () => {
    const root = makeRoot('ps-conflict');
    try {
        writeBsp(root, 'STM32F103VE');
        const configPath = path.join(root, 'stm32.project.json');
        fs.writeFileSync(configPath, JSON.stringify({ name: 'demo', device: 'STM32F103C8', bsp: 'STM32F103VE', buildPreset: 'debug' }));
        let result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /Configured device.*does not match BSP/i);
        assert.doesNotMatch(result.output, /==> cmake/);

        fs.writeFileSync(configPath, JSON.stringify({ name: 'demo', device: 'STM32F103VE', bsp: 'STM32F103VE', openocdTarget: 'target/stm32f4x.cfg', buildPreset: 'debug' }));
        result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /Configured openocdTarget/i);
        assert.match(result.output, /does not match BSP/i);
        assert.doesNotMatch(result.output, /==> cmake/);

        fs.writeFileSync(configPath, JSON.stringify({ name: 'demo', device: 'STM32F103VE_BAD', buildPreset: 'debug', bsp: 'STM32F103VE' }));
        result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /Configured device.*does not match BSP/i);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('PowerShell refuses corrupt stm32.project.json without rewriting it', () => {
    const root = makeRoot('ps-badjson');
    try {
        const configPath = path.join(root, 'stm32.project.json');
        const original = '{ broken json';
        fs.writeFileSync(configPath, original);
        const result = run('build', root);
        assert.equal(result.code, 1);
        assert.match(result.output, /stm32-workflow\.ps1/);
        assert.equal(fs.readFileSync(configPath, 'utf8'), original);
        assert.doesNotMatch(result.output, /==> cmake/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
