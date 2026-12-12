'use strict';

const TARGETS = [
    { device: 'STM32F103VE', openocdTarget: 'target/stm32f1x.cfg', flash: 524288, ram: 65536, svdFile: 'Doc/STM32F103xx.svd' },
    { device: 'STM32F103C8', openocdTarget: 'target/stm32f1x.cfg', flash: 65536, ram: 20480, svdFile: 'Doc/STM32F103xx.svd' },
    { device: 'STM32F407VE', openocdTarget: 'target/stm32f4x.cfg', flash: 524288, ram: 131072, svdFile: 'Doc/STM32F407xx.svd' },
    { device: 'STM32F407VG', openocdTarget: 'target/stm32f4x.cfg', flash: 1048576, ram: 196608, svdFile: 'Doc/STM32F407xx.svd' }
];

function normalizeDevice(device) {
    return String(device || '').trim().toUpperCase();
}

function findTarget(device, targets = TARGETS) {
    const value = normalizeDevice(device);
    if (!value) {
        return undefined;
    }
    return targets
        .slice()
        .sort((left, right) => right.device.length - left.device.length)
        .find((target) => value === String(target.device).toUpperCase() || value.startsWith(String(target.device).toUpperCase()));
}

function getMemory(config, targets = TARGETS) {
    const preset = findTarget(config.device, targets);
    const flash = Number(config.memory?.flash || preset?.flash);
    const ram = Number(config.memory?.ram || preset?.ram);
    if (!Number.isFinite(flash) || flash <= 0 || !Number.isFinite(ram) || ram <= 0) {
        throw new Error(`No memory data for target "${config.device || 'unknown'}"; add a BSP or set memory.flash/memory.ram`);
    }
    return { flash, ram };
}

module.exports = { TARGETS, normalizeDevice, findTarget, getMemory };
