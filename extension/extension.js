const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const vscode = require('vscode');

const SCRIPT = process.env.STM32_WORKFLOW_SCRIPT || 'D:\\vs code\\tools\\stm32-workflow\\stm32-workflow.ps1';
const DEFAULT_BAUD = 115200;

let terminal;
let serialTerminal;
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
    const picked = await vscode.window.showQuickPick([
        { label: '$(plug) 选择串口', description: port },
        { label: '$(symbol-number) 选择波特率', description: `${baud}` },
        { label: '$(terminal) 打开串口监视器', description: port }
    ], { placeHolder: 'STM32 串口' });
    if (!picked) {
        return;
    }
    if (picked.label.startsWith('$(plug)')) {
        await selectSerialPort();
    } else if (picked.label.startsWith('$(symbol-number)')) {
        await selectBaudRate();
    } else {
        openSerialMonitor();
    }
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
    context.subscriptions.push(
        vscode.commands.registerCommand('stm32Workflow.build', () => runAction('build')),
        vscode.commands.registerCommand('stm32Workflow.flash', () => runAction('flash')),
        vscode.commands.registerCommand('stm32Workflow.clean', () => runAction('clean')),
        vscode.commands.registerCommand('stm32Workflow.debug', () => {
            const root = getProjectRoot();
            if (!root) {
                showError('请先打开 STM32 项目文件夹');
                return;
            }
            const config = getProjectConfig(root);
            const elf = path.join(root, 'build', config.buildPreset || 'debug', `${config.name}.elf`);
            if (!fs.existsSync(elf)) {
                showError(`未找到 ${elf}，请先编译`);
                return;
            }
            vscode.commands.executeCommand('workbench.action.debug.start');
        }),
        vscode.commands.registerCommand('stm32Workflow.serial', serialMenu),
        vscode.commands.registerCommand('stm32Workflow.selectSerialPort', selectSerialPort),
        vscode.commands.registerCommand('stm32Workflow.selectBaudRate', selectBaudRate),
        vscode.commands.registerCommand('stm32Workflow.openSerialMonitor', openSerialMonitor)
    );

    createItem('$(tools) Build', 'STM32: 编译当前工程', 'stm32Workflow.build', 100);
    createItem('$(zap) Flash', 'STM32: 编译并烧录当前工程', 'stm32Workflow.flash', 99);
    createItem('$(trash) Clean', 'STM32: 清理构建目录', 'stm32Workflow.clean', 98);
    createItem('$(debug-alt) Debug', 'STM32: 启动 DAPLink 调试', 'stm32Workflow.debug', 97);
    createItem('$(plug) Select Port', 'STM32: 选择串口', 'stm32Workflow.serial', 96);

    updateVisibility();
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
