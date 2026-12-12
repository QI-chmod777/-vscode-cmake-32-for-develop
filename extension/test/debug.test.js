'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { buildDebugConfiguration } = require('../lib/debug');

const tools = {
    openocd: 'C:\\tools\\openocd\\bin\\openocd.exe',
    armBin: 'C:\\tools\\gcc-arm-none-eabi\\bin',
    openocdScripts: 'C:\\tools\\openocd\\openocd\\scripts'
};

test('debug configuration uses resolved toolchain, ELF, SVD and probe settings', () => {
    const config = {
        name: 'demo',
        bsp: 'STM32F103VE',
        device: 'STM32F103VE',
        buildPreset: 'debug',
        openocdTarget: 'target/stm32f1x.cfg',
        svdFile: 'Doc/STM32F103xx.svd',
        flash: { probe: 'cmsis-dap', interface: 'swd', adapterSpeed: 200, resetConfig: 'srst_only' }
    };
    const debug = buildDebugConfiguration('C:\\project', config, tools);
    assert.equal(debug.name, 'CMSIS-DAP: STM32F103VE');
    assert.equal(debug.serverpath, tools.openocd);
    assert.equal(debug.armToolchainPath, tools.armBin);
    assert.equal(debug.executable, path.join('C:\\project', 'build', 'STM32F103VE', 'debug', 'demo.elf'));
    assert.equal(debug.svdFile, path.join('C:\\project', 'Doc', 'STM32F103xx.svd'));
    assert.deepEqual(debug.configFiles, ['interface/cmsis-dap.cfg', 'target/stm32f1x.cfg']);
    assert.deepEqual(debug.openOCDLaunchCommands, ['transport select swd', 'adapter speed 200', 'reset_config srst_only']);
});

test('debug configuration supports RTT and SWO decoders', () => {
    const config = { name: 'demo', device: 'STM32F103VE', openocdTarget: 'target/stm32f1x.cfg' };
    assert.equal(buildDebugConfiguration('C:\\project', config, tools, 'rtt').rttConfig.enabled, true);
    assert.equal(buildDebugConfiguration('C:\\project', config, tools, 'swo').swoConfig.enabled, true);
});
