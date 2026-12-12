'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function loadExtension(root, activeFile) {
    const originalLoad = Module._load;
    Module._load = function load(request, parent, isMain) {
        if (request === 'vscode') {
            return {
                Uri: { file: (value) => ({ fsPath: value, uri: value }) },
                workspace: {
                    workspaceFolders: [{ uri: { fsPath: root } }],
                    getConfiguration: () => ({ get: () => undefined })
                },
                window: {
                    activeTextEditor: activeFile ? { document: { uri: { fsPath: activeFile } } } : undefined,
                    showErrorMessage: () => {}
                }
            };
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const file = path.join(__dirname, '..', 'extension.js');
        delete require.cache[require.resolve(file)];
        return require(file).__test;
    } finally {
        Module._load = originalLoad;
    }
}

test('active file outside a configured project does not fall back to another project', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-root-'));
    try {
        const projectA = path.join(root, 'project-a');
        const projectB = path.join(root, 'project-b');
        fs.mkdirSync(projectA, { recursive: true });
        fs.mkdirSync(projectB, { recursive: true });
        fs.writeFileSync(path.join(projectA, 'stm32.project.json'), '{}');
        fs.writeFileSync(path.join(projectB, 'main.c'), 'int main(void) { return 0; }\n');

        assert.equal(loadExtension(root, path.join(projectB, 'main.c')).getProjectRoot(), undefined);
        assert.equal(loadExtension(root, path.join(projectA, 'main.c')).getProjectRoot(), projectA);
        assert.equal(loadExtension(root, undefined).getProjectRoot(), undefined);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
