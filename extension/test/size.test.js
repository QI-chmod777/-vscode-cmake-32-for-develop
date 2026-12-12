'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSizeSections, computeSize } = require('../lib/size');

const sample = `section               size        addr
.isr_vector            304   134217728
.text                15824   134218032
.rodata               1092   134233856
.ARM                     8   134234948
.init_array              4   134234956
.fini_array              4   134234960
.data                  460   536870912
.bss                   400   536871372
._user_heap_stack     1540   536871772
.ARM.attributes         41           0
.comment                57           0
`;

test('size uses allocated sections, not the ambiguous size -B data field', () => {
    const sections = parseSizeSections(sample);
    const size = computeSize(sections, { flash: 524288, ram: 65536 });
    assert.equal(size.text, 17236);
    assert.equal(size.data, 460);
    assert.equal(size.bss, 1940);
    assert.equal(size.flash, 17696);
    assert.equal(size.ram, 2400);
    assert.equal(size.flashPct.toFixed(2), '3.38');
    assert.equal(size.ramPct.toFixed(2), '3.66');
});

test('size rejects invalid sections', () => {
    assert.throws(() => computeSize([], { flash: 1, ram: 1 }));
    assert.throws(() => computeSize([{ name: '.text', size: 10, address: 0x08000000 }], { flash: 1, ram: 1 }));
});
