const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const vscode = require('vscode');

const SCRIPT = process.env.STM32_WORKFLOW_SCRIPT || 'D:\\vs code\\tools\\stm32-workflow\\stm32-workflow.ps1';
const DEFAULT_BAUD = 115200;
const SOURCE_EXTENSIONS = /\.(c|h|cpp|hpp|s|S)$/;
const SOURCE_FILES = new Set(['CMakeLists.txt', 'CMakePresets.json']);

let terminal;
let serialTerminal;
let outputChannel;
let environmentItem;
const items = [];

function getProjectRoot() {
    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor) {
        const activeFolder = vscode.workspace.getWorkspaceFolder(activeEditor.document.uri);
        if (activeFolder) {
            return activeFolder.uri.fsPath;
        }
    }

    const folders = vscode.workspace.workspaceFolders || [];
    const projectFolder = folders.find((folder) => {
        const root = folder.uri.fsPath;
        return fs.existsSync(path.join(root, 'stm32.project.json')) ||
            fs.existsSync(path.join(root, 'CMakeLists.txt'));
    });
    return (projectFolder || folders[0]) ? (projectFolder || folders[0]).uri.fsPath : undefined;
}

function getProjectConfig(root) {
    const configPath = path.join(root, 'stm32.project.json');
    if (!fs.existsSync(configPath)) {
        return { buildPreset: 'debug', name: path.basename(root) };
    }
    return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function saveProjectConfig(root, config) {
    const configPath = path.join(root, 'stm32.project.json');
    fs.writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`, 'utf8');
}

function getToolsRoot() {
    return process.env.STM32_TOOLS_ROOT ||
        vscode.workspace.getConfiguration('stm32Workflow').get('toolsRoot') ||
        'D:\\vs code\\tools';
}

function showError(message) {
    vscode.window.showErrorMessage(`STM32 Workflow: ${message}`);
}

function runAction(action) {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }

    if (terminal && terminal.exitStatus === undefined) {
        terminal.dispose();
    }
    terminal = vscode.window.createTerminal({
        name: 'STM32 Workflow',
        cwd: root,
        shellPath: process.platform === 'win32' ? 'powershell.exe' : undefined
    });
    terminal.show();
    const command = `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${SCRIPT}" -Action ${action} -ProjectRoot "${root}"`;
    terminal.sendText(command, true);
}

function execWorkflow(root, action) {
    return new Promise((resolve, reject) => {
        const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Action', action, '-ProjectRoot', root];
        const child = execFile('powershell.exe', args, {
            cwd: root,
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024
        });
        if (outputChannel) {
            child.stdout.on('data', (chunk) => outputChannel.append(chunk.toString()));
            child.stderr.on('data', (chunk) => outputChannel.append(chunk.toString()));
        }
        child.on('error', reject);
        child.on('close', (code) => {
            if (code === 0) {
                resolve();
            } else {
                reject(new Error(`workflow ${action} failed (${code})`));
            }
        });
    });
}

function listSerialPorts() {
    const script = [
        '$ports = [System.IO.Ports.SerialPort]::GetPortNames()',
        '$result = @()',
        'foreach ($port in $ports) {',
        '  $dev = Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -like "*($port)*" } | Select-Object -First 1',
        '  $devName = ""',
        '  $vendor = ""',
        '  if ($dev) { $devName = $dev.Name; $vendor = $dev.Manufacturer }',
        '  $result += [pscustomobject]@{ port = $port; description = $devName; manufacturer = $vendor }',
        '}',
        '$result | ConvertTo-Json -Compress'
    ].join('; ');

    return new Promise((resolve, reject) => {
        execFile('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 8000, windowsHide: true }, (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            try {
                const parsed = JSON.parse((stdout || '').trim() || '[]');
                resolve(Array.isArray(parsed) ? parsed : [parsed]);
            } catch (parseError) {
                reject(parseError);
            }
        });
    });
}

function updateSerialItem() {
    const item = items.find((entry) => entry.command === 'stm32Workflow.serial');
    const root = getProjectRoot();
    if (!item || !root) {
        if (item) {
            item.hide();
        }
        return;
    }

    const config = getProjectConfig(root);
    const serial = config.serial || {};
    const port = serial.port;
    const baud = serial.baudRate || DEFAULT_BAUD;
    item.text = port ? `$(plug) ${port}` : '$(plug) Select Port';
    item.tooltip = port
        ? `STM32 串口: ${port} @ ${baud} 8N1 (点击选择/监视)`
        : 'STM32: 选择串口';
    item.show();
}

async function selectSerialPort() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }

    const config = getProjectConfig(root);
    const current = config.serial?.port;
    const ports = await listSerialPorts();
    const choices = ports.map((entry) => ({
        label: entry.port,
        description: [entry.description, entry.manufacturer].filter(Boolean).join(' · '),
        picked: entry.port === current
    }));

    choices.push({ label: '$(refresh) 重新扫描', description: '刷新串口列表' });
    if (choices.length === 1) {
        vscode.window.showWarningMessage('未检测到串口设备');
    }

    const picked = await vscode.window.showQuickPick(choices, {
        placeHolder: '选择 STM32 串口',
        matchOnDescription: true
    });
    if (!picked) {
        return;
    }
    if (picked.label === '$(refresh) 重新扫描') {
        await selectSerialPort();
        return;
    }

    config.serial = {
        ...(config.serial || {}),
        port: picked.label,
        baudRate: config.serial?.baudRate || DEFAULT_BAUD
    };
    saveProjectConfig(root, config);
    updateSerialItem();
    vscode.window.showInformationMessage(`STM32 串口已选择: ${picked.label}`);
}

async function selectBaudRate() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const current = config.serial?.baudRate || DEFAULT_BAUD;
    const picked = await vscode.window.showQuickPick(
        [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600].map((rate) => ({
            label: `${rate}`,
            description: rate === current ? '当前' : ''
        })),
        { placeHolder: '选择串口波特率' }
    );
    if (!picked) {
        return;
    }
    config.serial = { ...(config.serial || {}), baudRate: Number(picked.label) };
    saveProjectConfig(root, config);
    updateSerialItem();
    vscode.window.showInformationMessage(`STM32 串口波特率: ${picked.label}`);
}

async function selectLineEnding() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const current = config.serial?.lineEnding || '\n';
    const choices = [
        { label: 'None', value: '', description: current === '' ? '当前' : '' },
        { label: 'CR', value: '\r', description: current === '\r' ? '当前' : '' },
        { label: 'LF', value: '\n', description: current === '\n' ? '当前' : '' },
        { label: 'CRLF', value: '\r\n', description: current === '\r\n' ? '当前' : '' }
    ];
    const picked = await vscode.window.showQuickPick(choices, { placeHolder: '选择串口发送行尾' });
    if (!picked) {
        return;
    }
    config.serial = { ...(config.serial || {}), lineEnding: picked.value };
    saveProjectConfig(root, config);
    vscode.window.showInformationMessage(`STM32 串口行尾: ${picked.label}`);
}

function toggleTimestamp() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    config.serial = { ...(config.serial || {}), timestamp: !config.serial?.timestamp };
    saveProjectConfig(root, config);
    vscode.window.showInformationMessage(`STM32 串口时间戳: ${config.serial.timestamp ? '开' : '关'}`);
}

function openSerialMonitor() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    if (!config.serial?.port) {
        showError('请先选择串口');
        return;
    }
    if (serialTerminal && serialTerminal.exitStatus === undefined) {
        serialTerminal.dispose();
    }
    serialTerminal = vscode.window.createTerminal({
        name: `STM32 Serial ${config.serial.port}`,
        cwd: root,
        shellPath: process.platform === 'win32' ? 'powershell.exe' : undefined
    });
    serialTerminal.show();
    const command = `powershell.exe -NoProfile -ExecutionPolicy Bypass -File "${SCRIPT}" -Action serial -ProjectRoot "${root}"`;
    serialTerminal.sendText(command, true);
}

async function serialMenu() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const port = config.serial?.port || '未选择';
    const baud = config.serial?.baudRate || DEFAULT_BAUD;
    const timestamp = config.serial?.timestamp ? '开' : '关';
    const lineEnding = config.serial?.lineEnding === '\r\n'
        ? 'CRLF'
        : config.serial?.lineEnding === '\r'
            ? 'CR'
            : config.serial?.lineEnding === ''
                ? 'None'
                : 'LF';
    const picked = await vscode.window.showQuickPick([
        { label: '$(plug) 选择串口', description: port, action: 'port' },
        { label: '$(symbol-number) 选择波特率', description: `${baud}`, action: 'baud' },
        { label: '$(symbol-key) 选择行尾', description: lineEnding, action: 'lineEnding' },
        { label: '$(clock) 时间戳', description: timestamp, action: 'timestamp' },
        { label: '$(terminal) 打开串口监视器', description: port, action: 'monitor' }
    ], { placeHolder: 'STM32 串口' });
    if (!picked) {
        return;
    }
    if (picked.action === 'port') {
        await selectSerialPort();
    } else if (picked.action === 'baud') {
        await selectBaudRate();
    } else if (picked.action === 'lineEnding') {
        await selectLineEnding();
    } else if (picked.action === 'timestamp') {
        toggleTimestamp();
    } else {
        openSerialMonitor();
    }
}

function getToolChecks() {
    const toolsRoot = getToolsRoot();
    return [
        { name: 'CMake', path: path.join(toolsRoot, 'cmake', 'bin', 'cmake.exe') },
        { name: 'Ninja', path: path.join(toolsRoot, 'ninja', 'ninja.exe') },
        { name: 'ARM GCC', path: path.join(toolsRoot, 'gcc-arm-none-eabi', 'bin', 'arm-none-eabi-gcc.exe') },
        { name: 'OpenOCD', path: path.join(toolsRoot, 'openocd', 'bin', 'openocd.exe') },
        { name: 'Workflow script', path: SCRIPT }
    ];
}

function updateEnvironmentItem() {
    if (!environmentItem) {
        return;
    }
    const missing = getToolChecks().filter((item) => !fs.existsSync(item.path));
    if (missing.length > 0) {
        environmentItem.text = '$(warning) STM32 Env';
        environmentItem.tooltip = `缺少工具: ${missing.map((item) => item.name).join(', ')}`;
        environmentItem.show();
    } else {
        environmentItem.hide();
    }
}

function checkEnvironment() {
    if (!outputChannel) {
        return;
    }
    outputChannel.clear();
    const checks = getToolChecks();
    outputChannel.appendLine('STM32 Workflow environment');
    for (const check of checks) {
        const exists = fs.existsSync(check.path);
        outputChannel.appendLine(`${exists ? '[OK]  ' : '[MISS]'} ${check.name}: ${check.path}`);
    }
    outputChannel.show(true);
    updateEnvironmentItem();
}

function latestSourceMtime(root) {
    let latest = 0;
    const stack = [root];
    while (stack.length > 0) {
        const current = stack.pop();
        let entries;
        try {
            entries = fs.readdirSync(current, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const entry of entries) {
            if (entry.name === 'build' || entry.name === 'Output' || entry.name === 'Listing' || entry.name === '.git') {
                continue;
            }
            const fullPath = path.join(current, entry.name);
            if (entry.isDirectory()) {
                stack.push(fullPath);
            } else if (SOURCE_EXTENSIONS.test(entry.name) || SOURCE_FILES.has(entry.name)) {
                try {
                    latest = Math.max(latest, fs.statSync(fullPath).mtimeMs);
                } catch {
                }
            }
        }
    }
    return latest;
}

async function debugProject() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const elf = path.join(root, 'build', config.buildPreset || 'debug', `${config.name}.elf`);
    const exists = fs.existsSync(elf);
    const stale = exists && latestSourceMtime(root) > fs.statSync(elf).mtimeMs;
    if (!exists || stale) {
        const reason = exists ? 'ELF 已过期' : '未找到 ELF';
        const choice = await vscode.window.showWarningMessage(
            `${reason}，是否先编译再调试？`,
            'Build and Debug',
            '取消'
        );
        if (choice !== 'Build and Debug') {
            return;
        }
        const built = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: 'STM32: 编译中...' },
            async () => {
                try {
                    await execWorkflow(root, 'build');
                    return true;
                } catch (error) {
                    showError(error.message);
                    return false;
                }
            }
        );
        if (!built) {
            return;
        }
    }
    await vscode.commands.executeCommand('workbench.action.debug.start');
}

function updateVisibility() {
    const visible = Boolean(getProjectRoot());
    for (const item of items) {
        if (visible) {
            item.show();
        } else {
            item.hide();
        }
    }
    updateSerialItem();
}

function createItem(text, tooltip, command, priority) {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, priority);
    item.text = text;
    item.tooltip = tooltip;
    item.command = command;
    items.push(item);
    return item;
}

function activate(context) {
    outputChannel = vscode.window.createOutputChannel('STM32 Workflow');
    context.subscriptions.push(outputChannel);

    context.subscriptions.push(
        vscode.commands.registerCommand('stm32Workflow.build', () => runAction('build')),
        vscode.commands.registerCommand('stm32Workflow.flash', () => runAction('flash')),
        vscode.commands.registerCommand('stm32Workflow.clean', () => runAction('clean')),
        vscode.commands.registerCommand('stm32Workflow.debug', debugProject),
        vscode.commands.registerCommand('stm32Workflow.serial', serialMenu),
        vscode.commands.registerCommand('stm32Workflow.selectSerialPort', selectSerialPort),
        vscode.commands.registerCommand('stm32Workflow.selectBaudRate', selectBaudRate),
        vscode.commands.registerCommand('stm32Workflow.selectLineEnding', selectLineEnding),
        vscode.commands.registerCommand('stm32Workflow.toggleTimestamp', toggleTimestamp),
        vscode.commands.registerCommand('stm32Workflow.openSerialMonitor', openSerialMonitor),
        vscode.commands.registerCommand('stm32Workflow.checkEnvironment', checkEnvironment)
    );

    createItem('$(tools) Build', 'STM32: 编译当前工程', 'stm32Workflow.build', 100);
    createItem('$(zap) Flash', 'STM32: 编译并烧录当前工程', 'stm32Workflow.flash', 99);
    createItem('$(trash) Clean', 'STM32: 清理构建目录', 'stm32Workflow.clean', 98);
    createItem('$(debug-alt) Debug', 'STM32: 启动 DAPLink 调试', 'stm32Workflow.debug', 97);
    createItem('$(plug) Select Port', 'STM32: 选择串口', 'stm32Workflow.serial', 96);

    environmentItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 95);
    environmentItem.command = 'stm32Workflow.checkEnvironment';
    context.subscriptions.push(environmentItem);

    updateVisibility();
    updateEnvironmentItem();
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(updateVisibility));
    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateVisibility));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => {
        if (path.basename(document.fileName) === 'stm32.project.json') {
            updateSerialItem();
        }
    }));
    for (const item of items) {
        context.subscriptions.push(item);
    }
}

function deactivate() {
    if (terminal) {
        terminal.dispose();
    }
    if (serialTerminal) {
        serialTerminal.dispose();
    }
}

module.exports = { activate, deactivate };
