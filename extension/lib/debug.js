'use strict';

const path = require('path');
const { resolveBuildContext } = require('./buildContext');

const PROBE_LABELS = {
    'cmsis-dap': 'CMSIS-DAP',
    stlink: 'ST-Link',
    jlink: 'J-Link'
};

function resolveSvd(root, config) {
    if (!config.svdFile) {
        return undefined;
    }
    return path.isAbsolute(config.svdFile) ? config.svdFile : path.join(root, config.svdFile);
}

function buildDebugConfiguration(root, config, tools, mode = 'plain') {
    const probe = config.flash?.probe || 'cmsis-dap';
    const interfaceConfig = config.flash?.interfaceConfig || {
        'cmsis-dap': 'interface/cmsis-dap.cfg',
        stlink: 'interface/stlink.cfg',
        jlink: 'interface/jlink.cfg'
    }[probe] || 'interface/cmsis-dap.cfg';
    const transport = config.flash?.interface || 'swd';
    const speed = Number(config.flash?.adapterSpeed || 100);
    const resetConfig = config.flash?.resetConfig || 'srst_only srst_nogate connect_assert_srst';
    const build = resolveBuildContext(root, config);
    const configuration = {
        name: `${PROBE_LABELS[probe] || probe}: ${config.device}`,
        type: 'cortex-debug',
        request: 'launch',
        servertype: 'openocd',
        serverpath: tools.openocd,
        armToolchainPath: tools.armBin,
        searchDir: [tools.openocdScripts],
        cwd: root,
        executable: build.elf,
        configFiles: [interfaceConfig, config.openocdTarget],
        device: config.device,
        openOCDLaunchCommands: [
            `transport select ${transport}`,
            `adapter speed ${speed}`,
            `reset_config ${resetConfig}`
        ],
        runToEntryPoint: 'main',
        showDevDebugOutput: 'raw'
    };
    const svd = resolveSvd(root, config);
    if (svd) {
        configuration.svdFile = svd;
    }
    if (mode === 'rtt') {
        configuration.rttConfig = {
            enabled: true,
            decoders: [{ label: 'RTT Console', type: 'console', port: 0 }]
        };
    }
    if (mode === 'swo') {
        configuration.swoConfig = {
            enabled: true,
            cpuFrequency: 72000000,
            swoFrequency: 2000000,
            source: 'probe',
            decoders: [{ label: 'SWO Console', type: 'console', port: 0 }]
        };
    }
    return configuration;
}

module.exports = { buildDebugConfiguration };
