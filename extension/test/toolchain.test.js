'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveToolsRoot, detectToolsRootFromPath, createToolchain, inspectTools } = require('../lib/toolchain');

test('tools root priority is project -> env -> setting -> detected', () => {
    const existing = new Set(['C:\\project-tools', 'C:\\env-tools', 'C:\\setting-tools', 'C:\\detected']);
    const result = resolveToolsRoot({
        projectRoot: 'C:\\project-tools',
        envRoot: 'C:\\env-tools',
        settingRoot: 'C:\\setting-tools',
        defaults: ['C:\\detected'],
        exists: (candidate) => existing.has(candidate)
    });
    assert.equal(result, 'C:\\project-tools');
});

test('an explicit missing tools root is not silently replaced', () => {
    const result = resolveToolsRoot({
        projectRoot: 'C:\\missing-project',
        envRoot: 'C:\\missing-env',
        settingRoot: 'C:\\setting-tools',
        exists: (candidate) => candidate === 'C:\\setting-tools'
    });
    assert.equal(result, 'C:\\missing-project');
});

test('toolchain auto-detection uses a CMake/Ninja layout on PATH', () => {
    const cmakeBin = path.join('C:\\detected', 'cmake', 'bin');
    const result = detectToolsRootFromPath(cmakeBin, (file) => {
        return file === path.join(cmakeBin, 'cmake.exe')
            || file === path.join('C:\\detected', 'ninja', 'ninja.exe');
    });
    assert.equal(result, 'C:\\detected');
});

test('toolchain paths share one root', () => {
    const tools = createToolchain('C:\\tools');
    assert.equal(tools.cmake, path.join('C:\\tools', 'cmake', 'bin', 'cmake.exe'));
    assert.equal(tools.openocdScripts, path.join('C:\\tools', 'openocd', 'openocd', 'scripts'));
});

test('inspectTools reports missing, directory, valid and invalid tools', async () => {
    const definitions = [
        { name: 'CMake', path: 'C:\\tools\\cmake.exe', kind: 'file', versionArgs: ['--version'] },
        { name: 'Scripts', path: 'C:\\tools\\scripts', kind: 'dir' },
        { name: 'Missing', path: 'C:\\tools\\missing.exe', kind: 'file' },
        { name: 'Broken', path: 'C:\\tools\\broken.exe', kind: 'file', versionArgs: ['--version'] }
    ];
    const results = await inspectTools(definitions, {
        exists: (file) => !file.includes('missing.exe'),
        run: async (file) => {
            if (file.includes('broken.exe')) {
                throw new Error('bad executable');
            }
            return 'tool version 1.2.3\n';
        }
    });
    assert.deepEqual(results.map((item) => item.status), ['ok', 'ok', 'missing', 'invalid']);
    assert.equal(results[0].version, 'tool version 1.2.3');
});

test('inspectTools accepts a version pattern when a tool exits non-zero', async () => {
    const definitions = [
        { name: 'OpenOCD', path: 'C:\\tools\\openocd.exe', kind: 'file', versionArgs: ['--version'], versionPattern: 'Open On-Chip Debugger' }
    ];
    const results = await inspectTools(definitions, {
        exists: () => true,
        run: async () => {
            const error = new Error('exit 1');
            error.output = 'xPack Open On-Chip Debugger 0.12.0\n';
            throw error;
        }
    });
    assert.equal(results[0].status, 'ok');
    assert.ok(results[0].version.includes('Open On-Chip Debugger'));
});
