'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function makeProject() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-serial-'));
    fs.mkdirSync(path.join(root, 'User'), { recursive: true });
    fs.writeFileSync(path.join(root, 'stm32.project.json'), JSON.stringify({
        name: 'serial-project',
        device: 'STM32F103VE',
        buildPreset: 'debug',
        serial: { baudRate: 9600 }
    }, null, 4));
    fs.writeFileSync(path.join(root, 'User', 'main.c'), 'int main(void) { return 0; }\n');
    return root;
}

function createHarness(root, options = {}) {
    const state = {
        root,
        activeFile: path.join(root, 'User', 'main.c'),
        errors: [],
        warnings: [],
        info: [],
        quickPickCalls: [],
        execCalls: [],
        pick: options.pick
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
            showQuickPick: async (items, quickPickOptions) => {
                state.quickPickCalls.push({ items, options: quickPickOptions });
                return state.pick ? state.pick(items, state) : undefined;
            },
            showInputBox: async () => undefined,
            showOpenDialog: async () => undefined,
            showErrorMessage: (message) => state.errors.push(message),
            showWarningMessage: (message) => state.warnings.push(message),
            showInformationMessage: (message) => state.info.push(message),
            withProgress: async (progressOptions, task) => task(),
            createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {}, text: '', tooltip: '', command: '' }),
            createOutputChannel: () => ({ append() {}, appendLine() {}, clear() {}, show() {}, dispose() {} }),
            createTerminal: () => ({ show() {}, dispose() {}, sendText() {}, exitStatus: undefined, text: [] }),
            onDidChangeActiveTextEditor: () => ({ dispose() {} })
        },
        commands: {
            executeCommand: async () => {},
            registerCommand: () => ({ dispose() {} })
        },
        debug: { startDebugging: async () => true }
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

function execReturning(state, payload, error) {
    return (file, args, options, callback) => {
        state.execCalls.push({ file, args, options });
        process.nextTick(() => callback(error || null, payload, ''));
    };
}

const SAMPLE = JSON.stringify([
    { port: 'COM25', description: '蓝牙链接上的标准串行 (COM25)', manufacturer: 'Microsoft', vid: '', pid: '', pnpId: 'BTHENUM\\x' },
    { port: 'COM3', description: 'USB-SERIAL CH340 (COM3)', manufacturer: 'wch.cn', vid: '1A86', pid: '7523', pnpId: 'USB\\VID_1A86&PID_7523' },
    { port: 'COM7', description: '', manufacturer: '', vid: '', pid: '', pnpId: '' }
]);

test('enumeration uses -EncodedCommand and a single filtered port query', async () => {
    const root = makeProject();
    const harness = createHarness(root);
    const extension = loadExtension(harness.vscode, execReturning(harness.state, SAMPLE));
    try {
        const ports = await extension.__test.listSerialPorts();
        assert.equal(harness.state.execCalls.length, 1);
        const call = harness.state.execCalls[0];
        assert.equal(call.file, 'powershell.exe');
        assert.ok(call.args.includes('-EncodedCommand'));
        assert.equal(call.args.includes('-Command'), false);
        assert.ok(call.options.timeout >= 20000);

        const encoded = call.args[call.args.indexOf('-EncodedCommand') + 1];
        const script = Buffer.from(encoded, 'base64').toString('utf16le');
        assert.match(script, /PNPClass='Ports'/);
        assert.match(script, /GetPortNames/);
        assert.equal(script.includes('Where-Object'), false);

        assert.deepEqual(ports.map((entry) => entry.port), ['COM25', 'COM3', 'COM7']);
        assert.equal(extension.__test.describePort(ports[1]), 'USB-SERIAL CH340');
        assert.equal(extension.__test.describePort(ports[2]), '未知设备');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('enumeration drops malformed entries and reports failures', async () => {
    const root = makeProject();
    const harness = createHarness(root);
    const extension = loadExtension(harness.vscode, execReturning(harness.state, JSON.stringify([
        { port: 'COM3', description: 'USB-SERIAL CH340 (COM3)' },
        { description: 'no port' },
        null
    ])));
    try {
        const ports = await extension.__test.listSerialPorts();
        assert.deepEqual(ports.map((entry) => entry.port), ['COM3']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }

    const failing = createHarness(root);
    const failingExtension = loadExtension(failing.vscode, execReturning(failing.state, '', new Error('spawn timeout')));
    try {
        await assert.rejects(() => failingExtension.__test.listSerialPorts(), /spawn timeout/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('port picker shows the device name and stores the port, not the label', async () => {
    const root = makeProject();
    const harness = createHarness(root, {
        pick: (items) => items.find((item) => item.port === 'COM3')
    });
    const extension = loadExtension(harness.vscode, execReturning(harness.state, SAMPLE));
    const context = fakeContext();
    try {
        extension.activate(context);
        await extension.__test.selectSerialPort();

        const items = harness.state.quickPickCalls[0].items;
        const ch340 = items.find((item) => item.port === 'COM3');
        assert.equal(ch340.label, 'COM3 - USB-SERIAL CH340');
        assert.equal(ch340.detail, 'VID 1A86 · PID 7523');
        assert.equal(items[0].port, 'COM3', 'CH340 must sort first');
        assert.ok(items.some((item) => item.label === 'COM7 - 未知设备'));

        const config = JSON.parse(fs.readFileSync(path.join(root, 'stm32.project.json'), 'utf8'));
        assert.equal(config.serial.port, 'COM3');
        assert.equal(config.serial.baudRate, 9600);
        assert.ok(harness.state.info.some((message) => message.includes('COM3')));
    } finally {
        disposeContext(context);
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('refresh rescans without writing a port and failures do not change the config', async () => {
    const root = makeProject();
    const original = fs.readFileSync(path.join(root, 'stm32.project.json'), 'utf8');
    let picks = 0;
    const harness = createHarness(root, {
        pick: (items) => {
            picks += 1;
            return picks === 1 ? items.find((item) => item.refresh) : undefined;
        }
    });
    const extension = loadExtension(harness.vscode, execReturning(harness.state, SAMPLE));
    const context = fakeContext();
    try {
        extension.activate(context);
        await extension.__test.selectSerialPort();
        assert.equal(harness.state.execCalls.length, 2, 'refresh must rescan');
        assert.equal(fs.readFileSync(path.join(root, 'stm32.project.json'), 'utf8'), original);
    } finally {
        disposeContext(context);
        fs.rmSync(root, { recursive: true, force: true });
    }

    const failingRoot = makeProject();
    const failingOriginal = fs.readFileSync(path.join(failingRoot, 'stm32.project.json'), 'utf8');
    const failing = createHarness(failingRoot, { pick: () => undefined });
    const failingExtension = loadExtension(failing.vscode, execReturning(failing.state, '', new Error('spawn timeout')));
    const failingContext = fakeContext();
    try {
        failingExtension.activate(failingContext);
        await failingExtension.__test.selectSerialPort();
        assert.ok(failing.state.errors.some((message) => message.includes('无法枚举串口')));
        assert.equal(failing.state.quickPickCalls.length, 0);
        assert.equal(fs.readFileSync(path.join(failingRoot, 'stm32.project.json'), 'utf8'), failingOriginal);
    } finally {
        disposeContext(failingContext);
        fs.rmSync(failingRoot, { recursive: true, force: true });
    }
});
