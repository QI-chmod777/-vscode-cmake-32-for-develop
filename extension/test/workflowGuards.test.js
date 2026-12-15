'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { detectToolsRootFromPath } = require('../lib/toolchain');
const { resolveBuildContext } = require('../lib/buildContext');

const repo = path.join(__dirname, '..', '..');
const workflow = path.join(repo, 'scripts', 'stm32-workflow.ps1');
const environment = path.join(repo, 'scripts', 'check-environment.ps1');
const packager = path.join(repo, 'scripts', 'build-extension.ps1');

function resolveToolsRoot() {
    const root = process.env.STM32_TOOLS_ROOT || detectToolsRootFromPath(process.env.PATH);
    if (!root || !fs.existsSync(path.join(root, 'cmake', 'bin', 'cmake.exe'))) {
        return undefined;
    }
    return root;
}

function runPowerShell(script, args, options = {}) {
    return spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...args], {
        encoding: 'utf8',
        timeout: 300000,
        ...options
    });
}

function output(result) {
    return `${result.stdout || ''}${result.stderr || ''}`;
}

function flat(result) {
    return output(result).replace(/\r?\n\s*\+?\s*/g, '');
}

function copyProject(relative) {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-workflow-'));
    fs.cpSync(path.join(repo, relative), target, {
        recursive: true,
        filter: (entry) => {
            const name = path.basename(entry);
            return name !== '.git' && name !== 'build';
        }
    });
    return target;
}

test('environment check separates build and debug tools and returns non-zero on failure', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const toolsRoot = resolveToolsRoot();
    if (!toolsRoot) {
        t.skip('toolchain not available');
        return;
    }
    const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-tools-'));
    try {
        for (const name of ['cmake', 'ninja', 'gcc-arm-none-eabi']) {
            fs.symlinkSync(path.join(toolsRoot, name), path.join(fakeRoot, name), 'junction');
        }
        fs.mkdirSync(path.join(fakeRoot, 'stm32-workflow'), { recursive: true });
        fs.copyFileSync(workflow, path.join(fakeRoot, 'stm32-workflow', 'stm32-workflow.ps1'));

        const buildOnly = runPowerShell(environment, ['-ToolsRoot', fakeRoot]);
        assert.equal(buildOnly.status, 0, output(buildOnly));
        assert.match(output(buildOnly), /Environment looks complete/);

        const withDebug = runPowerShell(environment, ['-ToolsRoot', fakeRoot, '-IncludeDebug']);
        assert.equal(withDebug.status, 1, output(withDebug));
        assert.match(output(withDebug), /OpenOCD/);

        const missing = runPowerShell(environment, ['-ToolsRoot', path.join(fakeRoot, 'missing')]);
        assert.equal(missing.status, 1, output(missing));
        assert.match(output(missing), /\[MISS\]/);
    } finally {
        fs.rmSync(fakeRoot, { recursive: true, force: true });
    }
});

test('workflow reports a wrong explicit tools root instead of falling back', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    const bogus = path.join(root, 'not-a-toolchain');
    try {
        const result = runPowerShell(workflow, ['-Action', 'build', '-ProjectRoot', root], {
            cwd: root,
            env: { ...process.env, STM32_TOOLS_ROOT: bogus }
        });
        assert.equal(result.status, 1);
        assert.match(output(result), /CMake not found/);
        assert.ok(flat(result).includes(path.join(bogus, 'cmake', 'bin', 'cmake.exe')));
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('Node and PowerShell agree on the external build directory and ELF', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const toolsRoot = resolveToolsRoot();
    if (!toolsRoot) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    const externalRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-external-'));
    try {
        const configPath = path.join(root, 'stm32.project.json');
        const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        config.buildDirectoryMode = 'external';
        config.externalBuildRoot = externalRoot;
        fs.writeFileSync(configPath, `${JSON.stringify(config, null, 4)}\n`, 'utf8');

        const result = runPowerShell(workflow, ['-Action', 'build', '-ProjectRoot', root], {
            cwd: root,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
        });
        assert.equal(result.status, 0, output(result));

        const context = resolveBuildContext(root, config);
        assert.equal(context.external, true);
        assert.ok(context.directory.startsWith(externalRoot));
        assert.equal(fs.existsSync(context.elf), true, `missing ELF at ${context.elf}`);
        assert.match(output(result), /-B /);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(externalRoot, { recursive: true, force: true });
    }
});

test('build log highlights diagnostics and ends with a Keil-style summary line', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const toolsRoot = resolveToolsRoot();
    if (!toolsRoot) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    try {
        fs.appendFileSync(path.join(root, 'User', 'main.c'), '\nvoid build_log_warning_fixture(void) { int unused = 0; }\n', 'utf8');
        const result = runPowerShell(workflow, ['-Action', 'build', '-ProjectRoot', root], {
            cwd: root,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
        });
        assert.equal(result.status, 0, output(result));
        const text = output(result);
        assert.doesNotMatch(text, /BUILD SUMMARY/);
        assert.match(text.trimEnd().split(/\r?\n/).pop(), /^"[^"]+\.elf" - 0 Error\(s\), [1-9]\d* Warning\(s\)\.$/);
        assert.match(text, /unused variable 'unused'|unused variable .unused./);
        assert.match(text, /warning:.*\(\d+\)\s*$/m);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('build log reports errors and a failed summary with a non-zero exit code', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const toolsRoot = resolveToolsRoot();
    if (!toolsRoot) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    try {
        fs.appendFileSync(path.join(root, 'User', 'main.c'), '\nvoid build_log_error_fixture(void) { int x = ; }\n', 'utf8');
        const result = runPowerShell(workflow, ['-Action', 'build', '-ProjectRoot', root], {
            cwd: root,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
        });
        assert.equal(result.status, 1);
        const text = output(result);
        assert.doesNotMatch(text, /BUILD SUMMARY|FullyQualifiedErrorId/);
        assert.match(text.trimEnd().split(/\r?\n/).pop(), /^"[^"]+\.elf" - [1-9]\d* Error\(s\), \d+ Warning\(s\)\.$/);
        assert.match(text, /error:.*\(1\)\s*$/m);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('template build has no newlib-nano syscall warnings', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const toolsRoot = resolveToolsRoot();
    if (!toolsRoot) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    try {
        const result = runPowerShell(workflow, ['-Action', 'build', '-ProjectRoot', root], {
            cwd: root,
            env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
        });
        assert.equal(result.status, 0, output(result));
        assert.doesNotMatch(output(result), /is not implemented and will always fail/);
        assert.match(output(result).trimEnd().split(/\r?\n/).pop(), /^"[^"]+\.elf" - 0 Error\(s\), 0 Warning\(s\)\.$/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('keilkill only removes known Keil outputs and leaves CMake and unrelated files', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-keilkill-'));
    const project = path.join(base, 'project');
    const caller = path.join(base, 'caller');
    try {
        fs.mkdirSync(project, { recursive: true });
        fs.mkdirSync(caller, { recursive: true });
        fs.copyFileSync(path.join(repo, 'templates', 'stm32f103_can', 'keilkill.bat'), path.join(project, 'keilkill.bat'));
        fs.writeFileSync(path.join(project, 'stm32.project.json'), '{}');

        const keilDir = path.join(project, 'Project', 'RVMDK（uv5）');
        const directories = [
            path.join(project, 'Output'),
            path.join(project, 'Listing'),
            path.join(project, 'build', 'STM32F103VE', 'debug'),
            path.join(project, 'User'),
            path.join(keilDir, 'Output'),
            path.join(project, 'Output', 'nested')
        ];
        for (const directory of directories) {
            fs.mkdirSync(directory, { recursive: true });
        }
        fs.writeFileSync(path.join(keilDir, 'Template.uvprojx'), '<Project />');

        const removable = [
            path.join(project, 'Output', 'old.map'),
            path.join(project, 'Output', 'old.o'),
            path.join(project, 'Listing', 'old.lst'),
            path.join(keilDir, 'Output', 'old.axf')
        ];
        const keep = [
            path.join(project, 'build', 'STM32F103VE', 'debug', 'app.o'),
            path.join(project, 'build', 'STM32F103VE', 'debug', 'app.d'),
            path.join(project, 'build', 'STM32F103VE', 'debug', 'app.map'),
            path.join(project, 'User', 'keep.map'),
            path.join(project, 'Output', 'nested', 'keep.o'),
            path.join(caller, 'unrelated.o')
        ];
        for (const file of [...removable, ...keep]) {
            fs.writeFileSync(file, 'x');
        }

        const result = spawnSync('cmd.exe', ['/d', '/c', path.join(project, 'keilkill.bat')], {
            cwd: caller,
            encoding: 'utf8',
            timeout: 60000
        });
        assert.equal(result.status, 0, output(result));

        for (const file of removable) {
            assert.equal(fs.existsSync(file), false, `should be removed: ${file}`);
        }
        for (const file of keep) {
            assert.equal(fs.existsSync(file), true, `must be kept: ${file}`);
        }
    } finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test('keilkill refuses to run outside an STM32 Workflow project', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-keilkill-guard-'));
    try {
        fs.copyFileSync(path.join(repo, 'templates', 'stm32f103_can', 'keilkill.bat'), path.join(base, 'keilkill.bat'));
        fs.mkdirSync(path.join(base, 'Output'), { recursive: true });
        fs.writeFileSync(path.join(base, 'Output', 'old.o'), 'x');

        const result = spawnSync('cmd.exe', ['/d', '/c', path.join(base, 'keilkill.bat')], {
            cwd: base,
            encoding: 'utf8',
            timeout: 60000
        });
        assert.equal(result.status, 1, output(result));
        assert.equal(fs.existsSync(path.join(base, 'Output', 'old.o')), true);
    } finally {
        fs.rmSync(base, { recursive: true, force: true });
    }
});

test('packaging rejects a version that disagrees with package.json', (t) => {
    if (process.platform !== 'win32') {
        t.skip('Windows only');
        return;
    }
    const result = runPowerShell(packager, ['-Version', '9.9.9']);
    assert.notEqual(result.status, 0);
    assert.match(output(result), /does not match package\.json version/);
});
