'use strict';

// Legacy metadata for projects that predate a project BSP directory. This is
// not a list of buildable targets; only BSP/<id>/bsp.json is buildable.
const LEGACY_TARGETS = [
    { device: 'STM32F103VE', openocdTarget: 'target/stm32f1x.cfg', flash: 524288, ram: 65536, svdFile: 'Doc/STM32F103xx.svd' },
    { device: 'STM32F103C8', openocdTarget: 'target/stm32f1x.cfg', flash: 65536, ram: 20480, svdFile: 'Doc/STM32F103xx.svd' },
    { device: 'STM32F407VE', openocdTarget: 'target/stm32f4x.cfg', flash: 524288, ram: 131072, svdFile: 'Doc/STM32F407xx.svd' },
    { device: 'STM32F407VG', openocdTarget: 'target/stm32f4x.cfg', flash: 1048576, ram: 196608, svdFile: 'Doc/STM32F407xx.svd' }
];

function normalizeDevice(device) {
    return String(device || '').trim().toUpperCase();
}

function findTarget(device, targets = LEGACY_TARGETS) {
    const value = normalizeDevice(device);
    if (!value) {
        return undefined;
    }
    return targets
        .slice()
        .sort((left, right) => right.device.length - left.device.length)
        .find((target) => value === String(target.device).toUpperCase() || value.startsWith(String(target.device).toUpperCase()));
}

function getMemory(config, targets = LEGACY_TARGETS) {
    const targetKey = config.bsp || config.device;
    const preset = findTarget(targetKey, targets);
    const configuredMemory = !config.bsp ? config.memory : undefined;
    const flash = Number(configuredMemory?.flash || preset?.flash || config.memory?.flash);
    const ram = Number(configuredMemory?.ram || preset?.ram || config.memory?.ram);
    if (!Number.isFinite(flash) || flash <= 0 || !Number.isFinite(ram) || ram <= 0) {
        throw new Error(`No memory data for target "${config.device || 'unknown'}"; add a BSP or set memory.flash/memory.ram`);
    }
    return { flash, ram };
}

module.exports = { LEGACY_TARGETS, normalizeDevice, findTarget, getMemory };