'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_SKIP = new Set(['build', '.git', 'node_modules', 'Output', 'Listing', '.vscode']);

function discoverProjectRoots(root, options = {}) {
    const maxDepth = Number.isInteger(options.maxDepth) ? options.maxDepth : 4;
    const skip = options.skip || DEFAULT_SKIP;
    const readdir = options.readdir || fs.readdirSync;
    const roots = [];

    function walk(directory, depth) {
        if (depth > maxDepth) {
            return;
        }
        let entries;
        try {
            entries = readdir(directory, { withFileTypes: true });
        } catch {
            return;
        }
        if (entries.some((entry) => entry.isFile() && entry.name === 'stm32.project.json')) {
            roots.push(directory);
            return;
        }
        for (const entry of entries) {
            if (entry.isDirectory() && !skip.has(entry.name)) {
                walk(path.join(directory, entry.name), depth + 1);
            }
        }
    }

    walk(root, 0);
    return roots.sort((left, right) => left.length - right.length || left.localeCompare(right));
}

module.exports = { discoverProjectRoots };
