'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveToolsRoot, createToolchain } = require('../lib/toolchain');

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

test('tools root skips missing higher-priority entries', () => {
    const result = resolveToolsRoot({
        projectRoot: 'C:\\missing-project',
        envRoot: 'C:\\missing-env',
        settingRoot: 'C:\\setting-tools',
        exists: (candidate) => candidate === 'C:\\setting-tools'
    });
    assert.equal(result, 'C:\\setting-tools');
});

test('toolchain paths share one root', () => {
    const tools = createToolchain('C:\\tools');
    assert.equal(tools.cmake, path.join('C:\\tools', 'cmake', 'bin', 'cmake.exe'));
    assert.equal(tools.openocdScripts, path.join('C:\\tools', 'openocd', 'openocd', 'scripts'));
});
