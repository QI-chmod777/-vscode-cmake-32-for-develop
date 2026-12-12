'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('module');
const path = require('path');

test('extension module loads with the vscode API mocked', () => {
    const originalLoad = Module._load;
    Module._load = function load(request, parent, isMain) {
        if (request === 'vscode') {
            return {};
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        const extensionPath = path.join(__dirname, '..', 'extension.js');
        delete require.cache[require.resolve(extensionPath)];
        const extension = require(extensionPath);
        assert.equal(typeof extension.activate, 'function');
        assert.equal(typeof extension.deactivate, 'function');
    } finally {
        Module._load = originalLoad;
    }
});
