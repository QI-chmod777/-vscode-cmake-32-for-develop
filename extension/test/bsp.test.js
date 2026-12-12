'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadBspTargets, mergeTargets } = require('../lib/bsp');

test('loadBspTargets reads BSP descriptors and merges over built-ins', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-bsp-'));
    try {
        const dir = path.join(root, 'BSP', 'STM32F103VE');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'bsp.json'), JSON.stringify({
            id: 'STM32F103VE',
            memory: { flash: 524288, ram: 65536 },
            openocd: { target: 'target/stm32f1x.cfg' },
            svd: 'Doc/STM32F103xx.svd'
        }));
        const targets = loadBspTargets(root);
        assert.equal(targets.length, 1);
        assert.equal(targets[0].device, 'STM32F103VE');
        assert.equal(targets[0].flash, 524288);
        assert.equal(mergeTargets([{ device: 'STM32F103VE', flash: 1 }, { device: 'STM32F407VE' }], targets)[0].flash, 524288);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
