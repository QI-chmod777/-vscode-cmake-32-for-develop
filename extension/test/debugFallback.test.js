'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('debug command has no static-config or workbench fallback that could launch another ELF', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'extension.js'), 'utf8');
    assert.equal(source.includes('workbench.action.debug.start'), false);
    assert.equal(/startDebugging\(folder,\s*config\.debugConfig/.test(source), false);
});
