'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function makeProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-tools-guard-'));
    fs.mkdirSync(path.join(root, 'User'), { recursive: true });
    fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({
        name: 'guard-project',
        device: 'STM32F103VE',
        buildPreset: 'debug',
        openocdTarget: 'target/stm32f1x.cfg',
        serial: { port: 'COM3', baudRate: 115200 }
    }, null, 4));
    fs.writeFileSync(path.join(root, 'User', 'main.c'), 'int main(void) { return 0; }\n');
    return root;
}

function makeToolchainRoot(withDebugTools) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-fake-tools-'));
    const files = [
        path.join('cmake', 'bin', 'cmake.exe'),
        path.join('ninja', 'ninja.exe'),
        path.join('gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gcc.exe')
    ];
    if (withDebugTools) {
        files.push(
            path.join('gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gdb.exe'),
            path.join('openocd', 'bin', 'openocd.exe')
        );
    }
    for (const relative of files) {
        fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
        fs.writeFileSync(path.join(root, relative), 'x');
    }
    return root;
}

function createHarness(root, options = {}) {
    const state = {
        root,
        activeFile: path.join(root, 'User', 'main.c'),
        errors: [],
        warnings: [],
        info: [],
        terminals: [],
        execCalls: [],
        debugCalls: [],
        items: [],
        extensionInstalled: options.extensionInstalled !== false
    };
    const vscode = {
        Uri: { file: (value) => ({ fsPath: value, path: value }) },
        StatusBarAlignment: { Left: 1 },
        ProgressLocation: { Notification: 15 },
        workspace: {
            workspaceFolders: [{ uri: { fsPath: root } }],
            getConfiguration: () => ({ get: () => undefined }),
            onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
            onDidSaveTextDocument: () => ({ dispose() {} }),
            getWorkspaceFolder: () => ({ uri: { fsPath: root } })
        },
        window: {
            get activeTextEditor() {
                return { document: { uri: { fsPath: state.activeFile } } };
            },
            showQuickPick: async () => undefined,
            showInputBox: async () => undefined,
            showOpenDialog: async () => undefined,
            showErrorMessage: (message) => state.errors.push(message),
            showWarningMessage: (message) => state.warnings.push(message),
            showInformationMessage: (message) => state.info.push(message),
            withProgress: async (progressOptions, task) => task(),
            createStatusBarItem: () => {
                const item = {
                    text: '',
                    tooltip: '',
                    command: '',
                    visible: false,
                    show() { this.visible = true; },
                    hide() { this.visible = false; },
                    dispose() {}
                };
                state.items.push(item);
                return item;
            },
            createOutputChannel: () => ({ append() {}, appendLine() {}, clear() {}, show() {}, dispose() {} }),
            createTerminal: (terminalOptions) => {
                const terminal = { options: terminalOptions, exitStatus: undefined, text: [], show() {}, dispose() {}, sendText(text) { this.text.push(text); } };
                state.terminals.push(terminal);
                return terminal;
            },
            onDidChangeActiveTextEditor: () => ({ dispose() {} })
        },
        commands: {
            executeCommand: async () => {},
            registerCommand: () => ({ dispose() {} })
        },
        debug: {
            startDebugging: async (folder, configuration) => {
                state.debugCalls.push({ folder, configuration });
                return true;
            }
        },
        extensions: {
            getExtension: (id) => (state.extensionInstalled && id === 'marus25.cortex-debug' ? { id } : undefined)
        }
    };
    return { vscode, state };
}

function loadExtension(vscode, execFile) {
    const originalLoad = Module._load;
    Module._load = function load(request, parent, isMain) {
        if (request === 'vscode') {
            return vscode;
        }
        if (request === 'child_process' && execFile) {
            return { execFile };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const file = path.join(__dirname, '..', 'extension.js');
        delete require.cache[require.resolve(file)];
        return require(file);
    } finally {
        Module._load = originalLoad;
    }
}

function fakeContext() {
    return { subscriptions: [], workspaceState: { update: async () => {} } };
}

function disposeContext(context) {
    for (const subscription of context.subscriptions) {
        if (subscription && typeof subscription.dispose === 'function') {
            subscription.dispose();
        }
    }
}

function recordingExecFile(state) {
    return (file, args, options) => {
        state.execCalls.push({ file, args, options });
        return {
            stdout: { on() {} },
            stderr: { on() {} },
            on(event, callback) {
                if (event === 'close') {
                    process.nextTick(() => callback(0));
                }
            }
        };
    };
}

test('commands stop with an actionable hint when no toolchain can be resolved', () => {
    const root = makeProject();
    const harness = createHarness(root);
    const extension = loadExtension(harness.vscode, recordingExecFile(harness.state));
    const context = fakeContext();
    const originalExists = fs.existsSync;
    const originalEnv = process.env.STM32_TOOLS_ROOT;
    const hidden = ['cmake.exe', 'ninja.exe', 'arm-none-eabi-gcc.exe'];
    try {
        delete process.env.STM32_TOOLS_ROOT;
        fs.existsSync = (target) => {
            const value = String(target);
            if (hidden.some((needle) => value.endsWith(needle))) {
                return false;
            }
            return originalExists(target);
        };

        extension.activate(context);
        const snapshot = extension.__test.getStatusSnapshot();
        assert.match(snapshot.environment.tooltip, /未找到工具链/);
        assert.equal(snapshot.environment.visible, true);

        extension.__test.runAction('build');
        assert.ok(harness.state.errors.some((message) => message.includes('未找到工具链')));
        assert.equal(harness.state.terminals.length, 0);

        extension.__test.openSerialMonitor();
        assert.equal(harness.state.terminals.length, 0);
        assert.equal(harness.state.execCalls.length, 0);
    } finally {
        fs.existsSync = originalExists;
        if (originalEnv === undefined) {
            delete process.env.STM32_TOOLS_ROOT;
        } else {
            process.env.STM32_TOOLS_ROOT = originalEnv;
        }
        disposeContext(context);
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('debug checks the debugger tools and the cortex-debug extension before building', async () => {
    const root = makeProject();
    const originalEnv = process.env.STM32_TOOLS_ROOT;
    try {
        const buildOnly = makeToolchainRoot(false);
        process.env.STM32_TOOLS_ROOT = buildOnly;
        const missingGdb = createHarness(root);
        const missingGdbExtension = loadExtension(missingGdb.vscode, recordingExecFile(missingGdb.state));
        const missingGdbContext = fakeContext();
        try {
            missingGdbExtension.activate(missingGdbContext);
            await missingGdbExtension.__test.debugProject();
            assert.ok(missingGdb.state.errors.some((message) => message.includes('调试需要 ARM GDB')));
            assert.equal(missingGdb.state.execCalls.length, 0);
            assert.equal(missingGdb.state.debugCalls.length, 0);
        } finally {
            disposeContext(missingGdbContext);
            fs.rmSync(buildOnly, { recursive: true, force: true });
        }

        const withDebugTools = makeToolchainRoot(true);
        process.env.STM32_TOOLS_ROOT = withDebugTools;
        const missingExtension = createHarness(root, { extensionInstalled: false });
        const missingExtensionExtension = loadExtension(missingExtension.vscode, recordingExecFile(missingExtension.state));
        const missingExtensionContext = fakeContext();
        try {
            missingExtensionExtension.activate(missingExtensionContext);
            await missingExtensionExtension.__test.debugProject();
            assert.ok(missingExtension.state.errors.some((message) => message.includes('marus25.cortex-debug')));
            assert.equal(missingExtension.state.execCalls.length, 0);
            assert.equal(missingExtension.state.debugCalls.length, 0);
        } finally {
            disposeContext(missingExtensionContext);
            fs.rmSync(withDebugTools, { recursive: true, force: true });
        }
    } finally {
        if (originalEnv === undefined) {
            delete process.env.STM32_TOOLS_ROOT;
        } else {
            process.env.STM32_TOOLS_ROOT = originalEnv;
        }
        fs.rmSync(root, { recursive: true, force: true });
    }
});
