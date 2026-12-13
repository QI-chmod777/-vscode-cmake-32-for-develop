'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { findTarget, findBspTarget, getMemory } = require('../lib/targets');

test('findTarget accepts known STM32 parts and package suffixes', () => {
    assert.equal(findTarget('STM32F103VE').device, 'STM32F103VE');
    assert.equal(findTarget('stm32f103vet6').device, 'STM32F103VE');
    assert.equal(findTarget('STM32F407VET6').device, 'STM32F407VE');
    assert.equal(findTarget('STM32F103VET6TR').device, 'STM32F103VE');
});

test('findTarget rejects arbitrary prefixes and unknown MCU families', () => {
    assert.equal(findTarget('STM32F103VE_BAD'), undefined);
    assert.equal(findTarget('STM32F103VE_B'), undefined);
    assert.equal(findTarget('GD32F303'), undefined);
    assert.equal(findTarget('CW32F030'), undefined);
    assert.equal(findTarget(''), undefined);
});

test('findBspTarget matches only the real BSP id', () => {
    const targets = [{ bspId: 'STM32F103VE', device: 'STM32F103VE' }];
    assert.equal(findBspTarget('stm32f103ve', targets).bspId, 'STM32F103VE');
    assert.equal(findBspTarget('STM32F103VET6', targets), undefined);
    assert.equal(findBspTarget('STM32F103VE_BAD', targets), undefined);
});

test('getMemory uses preset memory and rejects unknown targets without explicit memory', () => {
    assert.deepEqual(getMemory({ device: 'STM32F103VE' }), { flash: 524288, ram: 65536 });
    assert.deepEqual(getMemory({ bsp: 'STM32F103C8', device: 'STM32F103C8', memory: { flash: 1, ram: 1 } }), { flash: 65536, ram: 20480 });
    assert.deepEqual(getMemory({ device: 'STM32F103C8', memory: { flash: 1, ram: 1 } }), { flash: 1, ram: 1 });
    assert.deepEqual(getMemory({ device: 'GD32F303', memory: { flash: 65536, ram: 8192 } }), { flash: 65536, ram: 8192 });
    assert.throws(() => getMemory({ device: 'GD32F303' }), /No memory data/);
});
