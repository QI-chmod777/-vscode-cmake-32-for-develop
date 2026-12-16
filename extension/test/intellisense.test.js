'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { spawnSync } = require('child_process');
const { resolveBuildContext } = require('../lib/buildContext');
const { detectToolsRootFromPath } = require('../lib/toolchain');
const {
    parseBspDefinitions,
    parseCompileCommandDefines,
    buildIntellisenseFallback,
    writeIntellisenseFallback,
    verifyIntellisenseFallback
} = require('../lib/intellisense');

const repo = path.join(__dirname, '..', '..');

function readTemplate(relative) {
    return fs.readFileSync(path.join(repo, 'templates', 'stm32f103_can', relative), 'utf8');
}

test('BSP definitions differ for F103VE and F103C8 and come from bsp.cmake', () => {
    assert.deepEqual(parseBspDefinitions(readTemplate('BSP/STM32F103VE/bsp.cmake')).sort(), ['STM32F10X_HD', 'USE_STDPERIPH_DRIVER']);
    assert.deepEqual(parseBspDefinitions(readTemplate('BSP/STM32F103C8/bsp.cmake')).sort(), ['STM32F10X_MD', 'USE_STDPERIPH_DRIVER']);
});

test('compile_commands defines and includes are parsed with quoted paths', () => {
    const command = '"D:\\vs code\\tools\\gcc-arm-none-eabi\\bin\\arm-none-eabi-gcc.exe" -DSTM32F10X_HD -DUSE_STDPERIPH_DRIVER -I"D:/vs code/project/User" -ID:/project/Libraries/CMSIS -g -std=c11';
    assert.deepEqual(parseCompileCommandDefines(command).sort(), ['STM32F10X_HD', 'USE_STDPERIPH_DRIVER']);
    const fallback = buildIntellisenseFallback(path.join(repo, 'templates', 'stm32f103_can'), JSON.parse(readTemplate('stm32.project.json')));
    assert.equal(fallback.configurations[0].cStandard, 'c11');
    assert.equal(fallback.configurations[0].intelliSenseMode, 'windows-gcc-arm');
    assert.equal(fallback.configurations[0].compilerPath, undefined);
    assert.equal(fallback.configurations[0].configurationProvider, 'ms-vscode.cmake-tools');
    assert.deepEqual(fallback.configurations[0].defines.sort(), ['STM32F10X_HD', 'USE_STDPERIPH_DRIVER']);
    assert.ok(fallback.configurations[0].includePath.length > 0);
    assert.equal(fallback.configurations[0].compileCommands, '${workspaceFolder}/build/STM32F103VE/debug/compile_commands.json');
});

test('fallback compileCommands follows resolveBuildContext for external build directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-intelli-ext-'));
    const externalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-intelli-out-'));
    try {
        const config = {
            name: 'demo',
            bsp: 'STM32F103VE',
            device: 'STM32F103VE',
            buildPreset: 'release',
            buildDirectoryMode: 'external',
            externalBuildRoot: externalRoot
        };
        const context = resolveBuildContext(root, config);
        const fallback = buildIntellisenseFallback(root, config);
        assert.equal(fallback.configurations[0].compileCommands.replace(/\\/g, '/'), context.directory.replace(/\\/g, '/') + '/compile_commands.json');
        assert.equal(fallback.configurations[0].name.includes('STM32F103VE'), true);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(externalRoot, { recursive: true, force: true });
    }
});

test('writeIntellisenseFallback writes a fallback section and keeps other configurations', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-intelli-write-'));
    try {
        fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
        fs.writeFileSync(path.join(root, '.vscode', 'c_cpp_properties.json'), JSON.stringify({
            version: 4,
            configurations: [{ name: 'User own', defines: ['FOO'] }]
        }));
        fs.mkdirSync(path.join(root, 'BSP', 'STM32F103VE'), { recursive: true });
        fs.writeFileSync(path.join(root, 'BSP', 'STM32F103VE', 'bsp.cmake'), readTemplate('BSP/STM32F103VE/bsp.cmake'));
        const config = { name: 'demo', bsp: 'STM32F103VE', device: 'STM32F103VE', buildPreset: 'debug' };
        writeIntellisenseFallback(root, config);
        const document = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'c_cpp_properties.json'), 'utf8'));
        assert.equal(document.configurations.some((item) => item.name === 'User own'), true);
        const fallback = document.configurations.find((item) => item.name.startsWith('STM32 Workflow fallback'));
        assert.ok(fallback);
        assert.deepEqual(fallback.defines.sort(), ['STM32F10X_HD', 'USE_STDPERIPH_DRIVER']);
        assert.equal(verifyIntellisenseFallback(root, config).reason, 'compile_commands.json not found');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

function createHarness(root) {
    const state = { root, activeFile: path.join(root, 'User', 'main.c'), errors: [], warnings: [], info: [] };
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
            showQuickPick: async (items) => items.find((item) => item.target && item.target.bspId === 'STM32F103C8') || items[0],
            showInputBox: async () => undefined,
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
        if (request === 'vscode') return vscode;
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

test('after switching BSP, the reconfigured compile_commands defines match the fallback', (t) => {
    const toolsRoot = process.env.STM32_TOOLS_ROOT || detectToolsRootFromPath(process.env.PATH);
    const cmake = toolsRoot ? path.join(toolsRoot, 'cmake', 'bin', 'cmake.exe') : '';
    if (!cmake || !fs.existsSync(cmake)) {
        t.skip('toolchain not available');
        return;
    }
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-intelli-reconfig-'));
    try {
        fs.cpSync(path.join(repo, 'templates', 'stm32f103_can'), root, { recursive: true });
        const config = JSON.parse(fs.readFileSync(path.join(root, 'stm32.project.json'), 'utf8'));
        config.bsp = 'STM32F103C8';
        config.device = 'STM32F103C8';
        config.memory = { flash: 65536, ram: 20480 };
        writeIntellisenseFallback(root, config);
        const context = resolveBuildContext(root, config);
        const result = spawnSync(cmake, ['--preset', 'debug', '-B', context.directory, `-DBSP_ID=${config.bsp}`], {
            cwd: root,
            encoding: 'utf8',
            timeout: 180000,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
        });
        assert.equal(result.status, 0, `${result.stdout || ''}${result.stderr || ''}`);
        const check = verifyIntellisenseFallback(root, config);
        assert.equal(check.ok, true, JSON.stringify(check));
        assert.ok(check.actual.includes('STM32F10X_MD'));
        assert.equal(check.actual.includes('STM32F10X_HD'), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('selectTarget rewrites the fallback defines to the new BSP', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-intelli-select-'));
    try {
        fs.mkdirSync(path.join(root, 'User'), { recursive: true });
        fs.writeFileSync(path.join(root, 'User', 'main.c'), 'int main(void) { return 0; }\n');
        fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({
            name: 'demo', bsp: 'STM32F103VE', device: 'STM32F103VE', buildPreset: 'debug'
        }));
        for (const id of ['STM32F103VE', 'STM32F103C8']) {
            const dir = path.join(root, 'BSP', id);
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(path.join(dir, 'bsp.json'), JSON.stringify({
                id, vendor: 'ST', family: 'STM32F1', core: 'cortex-m3', library: 'SPL',
                memory: { flash: 65536, ram: 20480 }, openocd: { target: 'target/stm32f1x.cfg' }
            }));
            fs.writeFileSync(path.join(dir, 'bsp.cmake'), readTemplate(`BSP/${id}/bsp.cmake`).replace(/\$\{PROJECT_SOURCE_DIR\}/g, root));
        }
        const harness = createHarness(root);
        const extension = loadExtension(harness.vscode);
        await extension.selectTarget();
        const document = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'c_cpp_properties.json'), 'utf8'));
        const fallback = document.configurations.find((item) => item.name.startsWith('STM32 Workflow fallback'));
        assert.deepEqual(fallback.defines.sort(), ['STM32F10X_MD', 'USE_STDPERIPH_DRIVER']);
        assert.ok(fallback.name.includes('STM32F103C8'));
        assert.equal(fallback.compileCommands, '${workspaceFolder}/build/STM32F103C8/debug/compile_commands.json');
        assert.equal(fallback.compilerPath, undefined);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
