'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

// Commands now refuse to run without a usable toolchain, so the tests provide
// one instead of depending on the machine that runs them.
function makeToolchainRoot() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-switch-tools-'));
    for (const relative of [
        path.join('cmake', 'bin', 'cmake.exe'),
        path.join('ninja', 'ninja.exe'),
        path.join('gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gcc.exe'),
        path.join('gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gdb.exe'),
        path.join('gcc-arm-none-eabi', 'bin', 'arm-none-eabi-size.exe'),
        path.join('openocd', 'bin', 'openocd.exe')
    ]) {
        fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
        fs.writeFileSync(path.join(root, relative), 'x');
    }
    return root;
}

const originalToolsRoot = process.env.STM32_TOOLS_ROOT;
const fakeToolsRoot = makeToolchainRoot();
process.env.STM32_TOOLS_ROOT = fakeToolsRoot;
test.after(() => {
    if (originalToolsRoot === undefined) {
        delete process.env.STM32_TOOLS_ROOT;
    } else {
        process.env.STM32_TOOLS_ROOT = originalToolsRoot;
    }
    fs.rmSync(fakeToolsRoot, { recursive: true, force: true });
});

function makeWorkspace(projects) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-switch-'));
    const result = { root, projects: {} };
    for (const name of projects) {
        const dir = path.join(root, name);
        fs.mkdirSync(path.join(dir, 'User'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'stm32.project.json'), JSON.stringify({
            name,
            device: 'STM32F103VE',
            buildPreset: 'debug',
            openocdTarget: 'target/stm32f1x.cfg',
            memory: { flash: 524288, ram: 65536 }
        }, null, 4));
        fs.writeFileSync(path.join(dir, 'User', 'main.c'), 'int main(void) { return 0; }\n');
        result.projects[name] = dir;
    }
    return result;
}

function createHarness(workspaceRoot, activeFile, options = {}) {
    const state = {
        workspaceRoot,
        activeFile,
        errors: [],
        warnings: [],
        info: [],
        commands: [],
        terminals: [],
        items: [],
        sizeCalls: [],
        debugCalls: [],
        quickPick: undefined,
        openError: undefined,
        onCreateTerminal: undefined
    };
    const vscode = {
        Uri: { file: (value) => ({ fsPath: value, path: value }) },
        StatusBarAlignment: { Left: 1 },
        ProgressLocation: { Notification: 15 },
        workspace: {
            workspaceFolders: [{ uri: { fsPath: workspaceRoot } }],
            getConfiguration: () => ({ get: () => undefined }),
            onDidChangeWorkspaceFolders: () => ({ dispose() {} }),
            onDidSaveTextDocument: () => ({ dispose() {} }),
            getWorkspaceFolder: () => ({ uri: { fsPath: workspaceRoot } })
        },
        window: {
            get activeTextEditor() {
                return state.activeFile ? { document: { uri: { fsPath: state.activeFile } } } : undefined;
            },
            showQuickPick: (items) => (state.quickPick ? state.quickPick(items) : Promise.resolve(undefined)),
            showInputBox: async () => undefined,
            showOpenDialog: async () => undefined,
            showErrorMessage: (message) => state.errors.push(message),
            showWarningMessage: (message, ...args) => {
                state.warnings.push(message);
                return args[0];
            },
            showInformationMessage: (message) => state.info.push(message),
            withProgress: async (options, task) => task(),
            showTextDocument: async (uri) => {
                if (state.openError) {
                    throw state.openError;
                }
                state.activeFile = uri.fsPath;
                return { document: { uri } };
            },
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
                if (state.onCreateTerminal) {
                    state.onCreateTerminal();
                }
                const terminal = {
                    options: terminalOptions,
                    exitStatus: undefined,
                    text: [],
                    show() {},
                    dispose() { this.disposed = true; },
                    sendText(text) { this.text.push(text); }
                };
                state.terminals.push(terminal);
                return terminal;
            },
            onDidChangeActiveTextEditor: () => ({ dispose() {} })
        },
        commands: {
            executeCommand: async (...args) => state.commands.push(args),
            registerCommand: () => ({ dispose() {} })
        },
        debug: {
            startDebugging: async (folder, configuration) => {
                state.debugCalls.push({ folder, configuration });
                return true;
            }
        }
    };
    if (options.execFile) {
        state.execFileCalls = [];
    }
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

function workflowExecFile(calls, exitCode = 0, onCall) {
    return (file, args, options) => {
        calls.push({ file, args, options });
        if (onCall && args.includes('-Action')) {
            onCall();
        }
        return {
            stdout: { on() {} },
            stderr: { on() {} },
            on(event, callback) {
                if (event === 'close') {
                    process.nextTick(() => callback(exitCode));
                }
            }
        };
    };
}

function disposeContext(context) {
    for (const subscription of context.subscriptions) {
        if (subscription && typeof subscription.dispose === 'function') {
            subscription.dispose();
        }
    }
}

test('manual project selection opens the target main.c and Build uses that project', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    const harness = createHarness(workspace.root, path.join(a, 'User', 'main.c'));
    harness.state.quickPick = async (items) => items.find((item) => item.root === b);
    const extension = loadExtension(harness.vscode);
    const context = fakeContext();
    try {
        extension.activate(context);
        assert.equal(extension.__test.getProjectRoot(), a);

        await extension.__test.selectProject();
        assert.equal(extension.__test.getProjectRoot(), b);
        assert.equal(harness.state.activeFile, path.join(b, 'User', 'main.c'));
        assert.match(extension.__test.getStatusSnapshot().project, /02_B/);

        extension.__test.runAction('build');
        const terminal = harness.state.terminals[harness.state.terminals.length - 1];
        assert.equal(terminal.options.cwd, b);
        assert.ok(terminal.text[0].includes(`-ProjectRoot '${b}'`));
        assert.ok(!terminal.text[0].includes(`-ProjectRoot '${a}'`));

        harness.state.activeFile = path.join(a, 'User', 'main.c');
        extension.__test.updateVisibility();
        assert.equal(extension.__test.getProjectRoot(), a);
        assert.match(extension.__test.getStatusSnapshot().project, /01_A/);
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('project without User/main.c is selected through stm32.project.json', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    fs.rmSync(path.join(b, 'User'), { recursive: true, force: true });
    const harness = createHarness(workspace.root, path.join(a, 'User', 'main.c'));
    harness.state.quickPick = async (items) => items.find((item) => item.root === b);
    const extension = loadExtension(harness.vscode);
    const context = fakeContext();
    try {
        extension.activate(context);
        await extension.__test.selectProject();
        assert.equal(extension.__test.getProjectRoot(), b);
        assert.equal(harness.state.activeFile, path.join(b, 'stm32.project.json'));
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('cancel, open failure and a removed project never switch the current project', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    const harness = createHarness(workspace.root, path.join(a, 'User', 'main.c'));
    const extension = loadExtension(harness.vscode);
    const context = fakeContext();
    try {
        extension.activate(context);

        await extension.__test.selectProject();
        assert.equal(extension.__test.getProjectRoot(), a);
        assert.equal(harness.state.errors.length, 0);

        harness.state.openError = new Error('permission denied');
        harness.state.quickPick = async (items) => items.find((item) => item.root === b);
        await extension.__test.selectProject();
        assert.equal(extension.__test.getProjectRoot(), a);
        assert.ok(harness.state.errors.some((message) => message.includes('无法打开工程文件')));

        harness.state.openError = undefined;
        harness.state.quickPick = async (items) => {
            fs.rmSync(path.join(b, 'stm32.project.json'));
            return items.find((item) => item.root === b);
        };
        await extension.__test.selectProject();
        assert.equal(extension.__test.getProjectRoot(), a);
        assert.ok(harness.state.errors.some((message) => message.includes('工程已失效')));
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('a late size result from the previous project is discarded', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    for (const dir of [a, b]) {
        fs.mkdirSync(path.join(dir, 'build', 'debug'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'build', 'debug', `${path.basename(dir)}.elf`), '');
    }
    const pending = [];
    const harness = createHarness(workspace.root, path.join(a, 'User', 'main.c'));
    const execFile = (tool, args, options, callback) => {
        pending.push({ tool, args, callback });
    };
    harness.state.quickPick = async (items) => items.find((item) => item.root === b);
    const extension = loadExtension(harness.vscode, execFile);
    const context = fakeContext();
    try {
        extension.activate(context);
        assert.equal(pending.length, 1);
        assert.ok(pending[0].args.includes(path.join(a, 'build', 'debug', '01_A.elf')));

        await extension.__test.selectProject();
        assert.equal(pending.length, 2);
        assert.ok(pending[1].args.includes(path.join(b, 'build', 'debug', '02_B.elf')));

        pending[1].callback(null, '.text 15000 134217728\n.data 360 536870912\n.bss 2000 536870912\n');
        await new Promise((resolve) => setImmediate(resolve));
        const afterB = extension.__test.getStatusSnapshot().size;
        assert.match(afterB, /2\.9% \/ 3\.6%/);

        pending[0].callback(null, '.text 10000 134217728\n.data 100 536870912\n.bss 100 536870912\n');
        await new Promise((resolve) => setImmediate(resolve));
        assert.equal(extension.__test.getStatusSnapshot().size, afterB);
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('flash aborts when the project changes while the command is prepared', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    const harness = createHarness(workspace.root, path.join(a, 'User', 'main.c'));
    harness.state.quickPick = async (items) => items.find((item) => item.root === b);
    const extension = loadExtension(harness.vscode);
    const context = fakeContext();
    try {
        extension.activate(context);
        await extension.__test.selectProject();
        harness.state.onCreateTerminal = () => {
            harness.state.activeFile = path.join(a, 'User', 'main.c');
        };
        extension.__test.runAction('flash');
        const terminal = harness.state.terminals[harness.state.terminals.length - 1];
        assert.equal(terminal.disposed, true);
        assert.equal(terminal.text.length, 0);
        assert.ok(harness.state.errors.some((message) => message.includes('已取消本次操作')));
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('debug and serial commands use the selected project path', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const b = workspace.projects['02_B'];
    const configPath = path.join(b, 'stm32.project.json');
    const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    config.serial = { port: 'COM3', baudRate: 115200 };
    fs.writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`, 'utf8');
    fs.mkdirSync(path.join(b, 'build', 'debug'), { recursive: true });
    const elf = path.join(b, 'build', 'debug', '02_B.elf');
    fs.writeFileSync(elf, '');
    const future = new Date(Date.now() + 60 * 60 * 1000);
    fs.utimesSync(elf, future, future);

    const harness = createHarness(workspace.root, path.join(b, 'User', 'main.c'));
    const workflowCalls = [];
    const extension = loadExtension(harness.vscode, workflowExecFile(workflowCalls));
    const context = fakeContext();
    try {
        extension.activate(context);
        await extension.__test.debugProject();
        const builds = workflowCalls.filter((call) => call.args.includes('-Action') && call.args.includes('build'));
        assert.equal(builds.length, 1);
        assert.equal(builds[0].options.cwd, b);
        assert.ok(builds[0].args.includes(b));
        assert.equal(harness.state.debugCalls.length, 1);
        const configuration = harness.state.debugCalls[0].configuration;
        assert.equal(configuration.cwd, b);
        assert.equal(configuration.executable, elf);

        extension.__test.openSerialMonitor();
        const serial = harness.state.terminals[harness.state.terminals.length - 1];
        assert.equal(serial.options.cwd, b);
        assert.ok(serial.text[0].includes(`-Action serial -ProjectRoot '${b}'`));
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('debug aborts after a failed incremental build or a project switch', async () => {
    const workspace = makeWorkspace(['01_A', '02_B']);
    const a = workspace.projects['01_A'];
    const b = workspace.projects['02_B'];
    const active = path.join(b, 'User', 'main.c');
    fs.mkdirSync(path.join(b, 'build', 'debug'), { recursive: true });
    fs.writeFileSync(path.join(b, 'build', 'debug', '02_B.elf'), '');

    const failed = createHarness(workspace.root, active);
    const failedExtension = loadExtension(failed.vscode, workflowExecFile([], 1));
    const failedContext = fakeContext();
    try {
        failedExtension.activate(failedContext);
        await failedExtension.__test.debugProject();
        assert.equal(failed.state.debugCalls.length, 0);
        assert.ok(failed.state.errors.some((message) => message.includes('workflow build failed')));
    } finally {
        disposeContext(failedContext);
    }

    const switched = createHarness(workspace.root, active);
    const switchedExtension = loadExtension(switched.vscode, workflowExecFile([], 0, () => {
        switched.state.activeFile = path.join(a, 'User', 'main.c');
    }));
    const switchedContext = fakeContext();
    try {
        switchedExtension.activate(switchedContext);
        await switchedExtension.__test.debugProject();
        assert.equal(switched.state.debugCalls.length, 0);
        assert.ok(switched.state.errors.some((message) => message.includes('编译期间工程或目标已改变')));
    } finally {
        disposeContext(switchedContext);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});

test('no active editor and no valid selection hides the project status item', () => {
    const workspace = makeWorkspace(['01_A']);
    const harness = createHarness(workspace.root, undefined);
    const extension = loadExtension(harness.vscode);
    const context = fakeContext();
    try {
        extension.activate(context);
        assert.equal(extension.__test.getProjectRoot(), undefined);
        assert.equal(extension.__test.getStatusSnapshot().project, '$(folder) Project');
        assert.equal(harness.state.items.some((item) => item.visible && item.command === 'stm32Workflow.selectProject'), false);
    } finally {
        disposeContext(context);
        fs.rmSync(workspace.root, { recursive: true, force: true });
    }
});
