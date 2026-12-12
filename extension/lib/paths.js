'use strict';

const fs = require('fs');
const path = require('path');

function resolveWorkflowScript(options) {
    const exists = options.exists || fs.existsSync;
    const candidates = [
        options.envScript,
        path.join(options.extensionDir || '', 'scripts', 'stm32-workflow.ps1'),
        path.join(options.extensionDir || '', '..', 'scripts', 'stm32-workflow.ps1'),
        options.toolsRoot ? path.join(options.toolsRoot, 'stm32-workflow', 'stm32-workflow.ps1') : undefined
    ].filter(Boolean);
    return candidates.find((candidate) => exists(candidate)) || candidates[0] || '';
}

module.exports = { resolveWorkflowScript };
