'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('keybindings reference registered commands and use unique keys', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const commands = new Set(pkg.contributes.commands.map((command) => command.command));
    const keybindings = pkg.contributes.keybindings || [];
    const keys = new Set();
    for (const binding of keybindings) {
        assert.ok(commands.has(binding.command), `unregistered command: ${binding.command}`);
        assert.equal(keys.has(binding.key), false, `duplicate key: ${binding.key}`);
        keys.add(binding.key);
    }
    assert.ok(keybindings.some((binding) => binding.command === 'stm32Workflow.build'));
});

test('extension sets the project context used by keybindings', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'extension.js'), 'utf8');
    assert.ok(source.includes("setContext', 'stm32Workflow.hasProject'"));
});
