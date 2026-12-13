'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function writeBsp(root, id) {
    const dir = path.join(root, 'BSP', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'bsp.json'), JSON.stringify({
        id,
        vendor: 'ST',
        family: 'STM32F1',
        core: 'cortex-m3',
        library: 'SPL',
        memory: { flash: id === 'STM32F103C8' ? 65536 : 524288, ram: id === 'STM32F103C8' ? 20480 : 65536 },
        openocd: { target: 'target/stm32f1x.cfg' }
    }, null, 4));
    fs.writeFileSync(path.join(dir, 'bsp.cmake'), [
        'set(BSP_MCU_FLAGS -mcpu=cortex-m3 -mthumb)',
        'set(BSP_SOURCES startup.S)',
        'set(BSP_INCLUDE_DIRS inc)',
        'set(BSP_DEFINITIONS STM32F10X_HD)',
        'set(BSP_LINKER_SCRIPT link.ld)'
    ].join('\n'));
}

function createHarness(root, activeFile, pick) {
    const state = { root, activeFile, errors: [], info: [], warnings: [], pick, openDialogs: [] };
    const vscode = {
        Uri: { file: (value) => ({ fsPath: value, path: value }) },
        workspace: {
            workspaceFolders: [{ uri: { fsPath: root } }],
            getConfiguration: () => ({ get: () => undefined }),
            getWorkspaceFolder: () => ({ uri: { fsPath: root } })
        },
        window: {
            get activeTextEditor() {
                return state.activeFile ? { document: { uri: { fsPath: state.activeFile } } } : undefined;
            },
            showQuickPick: async (items) => state.pick(items),
            showInputBox: async () => undefined,
            showOpenDialog: async () => state.openDialogs.shift(),
            showErrorMessage: (message) => state.errors.push(message),
            showWarningMessage: (message) => state.warnings.push(message),
            showInformationMessage: (message) => state.info.push(message)
        },
        commands: { executeCommand: async () => {} }
    };
    return { vscode, state };
}

function loadExtension(vscode) {
    const originalLoad = Module._load;
    Module._load = function load(request, parent, isMain) {
        if (request === 'vscode') {
            return vscode;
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

function makeLegacy(name) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `stm32-${name}-`));
    fs.mkdirSync(path.join(root, 'User'), { recursive: true });
    fs.writeFileSync(path.join(root, 'User', 'main.c'), 'int main(void) { return 0; }\n');
    return root;
}

test('legacy project reselect keeps the file byte-for-byte and never adds bsp', async () => {
    const root = makeLegacy('legacy');
    const configPath = path.join(root, 'stm32.project.json');
    const original = `${JSON.stringify({
        name: 'legacy',
        device: 'STM32F103VET6',
        buildPreset: 'debug',
        custom: { keep: true }
    }, null, 4)}\n`;
    fs.writeFileSync(configPath, original, 'utf8');
    try {
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items[0]);
        const extension = loadExtension(harness.vscode);
        await extension.selectTarget();
        const text = fs.readFileSync(configPath, 'utf8');
        assert.equal(text, original);
        const config = JSON.parse(text);
        assert.equal(config.bsp, undefined);
        assert.equal(config.device, 'STM32F103VET6');
        assert.deepEqual(config.custom, { keep: true });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('BSP project selection writes the exact BSP id from the directory', async () => {
    const root = makeLegacy('bsp');
    writeBsp(root, 'STM32F103VE');
    writeBsp(root, 'STM32F103C8');
    const configPath = path.join(root, 'stm32.project.json');
    fs.writeFileSync(configPath, `${JSON.stringify({
        name: 'bsp-project',
        device: 'STM32F103VE',
        bsp: 'STM32F103VE',
        buildPreset: 'debug'
    }, null, 4)}\n`, 'utf8');
    try {
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items.find((item) => item.target?.bspId === 'STM32F103C8'));
        const extension = loadExtension(harness.vscode);
        await extension.selectTarget();
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        assert.equal(config.bsp, 'STM32F103C8');
        assert.equal(config.device, 'STM32F103C8');
        assert.equal(config.memory.flash, 65536);
        assert.equal(config.openocdTarget, 'target/stm32f1x.cfg');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('legacy project with a stray bsp field is blocked without rewriting it', async () => {
    const root = makeLegacy('stray');
    const configPath = path.join(root, 'stm32.project.json');
    const original = `${JSON.stringify({ name: 'stray', device: 'STM32F103VE', bsp: 'STM32F103VE', buildPreset: 'debug' }, null, 4)}\n`;
    fs.writeFileSync(configPath, original, 'utf8');
    try {
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items[0]);
        const extension = loadExtension(harness.vscode);
        await extension.selectTarget();
        assert.equal(fs.readFileSync(configPath, 'utf8'), original);
        assert.ok(harness.state.errors.some((message) => message.includes('不会自动删除')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Keil import of a different model warns without changing a legacy config', async () => {
    const root = makeLegacy('keil-different');
    const configPath = path.join(root, 'stm32.project.json');
    const original = `${JSON.stringify({
        name: 'legacy',
        device: 'STM32F103VE',
        buildPreset: 'debug',
        custom: { keep: true }
    }, null, 4)}\n`;
    fs.writeFileSync(configPath, original, 'utf8');
    const uvprojx = path.join(root, 'other.uvprojx');
    fs.writeFileSync(uvprojx, `<Project><Targets><Target><TargetName>other</TargetName><Device>STM32F407VET6</Device></Target></Targets></Project>`, 'utf8');
    try {
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items[0]);
        harness.state.openDialogs = [[{ fsPath: uvprojx }], [{ fsPath: root }]];
        const extension = loadExtension(harness.vscode);
        await extension.importKeil();
        assert.equal(fs.readFileSync(configPath, 'utf8'), original);
        assert.ok(harness.state.warnings.some((message) => message.includes('没有匹配 BSP')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('getBuildGuard reports the missing descriptor path for a stray legacy bsp', () => {
    const root = makeLegacy('guard-stray');
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({ name: 'legacy', device: 'STM32F103VE', bsp: 'STM32F103VE', buildPreset: 'debug' }));
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items[0]);
        const extension = loadExtension(harness.vscode);
        const config = extension.getProjectConfig(root);
        assert.equal(extension.getBuildGuard(root, config), undefined);
        assert.ok(harness.state.errors.some((message) => message.includes(path.join(root, 'BSP', 'STM32F103VE', 'bsp.json')) && message.includes('备份')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Keil import for a legacy project keeps custom fields and does not add bsp', async () => {
    const root = makeLegacy('keil');
    const configPath = path.join(root, 'stm32.project.json');
    fs.writeFileSync(configPath, `${JSON.stringify({
        name: 'legacy',
        device: 'STM32F103VE',
        buildPreset: 'debug',
        custom: { keep: true }
    }, null, 4)}\n`, 'utf8');
    const uvprojx = path.join(__dirname, '..', '..', 'templates', 'stm32f103_can', 'Project', 'RVMDK（uv5）', 'BH-STM32.uvprojx');
    try {
        const harness = createHarness(root, path.join(root, 'User', 'main.c'), (items) => items[0]);
        harness.state.openDialogs = [[{ fsPath: uvprojx }], [{ fsPath: root }]];
        const extension = loadExtension(harness.vscode);
        await extension.importKeil();
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        assert.equal(config.bsp, undefined);
        assert.equal(config.device, 'STM32F103VE');
        assert.equal(config.buildPreset, 'debug');
        assert.deepEqual(config.custom, { keep: true });
        const report = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'keil-import.json'), 'utf8'));
        assert.equal(report.matchedBsp, null);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
