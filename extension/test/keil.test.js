'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseKeilProject } = require('../lib/keil');

test('parseKeilProject reads the template Keil target and file counts', () => {
    const file = path.join(__dirname, '..', '..', 'templates', 'stm32f103_can', 'Project', 'RVMDK（uv5）', 'BH-STM32.uvprojx');
    const xml = require('fs').readFileSync(file, 'utf8');
    const targets = parseKeilProject(xml);
    assert.ok(targets.length >= 1);
    const target = targets[0];
    assert.equal(target.targetName, 'stm32_can');
    assert.equal(target.device, 'STM32F103VE');
    assert.ok(target.defines.includes('STM32F10X_HD'));
    assert.ok(target.includePaths.some((item) => item.includes('Libraries\\CMSIS')));
    assert.ok(target.counts.c > 0);
    assert.ok(target.counts.header > 0);
});
