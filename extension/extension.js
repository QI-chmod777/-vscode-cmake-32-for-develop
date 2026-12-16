const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const vscode = require('vscode');
const { LEGACY_TARGETS, findTarget, findBspTarget, deviceMatches, getMemory } = require('./lib/targets');
const { resolveWorkflowScript } = require('./lib/paths');
const { resolveToolsRoot, detectToolsRootFromPath, createToolchain, inspectTools } = require('./lib/toolchain');
const { resolveBuildContext } = require('./lib/buildContext');
const { buildDebugConfiguration } = require('./lib/debug');
const { discoverProjectRoots } = require('./lib/projects');
const { hasBspDirectory, inspectBspTargets } = require('./lib/bsp');
const { parseKeilProject, mergeKeilConfig } = require('./lib/keil');
const { parseSizeSections, computeSize } = require('./lib/size');
const { writeIntellisenseFallback, verifyIntellisenseFallback } = require('./lib/intellisense');

const DEFAULT_BAUD = 115200;
const SERIAL_ENUMERATION_TIMEOUT = 30000;
const DEFAULT_TOOLS_ROOT = 'D:\\vs code\\tools';
const TOOLCHAIN_HINT = '未找到工具链：请设置环境变量 STM32_TOOLS_ROOT 或 VS Code 设置 stm32Workflow.toolsRoot，或把 CMake / Ninja / ARM GCC 加入 PATH（推荐目录 D:\\vs code\\tools）';
const warnedConfigRoots = new Set();

let terminal;
let serialTerminal;
let outputChannel;
let environmentItem;
let projectItem;
let targetItem;
let sizeItem;
let sizeTimer;
let sizeRefreshInFlight = false;
let sizeRequestId = 0;
let selectedProjectRoot;
const configErrors = new Map();
let extensionContext;
let projectRootsCacheKey;
let projectRootsCache = [];
const items = [];

function isProjectRoot(root) {
    return fs.existsSync(path.join(root, 'stm32.project.json'));
}

function invalidateProjectRoots() {
    projectRootsCacheKey = undefined;
    projectRootsCache = [];
}

function getProjectRoots() {
    const workspaceRoots = (vscode.workspace.workspaceFolders || []).map((folder) => folder.uri.fsPath);
    const cacheKey = workspaceRoots.join('|');
    if (cacheKey === projectRootsCacheKey) {
        return projectRootsCache;
    }
    const roots = new Set();
    for (const workspaceRoot of workspaceRoots) {
        for (const root of discoverProjectRoots(workspaceRoot)) {
            roots.add(path.resolve(root));
        }
    }
    projectRootsCacheKey = cacheKey;
    projectRootsCache = [...roots].sort((left, right) => left.length - right.length || left.localeCompare(right));
    return projectRootsCache;
}

function getProjectFolders() {
    return getProjectRoots().map((root) => ({ uri: vscode.Uri.file(root), fsPath: root }));
}

function getProjectRoot() {
    const folders = getProjectFolders();

    const activeEditor = vscode.window.activeTextEditor;
    if (activeEditor) {
        const activeFile = activeEditor.document.uri.fsPath;
        const activeProject = folders
            .filter((folder) => {
                const relative = path.relative(folder.fsPath, activeFile);
                return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
            })
            .sort((left, right) => right.fsPath.length - left.fsPath.length)[0];
        if (activeProject) {
            return activeProject.fsPath;
        }
        // Do not silently build the first configured project when the active
        // file belongs to another folder (for example a non-CMake Keil tree).
        return undefined;
    }

    if (selectedProjectRoot && folders.some((folder) => path.resolve(folder.fsPath) === path.resolve(selectedProjectRoot))) {
        return selectedProjectRoot;
    }
    if (selectedProjectRoot) {
        selectedProjectRoot = undefined;
        if (extensionContext) {
            extensionContext.workspaceState.update('stm32.selectedProjectRoot', undefined);
        }
    }
    return undefined;
}

function inferProjectName(root) {
    const cmakeLists = path.join(root, 'CMakeLists.txt');
    if (fs.existsSync(cmakeLists)) {
        const match = fs.readFileSync(cmakeLists, 'utf8').match(/project\s*\(\s*([^\s)]+)/i);
        if (match) {
            return match[1];
        }
    }
    return path.basename(root);
}

function getProjectConfig(root) {
    const fallback = { buildPreset: 'debug', name: inferProjectName(root) };
    const configPath = path.join(root, 'stm32.project.json');
    if (!fs.existsSync(configPath)) {
        configErrors.delete(path.resolve(root));
        return fallback;
    }
    try {
        let text = fs.readFileSync(configPath, 'utf8');
        if (text.charCodeAt(0) === 0xFEFF) {
            text = text.slice(1);
        }
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('stm32.project.json must contain a JSON object');
        }
        configErrors.delete(path.resolve(root));
        return { ...fallback, ...parsed };
    } catch (error) {
        configErrors.set(path.resolve(root), error.message);
        if (!warnedConfigRoots.has(root)) {
            warnedConfigRoots.add(root);
            showError(`stm32.project.json 解析失败 (${configPath}): ${error.message}`);
        }
        return fallback;
    }
}

function getProjectConfigError(root) {
    return configErrors.get(path.resolve(root));
}

function sameRoot(left, right) {
    return Boolean(left) && Boolean(right) && path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function captureProjectContext() {
    const root = getProjectRoot();
    if (!root) {
        return undefined;
    }
    const config = getProjectConfig(root);
    return { root, config, targetKey: String(config.bsp || config.device || '').toUpperCase() };
}

function isContextCurrent(context) {
    if (!context || !sameRoot(getProjectRoot(), context.root)) {
        return false;
    }
    const current = getProjectConfig(context.root);
    return String(current.bsp || current.device || '').toUpperCase() === context.targetKey;
}

function saveProjectConfig(root, config) {
    const configPath = path.join(root, 'stm32.project.json');
    const tempPath = `${configPath}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(config, null, 4)}\n`, 'utf8');
    fs.renameSync(tempPath, configPath);
}

function getToolsRoot(root = getProjectRoot()) {
    const config = root ? getProjectConfig(root) : {};
    return resolveToolsRoot({
        projectRoot: config.toolsRoot,
        envRoot: process.env.STM32_TOOLS_ROOT,
        settingRoot: vscode.workspace.getConfiguration('stm32Workflow').get('toolsRoot'),
        detectedRoot: detectToolsRootFromPath(process.env.PATH),
        defaults: [
            DEFAULT_TOOLS_ROOT,
            path.join(process.env.USERPROFILE || os.homedir(), '.stm32-tools'),
            path.join(process.env.LOCALAPPDATA || '', 'STM32Tools')
        ]
    });
}

function getToolchain(root = getProjectRoot()) {
    return createToolchain(getToolsRoot(root));
}

function getWorkflowScript(root = getProjectRoot()) {
    return resolveWorkflowScript({
        envScript: process.env.STM32_WORKFLOW_SCRIPT,
        extensionDir: __dirname,
        toolsRoot: getToolsRoot(root)
    });
}

function getBuildGuard(root, config) {
    const configError = getProjectConfigError(root);
    if (configError) {
        showError(`stm32.project.json 解析失败 (${path.join(root, 'stm32.project.json')}): ${configError}`);
        return undefined;
    }
    const hasBsp = hasBspDirectory(root);
    if (config.bsp) {
        const bspId = String(config.bsp);
        const bspRoot = path.join(root, 'BSP');
        if (!hasBsp) {
            showError(`配置了 bsp ${bspId}，但工程没有 BSP 目录: ${bspRoot}；描述文件 ${path.join(bspRoot, bspId, 'bsp.json')} 不存在。请恢复 BSP 目录，或备份 stm32.project.json 后移除误写的 bsp 字段`);
            return undefined;
        }
        const info = inspectBspTargets(root);
        const target = findBspTarget(bspId, info.targets);
        if (!target) {
            const descriptor = path.join(bspRoot, bspId, 'bsp.json');
            if (!fs.existsSync(descriptor)) {
                showError(`BSP 描述文件缺失: ${descriptor}；请恢复该文件或重新选择有效 BSP（不会自动修改 bsp 字段）`);
            } else {
                const invalid = info.invalid.find((item) => String(item.id).toUpperCase() === bspId.toUpperCase());
                showError(invalid
                    ? `BSP 校验失败 (${invalid.id}): ${invalid.errors.join('; ')}`
                    : `BSP ${bspId} 不是当前工程的有效 BSP`);
            }
            return undefined;
        }
        if (config.device && !deviceMatches(config.device, target.device)) {
            showError(`配置的 device ${config.device} 与 BSP ${target.bspId} 不一致；请重新选择目标`);
            return undefined;
        }
        if (config.openocdTarget && target.openocdTarget
            && String(config.openocdTarget).toLowerCase() !== String(target.openocdTarget).toLowerCase()) {
            showError(`配置的 openocdTarget ${config.openocdTarget} 与 BSP ${target.bspId} 的 ${target.openocdTarget} 不一致；请重新选择目标`);
            return undefined;
        }
        return target;
    }
    if (hasBsp) {
        showError(`工程包含 BSP 目录但 stm32.project.json 缺少 bsp 字段: ${path.join(root, 'BSP')}；请在状态栏选择有效 BSP`);
        return undefined;
    }
    const target = findTarget(config.device, LEGACY_TARGETS);
    if (!target) {
        showError(`未找到 ${config.device || '当前芯片'} 的可用 BSP；已阻止使用 F103 模板编译/烧录。`);
        return undefined;
    }
    if (config.openocdTarget && target.openocdTarget
        && String(config.openocdTarget).toLowerCase() !== String(target.openocdTarget).toLowerCase()) {
        showError(`配置的 openocdTarget ${config.openocdTarget} 与型号 ${target.device} 的 ${target.openocdTarget} 不一致；请重新选择目标`);
        return undefined;
    }
    return target;
}

function getAvailableTargets(root) {
    if (hasBspDirectory(root)) {
        return inspectBspTargets(root).targets;
    }
    const config = getProjectConfig(root);
    const current = findTarget(config.device, LEGACY_TARGETS);
    return current ? [current] : [];
}


function showError(message) {
    vscode.window.showErrorMessage(`STM32 Workflow: ${message}`);
}

function runAction(action) {
    const context = captureProjectContext();
    const root = context?.root;
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    if (getProjectConfigError(root)) {
        return;
    }
    if ((action === 'build' || action === 'flash') && !getBuildGuard(root, context.config)) {
        return;
    }
    const resolvedToolsRoot = getToolsRoot(root);
    if (!resolvedToolsRoot) {
        showError(TOOLCHAIN_HINT);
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
    if (!isContextCurrent(context)) {
        terminal.dispose();
        terminal = undefined;
        showError('工程或目标在命令启动前已改变，已取消本次操作；请重新确认后执行。');
        return;
    }
    terminal.show();
    const toolsRoot = resolvedToolsRoot.replace(/'/g, "''");
    const workflowScript = getWorkflowScript(root);
    if (!fs.existsSync(workflowScript)) {
        showError(`工作流脚本不存在: ${workflowScript}`);
        return;
    }
    const scriptPath = workflowScript.replace(/'/g, "''");
    const projectRoot = root.replace(/'/g, "''");
    const command = `$env:STM32_TOOLS_ROOT = '${toolsRoot}'; powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${scriptPath}' -Action ${action} -ProjectRoot '${projectRoot}'`;
    terminal.sendText(command, true);
}

function execWorkflow(root, action) {
    return new Promise((resolve, reject) => {
        const toolsRoot = getToolsRoot(root);
        if (!toolsRoot) {
            reject(new Error(TOOLCHAIN_HINT));
            return;
        }
        const workflowScript = getWorkflowScript(root);
        if (!fs.existsSync(workflowScript)) {
            reject(new Error(`workflow script not found: ${workflowScript}`));
            return;
        }
        const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', workflowScript, '-Action', action, '-ProjectRoot', root];
        const child = execFile('powershell.exe', args, {
            cwd: root,
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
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

function serialEnumerationScript() {
    // Passed through -EncodedCommand: -Command loses the embedded quotes and the
    // script then fails to parse, which used to surface as "无法枚举串口".
    return [
        '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)',
        '$result = @()',
        '$devices = @()',
        'try { $devices = @(Get-CimInstance Win32_PnPEntity -Filter "PNPClass=\'Ports\'" -ErrorAction Stop) } catch { $devices = @() }',
        'foreach ($dev in $devices) {',
        '  if ([string]$dev.Name -notmatch \'\\((COM\\d+)\\)\') { continue }',
        '  $port = $matches[1]',
        '  $pnpId = [string]$dev.PNPDeviceID',
        '  $vid = \'\'',
        '  $productId = \'\'',
        '  if ($pnpId -match \'VID_([0-9A-Fa-f]{4})\') { $vid = $matches[1].ToUpper() }',
        '  if ($pnpId -match \'PID_([0-9A-Fa-f]{4})\') { $productId = $matches[1].ToUpper() }',
        '  $result += [pscustomobject]@{ port = $port; description = [string]$dev.Name; manufacturer = [string]$dev.Manufacturer; vid = $vid; pid = $productId; pnpId = $pnpId }',
        '}',
        'if ($result.Count -eq 0) {',
        '  foreach ($port in [System.IO.Ports.SerialPort]::GetPortNames()) {',
        '    $result += [pscustomobject]@{ port = $port; description = \'\'; manufacturer = \'\'; vid = \'\'; pid = \'\'; pnpId = \'\' }',
        '  }',
        '}',
        '$result | ConvertTo-Json -Compress -Depth 3'
    ].join('\n');
}

function listSerialPorts() {
    const encoded = Buffer.from(serialEnumerationScript(), 'utf16le').toString('base64');
    return new Promise((resolve, reject) => {
        execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], {
            timeout: SERIAL_ENUMERATION_TIMEOUT,
            windowsHide: true,
            maxBuffer: 1024 * 1024
        }, (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            try {
                const text = String(stdout || '').replace(/^\uFEFF/, '').trim();
                const parsed = JSON.parse(text || '[]');
                const entries = Array.isArray(parsed) ? parsed : [parsed];
                resolve(entries.filter((entry) => entry && typeof entry.port === 'string' && entry.port.length > 0));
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

function getPortTag(entry) {
    const vid = (entry.vid || '').toUpperCase();
    const description = (entry.description || '').toUpperCase();
    if (vid === '1A86' || /CH340|CH341/.test(description)) {
        return 'CH340';
    }
    if (vid === '0D28' || /CMSIS-DAP|DAPLINK/.test(description)) {
        return 'DAPLink';
    }
    return '';
}

function cleanDeviceName(name) {
    return String(name || '').replace(/\s*\(COM\d+\)\s*$/i, '').trim();
}

function describePort(entry) {
    const name = cleanDeviceName(entry.description);
    if (name) {
        return name;
    }
    const tag = getPortTag(entry);
    if (tag) {
        return tag;
    }
    return String(entry.manufacturer || '').trim() || '未知设备';
}

function portRank(entry) {
    const tag = getPortTag(entry);
    return tag === 'CH340' ? 0 : tag === 'DAPLink' ? 1 : 2;
}

async function selectSerialPort() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }

    const config = getProjectConfig(root);
    if (getProjectConfigError(root)) {
        return;
    }
    const current = config.serial?.port;
    let ports;
    try {
        const enumerate = () => listSerialPorts();
        ports = typeof vscode.window.withProgress === 'function'
            ? await vscode.window.withProgress(
                { location: vscode.ProgressLocation.Notification, title: 'STM32: 正在枚举串口...' },
                enumerate
            )
            : await enumerate();
    } catch (error) {
        showError(`无法枚举串口: ${error.message}`);
        return;
    }
    ports.sort((left, right) => {
        const rank = portRank(left) - portRank(right);
        if (rank !== 0) {
            return rank;
        }
        return String(left.port).localeCompare(String(right.port), undefined, { numeric: true });
    });
    if (ports.length === 0) {
        vscode.window.showWarningMessage('未检测到串口设备');
        return;
    }

    const choices = ports.map((entry) => {
        const tag = getPortTag(entry);
        const name = describePort(entry);
        return {
            label: `${entry.port} - ${name}`,
            description: [tag && tag !== name ? tag : '', entry.manufacturer].filter(Boolean).join(' · '),
            detail: [entry.vid && `VID ${entry.vid}`, entry.pid && `PID ${entry.pid}`].filter(Boolean).join(' · '),
            port: entry.port,
            picked: entry.port === current
        };
    });

    choices.push({ label: '$(refresh) 重新扫描', description: '刷新串口列表', refresh: true });

    const picked = await vscode.window.showQuickPick(choices, {
        placeHolder: '选择 STM32 串口',
        matchOnDescription: true,
        matchOnDetail: true
    });
    if (!picked) {
        return;
    }
    if (picked.refresh) {
        await selectSerialPort();
        return;
    }

    config.serial = {
        ...(config.serial || {}),
        port: picked.port,
        baudRate: config.serial?.baudRate || DEFAULT_BAUD
    };
    saveProjectConfig(root, config);
    updateSerialItem();
    vscode.window.showInformationMessage(`STM32 串口已选择: ${picked.port} (${describePort(picked)})`);
}

async function selectBaudRate() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    if (getProjectConfigError(root)) {
        return;
    }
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
    if (getProjectConfigError(root)) {
        return;
    }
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
    if (getProjectConfigError(root)) {
        return;
    }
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
    if (getProjectConfigError(root)) {
        return;
    }
    if (!config.serial?.port) {
        showError('请先选择串口');
        return;
    }
    const resolvedToolsRoot = getToolsRoot(root);
    if (!resolvedToolsRoot) {
        showError(TOOLCHAIN_HINT);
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
    const toolsRoot = resolvedToolsRoot.replace(/'/g, "''");
    const workflowScript = getWorkflowScript(root);
    if (!fs.existsSync(workflowScript)) {
        showError(`工作流脚本不存在: ${workflowScript}`);
        return;
    }
    const scriptPath = workflowScript.replace(/'/g, "''");
    const projectRoot = root.replace(/'/g, "''");
    const command = `$env:STM32_TOOLS_ROOT = '${toolsRoot}'; powershell.exe -NoProfile -ExecutionPolicy Bypass -File '${scriptPath}' -Action serial -ProjectRoot '${projectRoot}'`;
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

function getToolChecks(root = getProjectRoot()) {
    const tools = getToolchain(root);
    return [
        { name: 'CMake', path: tools.cmake, kind: 'file', versionArgs: ['--version'], versionPattern: 'cmake version' },
        { name: 'Ninja', path: tools.ninja, kind: 'file', versionArgs: ['--version'], versionPattern: '^\\d+\\.\\d+' },
        { name: 'ARM GCC', path: tools.gcc, kind: 'file', versionArgs: ['--version'], versionPattern: 'arm-none-eabi-gcc' },
        { name: 'ARM GDB', path: tools.gdb, kind: 'file', versionArgs: ['--version'], versionPattern: 'GNU gdb' },
        { name: 'ARM size', path: tools.size, kind: 'file', versionArgs: ['--version'], versionPattern: 'GNU size' },
        { name: 'OpenOCD', path: tools.openocd, kind: 'file', versionArgs: ['--version'], versionPattern: 'Open On-Chip Debugger' },
        { name: 'OpenOCD scripts', path: tools.openocdScripts, kind: 'dir' },
        { name: 'Workflow script', path: getWorkflowScript(root), kind: 'file' }
    ];
}

function updateEnvironmentItem() {
    if (!environmentItem) {
        return;
    }
    if (!getToolsRoot()) {
        environmentItem.text = '$(warning) STM32 Env';
        environmentItem.tooltip = TOOLCHAIN_HINT;
        environmentItem.show();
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

async function checkEnvironment() {
    if (!outputChannel) {
        return;
    }
    const root = getProjectRoot();
    outputChannel.clear();
    outputChannel.appendLine('STM32 Workflow environment');
    if (!getToolsRoot(root)) {
        outputChannel.appendLine(`[MISS] 工具链: ${TOOLCHAIN_HINT}`);
        outputChannel.show(true);
        updateEnvironmentItem();
        return;
    }
    const results = await inspectTools(getToolChecks(root));
    if (!sameRoot(getProjectRoot(), root)) {
        return;
    }
    for (const result of results) {
        if (result.status === 'missing') {
            outputChannel.appendLine(`[MISS] ${result.name}: ${result.path}`);
        } else if (result.status === 'invalid') {
            outputChannel.appendLine(`[INVALID] ${result.name}: ${result.path} (${result.error})`);
        } else {
            outputChannel.appendLine(`[OK] ${result.name}: ${result.path}${result.version ? ` (${result.version})` : ''}`);
        }
    }
    outputChannel.show(true);
    updateEnvironmentItem();
}

function updateTargetItem() {
    if (!targetItem) {
        return;
    }
    const root = getProjectRoot();
    if (!root) {
        targetItem.hide();
        return;
    }
    const config = getProjectConfig(root);
    const probe = config.flash?.probe || 'cmsis-dap';
    const available = getAvailableTargets(root);
    const supported = config.bsp ? findBspTarget(config.bsp, available) : findTarget(config.device, available);
    targetItem.text = `${supported ? '$(chip)' : '$(warning)'} ${config.device || 'Unknown'} · ${probe}`;
    targetItem.tooltip = `STM32 目标: ${config.device || 'Unknown'}\n烧录探针: ${probe}\nOpenOCD: ${config.openocdTarget || '未配置'}${supported ? '' : '\n当前没有匹配 BSP，Build/Flash/Debug 已阻止'}`;
    targetItem.show();
}

async function selectTarget() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    if (getProjectConfigError(root)) {
        return;
    }
    const bspProject = hasBspDirectory(root);
    if (!bspProject && config.bsp) {
        showError(`工程没有 BSP 目录，但配置包含 bsp ${config.bsp}；本轮不会自动删除该字段，请备份 stm32.project.json 后手动移除再重新选择。`);
        return;
    }
    const previousTarget = String(config.bsp || config.device || '').toUpperCase();
    const availableTargets = getAvailableTargets(root);
    const choices = availableTargets.map((target) => ({
        label: target.device,
        description: `${Math.round((target.flash || 0) / 1024)} KB Flash / ${Math.round((target.ram || 0) / 1024)} KB RAM · ${target.openocdTarget || 'OpenOCD 未配置'}`,
        target
    }));
    choices.push({ label: '$(edit) 手动输入型号', description: '仅接受已有 BSP 的型号', custom: true });
    const picked = await vscode.window.showQuickPick(choices, { placeHolder: '选择 STM32 目标' });
    if (!picked) {
        return;
    }
    let target = picked.target;
    if (picked.custom) {
        const device = await vscode.window.showInputBox({ prompt: 'STM32 型号', value: config.device || 'STM32F103VE' });
        if (!device) {
            return;
        }
        target = findTarget(device, availableTargets);
        if (!target) {
            showError(`未找到 ${device} 的 BSP；当前仅支持 ${availableTargets.map((item) => item.device).join(', ')}`);
            return;
        }
    }
    const updated = { ...config };
    if (bspProject) {
        if (!target.bspId) {
            showError(`目标 ${target.device} 不是来自已校验的 BSP，未写入 bsp 字段`);
            return;
        }
        updated.device = target.device;
        updated.bsp = target.bspId;
        updated.openocdTarget = target.openocdTarget;
        updated.memory = { flash: target.flash, ram: target.ram };
        updated.debugConfig = `DAPLink: ${target.device}`;
        if (target.svdFile) {
            updated.svdFile = target.svdFile;
        }
        if (JSON.stringify(updated) !== JSON.stringify(config)) {
            saveProjectConfig(root, updated);
        }
        try {
            writeIntellisenseFallback(root, updated);
        } catch (error) {
            showError(`更新 IntelliSense 备用配置失败: ${error.message}`);
        }
        const intellisenseCheck = verifyIntellisenseFallback(root, updated);
        if (!intellisenseCheck.ok && intellisenseCheck.reason !== 'compile_commands.json not found') {
            vscode.window.showWarningMessage(`IntelliSense 备用宏与编译参数不一致: ${intellisenseCheck.reason || intellisenseCheck.missing.join(', ')}`);
        }
    } else {
        // Legacy projects keep their existing metadata untouched; their only
        // selectable target comes from the current device field.
        vscode.window.showInformationMessage(`STM32 目标: ${config.device || target.device}（旧工程无 BSP，配置保持不变）`);
        return;
    }
    updateTargetItem();
    updateSizeItem();
    vscode.window.showInformationMessage(`STM32 目标: ${updated.device}`);
    const newTarget = String(updated.bsp || updated.device || '').toUpperCase();
    if (previousTarget && previousTarget !== newTarget) {
        vscode.window.showWarningMessage(`已切换 BSP: ${previousTarget} -> ${newTarget}。BSP 只切换芯片/编译/链接配置，应用层外设和引脚是否兼容需自行确认。`);
    }
}

async function selectProbe() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    if (getProjectConfigError(root)) {
        return;
    }
    const picked = await vscode.window.showQuickPick([
        { label: 'CMSIS-DAP', value: 'cmsis-dap', description: 'DAPLink / CMSIS-DAP' },
        { label: 'ST-Link', value: 'stlink', description: 'ST-Link V2/V3' },
        { label: 'J-Link', value: 'jlink', description: 'SEGGER J-Link' }
    ], { placeHolder: '选择烧录探针' });
    if (!picked) {
        return;
    }
    config.flash = { ...(config.flash || {}), probe: picked.value };
    delete config.flash.interfaceConfig;
    saveProjectConfig(root, config);
    updateTargetItem();
    vscode.window.showInformationMessage(`烧录探针: ${picked.label}`);
}

async function targetMenu() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const picked = await vscode.window.showQuickPick([
        { label: '$(chip) 选择目标', description: config.device || '未选择', action: 'target' },
        { label: '$(debug) 选择烧录探针', description: config.flash?.probe || 'cmsis-dap', action: 'probe' },
        { label: '$(book) 打开 SVD 外设文件', description: config.svdFile || '未配置', action: 'svd' }
    ], { placeHolder: 'STM32 目标 / 探针' });
    if (!picked) {
        return;
    }
    if (picked.action === 'target') {
        await selectTarget();
    } else if (picked.action === 'probe') {
        await selectProbe();
    } else {
        openSvd();
    }
}

function openSvd() {
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = getProjectConfig(root);
    const relative = config.svdFile;
    if (!relative) {
        showError('当前工程未配置 SVD 文件');
        return;
    }
    const svd = path.isAbsolute(relative) ? relative : path.join(root, relative);
    if (!fs.existsSync(svd)) {
        showError(`SVD 文件不存在: ${svd}`);
        return;
    }
    vscode.commands.executeCommand('vscode.open', vscode.Uri.file(svd));
}

async function selectProject() {
    invalidateProjectRoots();
    const folders = getProjectFolders();
    if (folders.length === 0) {
        showError('没有找到 STM32 工程');
        return;
    }
    const picked = await vscode.window.showQuickPick(
        folders.map((folder) => ({
            label: path.basename(folder.uri.fsPath),
            description: folder.uri.fsPath,
            root: folder.uri.fsPath
        })),
        { placeHolder: '选择当前 STM32 工程' }
    );
    if (!picked) {
        return;
    }
    const targetRoot = path.resolve(picked.root);
    const configPath = path.join(targetRoot, 'stm32.project.json');
    if (!fs.existsSync(configPath)) {
        showError(`工程已失效，缺少 stm32.project.json: ${targetRoot}`);
        return;
    }
    const mainFile = path.join(targetRoot, 'User', 'main.c');
    const openFile = fs.existsSync(mainFile) ? mainFile : configPath;
    try {
        await vscode.window.showTextDocument(vscode.Uri.file(openFile), { preview: false });
    } catch (error) {
        showError(`无法打开工程文件 ${openFile}: ${error.message}`);
        return;
    }
    const resolvedRoot = getProjectRoot();
    if (!sameRoot(resolvedRoot, targetRoot)) {
        showError(`切换工程失败：当前活动文件没有解析到 ${targetRoot}`);
        return;
    }
    selectedProjectRoot = targetRoot;
    if (extensionContext) {
        await extensionContext.workspaceState.update('stm32.selectedProjectRoot', selectedProjectRoot);
    }
    sizeRequestId += 1;
    sizeRefreshInFlight = false;
    if (sizeItem) {
        sizeItem.hide();
    }
    updateVisibility();
    updateEnvironmentItem();
}

function updateProjectItem() {
    if (!projectItem) {
        return;
    }
    const folders = getProjectFolders();
    const root = getProjectRoot();
    if (!root) {
        projectItem.hide();
        return;
    }
    projectItem.text = `$(folder) ${path.basename(root)}`;
    projectItem.tooltip = folders.length > 1 ? '切换当前 STM32 工程' : `当前 STM32 工程: ${root}`;
    projectItem.show();
}

function readSize(root, config) {
    return new Promise((resolve, reject) => {
        const elf = resolveBuildContext(root, config).elf;
        if (!fs.existsSync(elf)) {
            reject(new Error(`ELF not found: ${elf}`));
            return;
        }
        const sizeTool = getToolchain(root).size;
        if (!fs.existsSync(sizeTool)) {
            reject(new Error(`size tool not found: ${sizeTool}`));
            return;
        }
        execFile(sizeTool, ['-A', elf], { timeout: 5000, windowsHide: true }, (error, stdout) => {
            if (error) {
                reject(error);
                return;
            }
            try {
                const memory = getMemory(config, getAvailableTargets(root));
                resolve(computeSize(parseSizeSections(stdout), memory));
            } catch (parseError) {
                reject(parseError);
            }
        });
    });
}

async function updateSizeItem() {
    if (!sizeItem || sizeRefreshInFlight) {
        return;
    }
    const requestId = ++sizeRequestId;
    sizeRefreshInFlight = true;
    try {
        const root = getProjectRoot();
        if (!root) {
            sizeItem.hide();
            return;
        }
        const config = getProjectConfig(root);
        const data = await readSize(root, config);
        if (requestId !== sizeRequestId || !sameRoot(getProjectRoot(), root)) {
            return;
        }
        const current = getProjectConfig(root);
        if (String(current.bsp || current.device || '').toUpperCase() !== String(config.bsp || config.device || '').toUpperCase()) {
            return;
        }
        sizeItem.text = `$(dashboard) ${data.flashPct.toFixed(1)}% / ${data.ramPct.toFixed(1)}%`;
        sizeItem.tooltip = `Flash: ${data.flash} / ${data.memory.flash} B (${data.flashPct.toFixed(2)}%)\nRAM: ${data.ram} / ${data.memory.ram} B (${data.ramPct.toFixed(2)}%)`;
        sizeItem.show();
    } catch {
        if (requestId === sizeRequestId) {
            sizeItem.hide();
        }
    } finally {
        if (requestId === sizeRequestId) {
            sizeRefreshInFlight = false;
        }
    }
}

async function showSize() {
    if (!outputChannel) {
        return;
    }
    const root = getProjectRoot();
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    outputChannel.clear();
    outputChannel.appendLine('STM32 Flash/RAM usage');
    try {
        const data = await readSize(root, getProjectConfig(root));
        outputChannel.appendLine(`text: ${data.text} B`);
        outputChannel.appendLine(`data: ${data.data} B`);
        outputChannel.appendLine(`bss:  ${data.bss} B`);
        outputChannel.appendLine(`Flash: ${data.flash} / ${data.memory.flash} B (${data.flashPct.toFixed(2)}%)`);
        outputChannel.appendLine(`RAM:   ${data.ram} / ${data.memory.ram} B (${data.ramPct.toFixed(2)}%)`);
    } catch (error) {
        outputChannel.appendLine(error.message);
    }
    outputChannel.show(true);
    updateSizeItem();
}

async function newProject() {
    const configured = vscode.workspace.getConfiguration('stm32Workflow').get('templatePath');
    let template = configured;
    if (!template || !fs.existsSync(template)) {
        const pickedTemplate = await vscode.window.showOpenDialog({
            canSelectFolders: true,
            canSelectFiles: false,
            openLabel: '选择 STM32 模板目录'
        });
        if (!pickedTemplate || pickedTemplate.length === 0) {
            return;
        }
        template = pickedTemplate[0].fsPath;
    }

    const targetParent = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        openLabel: '选择新工程父目录'
    });
    if (!targetParent || targetParent.length === 0) {
        return;
    }
    const name = await vscode.window.showInputBox({ prompt: '新工程目录名', value: 'stm32_project' });
    if (!name) {
        return;
    }
    if (/[<>:"/\\|?*\x00-\x1F]/.test(name) || name === '.' || name === '..' || /[. ]$/.test(name)) {
        showError('工程名不能包含 Windows 非法字符，也不能以点或空格结尾');
        return;
    }
    const parent = path.resolve(targetParent[0].fsPath);
    const destination = path.resolve(parent, name);
    if (!destination.startsWith(`${parent}${path.sep}`)) {
        showError('目标路径必须位于所选父目录内');
        return;
    }
    if (!fs.statSync(template).isDirectory()) {
        showError(`模板不是目录: ${template}`);
        return;
    }
    if (fs.existsSync(destination)) {
        showError(`目标已存在: ${destination}`);
        return;
    }
    const targetName = name.replace(/[^A-Za-z0-9_]/g, '_') || 'stm32_project';
    try {
        fs.cpSync(template, destination, { recursive: true });
        const cmakePath = path.join(destination, 'CMakeLists.txt');
        if (fs.existsSync(cmakePath)) {
            const cmake = fs.readFileSync(cmakePath, 'utf8').replace(/project\s*\(\s*[^\s)]+/i, `project(${targetName}`);
            fs.writeFileSync(cmakePath, cmake, 'utf8');
        }
        const launchPath = path.join(destination, '.vscode', 'launch.example.json');
        if (fs.existsSync(launchPath)) {
            const launch = fs.readFileSync(launchPath, 'utf8').replaceAll('stm32f103_can.elf', `${targetName}.elf`);
            fs.writeFileSync(launchPath, launch, 'utf8');
        }
        const configPath = path.join(destination, 'stm32.project.json');
        if (fs.existsSync(configPath)) {
            const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            config.name = targetName;
            fs.writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`, 'utf8');
        }
    } catch (error) {
        if (fs.existsSync(destination)) {
            fs.rmSync(destination, { recursive: true, force: true });
        }
        showError(`创建工程失败: ${error.message}`);
        return;
    }
    vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(destination), { forceNewWindow: true });
}

async function importKeil() {
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: true,
        canSelectFolders: false,
        filters: { Keil: ['uvprojx'] },
        openLabel: '选择 Keil 工程'
    });
    if (!picked || picked.length === 0) {
        return;
    }
    const uvprojx = picked[0].fsPath;
    const rawXml = fs.readFileSync(uvprojx);
    let xml = rawXml.toString('utf8');
    if (xml.includes('\uFFFD')) {
        try {
            xml = new TextDecoder('gb18030').decode(rawXml);
        } catch {
        }
    }
    const targets = parseKeilProject(xml);
    if (targets.length === 0 || !/<Project[\s>]/i.test(xml)) {
        showError('不是有效的 Keil .uvprojx：没有找到 Target');
        return;
    }
    let target = targets[0];
    if (targets.length > 1) {
        const pickedTarget = await vscode.window.showQuickPick(
            targets.map((item) => ({
                label: item.targetName || '未命名 Target',
                description: item.device || '',
                target: item
            })),
            { placeHolder: '选择要迁移的 Keil Target' }
        );
        if (!pickedTarget) {
            return;
        }
        target = pickedTarget.target;
    }
    const { targetName, device, defines, includePaths, files, counts, fileOptions } = target;
    if (!device || !targetName) {
        showError('Keil Target 缺少 Device 或 TargetName');
        return;
    }
    const parent = await vscode.window.showOpenDialog({
        canSelectFolders: true,
        canSelectFiles: false,
        openLabel: '选择导入工程目录'
    });
    if (!parent || parent.length === 0) {
        return;
    }
    const root = parent[0].fsPath;
    const preset = findTarget(device, getAvailableTargets(root));
    const report = {
        source: uvprojx,
        targetName,
        device,
        matchedBsp: preset?.bspId || null,
        defines,
        includePaths,
        sourceFiles: files,
        counts,
        fileOptions,
        groups: target.groups
    };
    fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
    fs.writeFileSync(path.join(root, '.vscode', 'keil-import.json'), `${JSON.stringify(report, null, 4)}\n`, 'utf8');
    if (!preset) {
        vscode.window.showWarningMessage(`Keil 工程信息已提取（${targetName}），但 ${device} 没有匹配 BSP；未生成 stm32.project.json，避免用 F103 模板错误编译。`);
        return;
    }
    const configPath = path.join(root, 'stm32.project.json');
    const existingConfig = fs.existsSync(configPath) ? getProjectConfig(root) : {};
    if (getProjectConfigError(root)) {
        return;
    }
    if (!hasBspDirectory(root) && existingConfig.bsp) {
        showError(`工程没有 BSP 目录，但现有 stm32.project.json 包含 bsp ${existingConfig.bsp}；本轮不会自动删除，请备份后手动移除再导入。`);
        return;
    }
    const merged = mergeKeilConfig(existingConfig, target, preset);
    fs.writeFileSync(configPath, `${JSON.stringify(merged.config, null, 4)}\n`, 'utf8');
    if (hasBspDirectory(root)) {
        try {
            writeIntellisenseFallback(root, merged.config);
        } catch (error) {
            showError(`更新 IntelliSense 备用配置失败: ${error.message}`);
        }
    }
    if (merged.namePreserved && merged.previousName !== targetName) {
        vscode.window.showWarningMessage(`项目名称保留为 ${merged.previousName}，未用 Keil TargetName ${targetName} 覆盖。`);
    }
    if (outputChannel) {
        outputChannel.appendLine(`Keil import: ${targetName} (${device})`);
        outputChannel.appendLine(`  BSP: ${preset.bspId || 'legacy project (no BSP)'}`);
        outputChannel.appendLine(`  Project name: ${merged.config.name}${merged.namePreserved ? ' (preserved)' : ''}`);
        outputChannel.appendLine(`  C/C++/ASM/Header: ${counts.c}/${counts.cpp}/${counts.asm}/${counts.header}`);
        outputChannel.appendLine(`  Include paths: ${includePaths.length}, file overrides: ${fileOptions.length}`);
        outputChannel.appendLine(`  Groups: ${target.groups.map((group) => `${group.name}(${group.files.length})`).join(', ')}`);
    }
    vscode.window.showInformationMessage(`Keil 工程信息已导入: ${targetName} (${files.length} 个文件, ${preset.bspId ? `BSP ${preset.bspId}` : '旧工程无 BSP，仅保留 device'})`);
}

async function debugProject() {
    const context = captureProjectContext();
    const root = context?.root;
    if (!root) {
        showError('请先打开 STM32 项目文件夹');
        return;
    }
    const config = context.config;
    if (getProjectConfigError(root)) {
        return;
    }
    if (!getBuildGuard(root, config)) {
        return;
    }
    const toolsRoot = getToolsRoot(root);
    if (!toolsRoot) {
        showError(TOOLCHAIN_HINT);
        return;
    }
    const tools = getToolchain(root);
    for (const [name, file] of [['ARM GDB', tools.gdb], ['OpenOCD', tools.openocd]]) {
        if (!fs.existsSync(file)) {
            showError(`调试需要 ${name}，但未找到: ${file}`);
            return;
        }
    }
    if (vscode.extensions && typeof vscode.extensions.getExtension === 'function'
        && !vscode.extensions.getExtension('marus25.cortex-debug')) {
        showError('未安装 marus25.cortex-debug 扩展，无法启动调试');
        return;
    }
    const elf = resolveBuildContext(root, config).elf;
    const built = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'STM32: 增量编译中...' },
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
    if (!isContextCurrent(context)) {
        showError('编译期间工程或目标已改变，已取消本次调试；请重新确认后执行。');
        return;
    }
    if (!fs.existsSync(elf)) {
        showError(`编译后未找到 ELF: ${elf}`);
        return;
    }
    if (!isContextCurrent(context)) {
        showError('工程或目标已改变，已取消本次调试；请重新确认后执行。');
        return;
    }
    try {
        const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root));
        if (!folder) {
            showError('当前工程不在 VS Code 工作区中，无法启动调试');
            return;
        }
        const mode = /RTT/i.test(config.debugConfig || '') ? 'rtt'
            : /SWO/i.test(config.debugConfig || '') ? 'swo' : 'plain';
        const debugConfiguration = buildDebugConfiguration(root, config, tools, mode);
        const started = await vscode.debug.startDebugging(folder, debugConfiguration);
        if (!started) {
            showError(`调试配置启动失败: ${debugConfiguration.name} (${debugConfiguration.executable})；请确认已安装 marus25.cortex-debug、调试探针已连接且目标板已上电`);
        }
    } catch (error) {
        showError(`调试启动失败: ${error.message}`);
    }
}

function updateVisibility() {
    const visible = Boolean(getProjectRoot());
    vscode.commands.executeCommand('setContext', 'stm32Workflow.hasProject', visible);
    for (const item of items) {
        if (visible) {
            item.show();
        } else {
            item.hide();
        }
    }
    updateSerialItem();
    updateProjectItem();
    updateTargetItem();
    updateSizeItem();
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
    extensionContext = context;
    selectedProjectRoot = undefined;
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
        vscode.commands.registerCommand('stm32Workflow.checkEnvironment', checkEnvironment),
        vscode.commands.registerCommand('stm32Workflow.selectProject', selectProject),
        vscode.commands.registerCommand('stm32Workflow.selectTarget', selectTarget),
        vscode.commands.registerCommand('stm32Workflow.selectProbe', selectProbe),
        vscode.commands.registerCommand('stm32Workflow.targetMenu', targetMenu),
        vscode.commands.registerCommand('stm32Workflow.showSize', showSize),
        vscode.commands.registerCommand('stm32Workflow.openSvd', openSvd),
        vscode.commands.registerCommand('stm32Workflow.newProject', newProject),
        vscode.commands.registerCommand('stm32Workflow.importKeil', importKeil)
    );

    createItem('$(tools) Build', 'STM32: 编译当前工程', 'stm32Workflow.build', 100);
    createItem('$(zap) Flash', 'STM32: 编译并烧录当前工程', 'stm32Workflow.flash', 99);
    createItem('$(trash) Clean', 'STM32: 清理构建目录', 'stm32Workflow.clean', 98);
    createItem('$(debug-alt) Debug', 'STM32: 启动 DAPLink 调试', 'stm32Workflow.debug', 97);
    createItem('$(plug) Select Port', 'STM32: 选择串口', 'stm32Workflow.serial', 96);
    projectItem = createItem('$(folder) Project', '切换当前 STM32 工程', 'stm32Workflow.selectProject', 95);
    targetItem = createItem('$(chip) STM32', 'STM32: 选择目标/探针', 'stm32Workflow.targetMenu', 94);
    sizeItem = createItem('$(dashboard) Size', 'STM32: Flash/RAM 使用率', 'stm32Workflow.showSize', 93);

    environmentItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 92);
    environmentItem.command = 'stm32Workflow.checkEnvironment';
    context.subscriptions.push(environmentItem);

    updateVisibility();
    updateEnvironmentItem();
    sizeTimer = setInterval(() => updateSizeItem(), 5000);
    context.subscriptions.push({ dispose: () => clearInterval(sizeTimer) });
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => {
        invalidateProjectRoots();
        updateVisibility();
    }));
    context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateVisibility));
    context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => {
        if (path.basename(document.fileName) === 'stm32.project.json') {
            invalidateProjectRoots();
            updateVisibility();
            updateSerialItem();
            updateTargetItem();
            updateSizeItem();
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

module.exports = {
    activate,
    deactivate,
    __test: {
        getAvailableTargets,
        getBuildGuard,
        getProjectConfig,
        getProjectConfigError,
        getProjectRoot,
        selectProject,
        selectTarget,
        runAction,
        debugProject,
        openSerialMonitor,
        importKeil,
        listSerialPorts,
        selectSerialPort,
        describePort,
        updateSizeItem,
        updateVisibility,
        getStatusSnapshot: () => ({
            project: projectItem ? projectItem.text : undefined,
            target: targetItem ? targetItem.text : undefined,
            size: sizeItem ? sizeItem.text : undefined,
            environment: environmentItem
                ? { text: environmentItem.text, tooltip: environmentItem.tooltip, visible: environmentItem.visible }
                : undefined
        })
    }
};
