'use strict';

const fs = require('fs');
const path = require('path');

function loadBspTargets(root) {
    const bspRoot = path.join(root, 'BSP');
    let entries;
    try {
        entries = fs.readdirSync(bspRoot, { withFileTypes: true });
    } catch {
        return [];
    }
    const targets = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) {
            continue;
        }
        const descriptor = path.join(bspRoot, entry.name, 'bsp.json');
        try {
            const bsp = JSON.parse(fs.readFileSync(descriptor, 'utf8'));
            if (!bsp || !bsp.id) {
                continue;
            }
            targets.push({
                device: String(bsp.id),
                bspId: String(bsp.id),
                openocdTarget: bsp.openocd?.target,
                flash: Number(bsp.memory?.flash || 0) || undefined,
                ram: Number(bsp.memory?.ram || 0) || undefined,
                svdFile: bsp.svd,
                core: bsp.core,
                library: bsp.library
            });
        } catch {
        }
    }
    return targets;
}

function mergeTargets(builtIn, projectTargets) {
    const seen = new Set();
    const merged = [];
    for (const target of [...projectTargets, ...builtIn]) {
        const key = String(target.device || '').toUpperCase();
        if (key && !seen.has(key)) {
            seen.add(key);
            merged.push(target);
        }
    }
    return merged;
}

module.exports = { loadBspTargets, mergeTargets };
