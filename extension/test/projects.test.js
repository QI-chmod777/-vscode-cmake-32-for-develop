'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { discoverProjectRoots } = require('../lib/projects');

test('discoverProjectRoots finds nested projects and skips build/vendor directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-projects-'));
    try {
        fs.mkdirSync(path.join(root, '01_LED'), { recursive: true });
        fs.writeFileSync(path.join(root, '01_LED', 'stm32.project.json'), '{}');
        fs.mkdirSync(path.join(root, 'deep', '02_UART'), { recursive: true });
        fs.writeFileSync(path.join(root, 'deep', '02_UART', 'stm32.project.json'), '{}');
        fs.mkdirSync(path.join(root, 'build', 'ignored'), { recursive: true });
        fs.writeFileSync(path.join(root, 'build', 'ignored', 'stm32.project.json'), '{}');

        const roots = discoverProjectRoots(root);
        assert.deepEqual(roots.sort(), [
            path.join(root, '01_LED'),
            path.join(root, 'deep', '02_UART')
        ].sort());
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('discoverProjectRoots returns the workspace root when it is a project', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-project-'));
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), '{}');
        assert.deepEqual(discoverProjectRoots(root), [root]);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('discoverProjectRoots keeps a parent project and its child project', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-parent-'));
    try {
        fs.writeFileSync(path.join(root, 'stm32.project.json'), '{}');
        fs.mkdirSync(path.join(root, 'child'), { recursive: true });
        fs.writeFileSync(path.join(root, 'child', 'stm32.project.json'), '{}');
        assert.deepEqual(discoverProjectRoots(root).sort(), [root, path.join(root, 'child')].sort());
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
