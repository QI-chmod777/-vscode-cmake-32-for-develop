'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { resolveWorkflowScript } = require('../lib/paths');

test('workflow script prefers an existing environment override', () => {
    const envScript = 'C:\\override\\stm32-workflow.ps1';
    const result = resolveWorkflowScript({
        envScript,
        extensionDir: 'C:\\ext',
        toolsRoot: 'C:\\tools',
        exists: (candidate) => candidate === envScript
    });
    assert.equal(result, envScript);
});

test('workflow script falls back to packaged extension script', () => {
    const expected = path.join('C:\\ext', 'scripts', 'stm32-workflow.ps1');
    const result = resolveWorkflowScript({
        extensionDir: 'C:\\ext',
        toolsRoot: 'C:\\tools',
        exists: (candidate) => candidate === expected
    });
    assert.equal(result, expected);
});

test('workflow script falls back to tools root', () => {
    const expected = path.join('C:\\tools', 'stm32-workflow', 'stm32-workflow.ps1');
    const result = resolveWorkflowScript({
        extensionDir: 'C:\\ext',
        toolsRoot: 'C:\\tools',
        exists: (candidate) => candidate === expected
    });
    assert.equal(result, expected);
});
