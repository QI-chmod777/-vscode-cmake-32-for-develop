'use strict';

const fs = require('fs');
const path = require('path');
const { resolveBuildContext } = require('./buildContext');

const FALLBACK_NAME_PREFIX = 'STM32 Workflow fallback';

function splitCommand(command) {
    const tokens = [];
    let current = '';
    let quoted = false;
    const text = String(command || '');
    for (const character of text) {
        if (character === '"') {
            quoted = !quoted;
        } else if (/\s/.test(character) && !quoted) {
            if (current) {
                tokens.push(current);
                current = '';
            }
        } else {
            current += character;
        }
    }
    if (current) {
        tokens.push(current);
    }
    return tokens;
}

function parseCmakeSetList(text, variable) {
    const match = String(text || '').match(new RegExp(`set\\s*\\(\\s*${variable}\\s+([\\s\\S]*?)\\)`, 'i'));
    if (!match) {
        return [];
    }
    return match[1]
        .split(/\s+/)
        .map((token) => token.replace(/^"|"$/g, '').trim())
        .filter((token) => token && !token.startsWith('#'));
}

function parseBspDefinitions(cmakeText) {
    return parseCmakeSetList(cmakeText, 'BSP_DEFINITIONS');
}

function parseBspIncludeDirs(cmakeText, root) {
    return parseCmakeSetList(cmakeText, 'BSP_INCLUDE_DIRS')
        .map((value) => path.resolve(root, value.replace(/\$\{PROJECT_SOURCE_DIR\}/g, root).replace(/\$\{CMAKE_CURRENT_SOURCE_DIR\}/g, root)));
}

function parseProjectIncludeDirs(cmakeText, root) {
    const block = String(cmakeText || '').match(/target_include_directories\s*\([\s\S]*?\)/i);
    if (!block) {
        return [];
    }
    return block[0]
        .replace(/target_include_directories\s*\(/i, '')
        .split(/\s+/)
        .slice(1)
        .filter((token) => token && !token.includes('$') && token !== ')' && token !== 'PRIVATE' && token !== 'PUBLIC' && token !== 'INTERFACE')
        .map((token) => path.resolve(root, token.replace(/^"|"$/g, '')));
}

function parseCompileCommandDefines(command) {
    const tokens = Array.isArray(command) ? command : splitCommand(command);
    const defines = new Set();
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        if (token === '-D' && tokens[index + 1]) {
            defines.add(tokens[index + 1]);
            index++;
        } else if (typeof token === 'string' && token.startsWith('-D') && token.length > 2) {
            defines.add(token.slice(2));
        }
    }
    return [...defines].sort();
}

function parseCompileCommandIncludes(command) {
    const tokens = Array.isArray(command) ? command : splitCommand(command);
    const includes = [];
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index];
        if (token === '-I' || token === '-isystem') {
            if (tokens[index + 1]) includes.push(tokens[index + 1]);
            index++;
        } else if (typeof token === 'string' && (token.startsWith('-I') || token.startsWith('-isystem'))) {
            includes.push(token.replace(/^-(?:I|isystem)\s*/, '').replace(/^"|"$/g, ''));
        }
    }
    return includes.map((value) => path.resolve(value));
}

function readCompileCommands(compileCommandsPath) {
    try {
        const entries = JSON.parse(fs.readFileSync(compileCommandsPath, 'utf8'));
        if (!Array.isArray(entries) || entries.length === 0) {
            return undefined;
        }
        const defines = new Set();
        const includes = new Set();
        for (const entry of entries) {
            const command = entry.arguments || entry.command || '';
            for (const item of parseCompileCommandDefines(command)) defines.add(item);
            for (const item of parseCompileCommandIncludes(command)) includes.add(item);
        }
        return { defines: [...defines].sort(), includes: [...includes] };
    } catch {
        return undefined;
    }
}

function readBspDefinitionInfo(root, bspId) {
    const file = path.join(root, 'BSP', bspId, 'bsp.cmake');
    try {
        const text = fs.readFileSync(file, 'utf8');
        return { defines: parseBspDefinitions(text), includes: parseBspIncludeDirs(text, root) };
    } catch {
        return { defines: [], includes: [] };
    }
}

function toWorkspacePath(root, filePath) {
    const resolved = path.resolve(filePath);
    const rootPath = path.resolve(root);
    if (resolved.toLowerCase().startsWith(`${rootPath.toLowerCase()}${path.sep}`)) {
        return '${workspaceFolder}/' + path.relative(rootPath, resolved).split(path.sep).join('/');
    }
    return resolved.replace(/\\/g, '/');
}

function buildIntellisenseFallback(root, config) {
    const context = resolveBuildContext(root, config);
    const compileCommands = path.join(context.directory, 'compile_commands.json');
    const compile = readCompileCommands(compileCommands);
    const bsp = config.bsp ? readBspDefinitionInfo(root, config.bsp) : { defines: [], includes: [] };
    const defines = compile && compile.defines.length > 0 ? compile.defines : bsp.defines;
    let includePath;
    if (compile && compile.includes.length > 0) {
        includePath = compile.includes;
    } else {
        let projectIncludes = [];
        try {
            projectIncludes = parseProjectIncludeDirs(fs.readFileSync(path.join(root, 'CMakeLists.txt'), 'utf8'), root);
        } catch {
        }
        includePath = [...new Set([...projectIncludes, ...bsp.includes])];
    }
    const label = config.bsp || config.device || 'target';
    return {
        version: 4,
        configurations: [{
            name: `${FALLBACK_NAME_PREFIX} (${label})`,
            includePath: includePath.map((item) => toWorkspacePath(root, item)),
            defines,
            cStandard: 'c11',
            intelliSenseMode: 'windows-gcc-arm',
            compileCommands: toWorkspacePath(root, compileCommands),
            configurationProvider: 'ms-vscode.cmake-tools'
        }]
    };
}

function writeIntellisenseFallback(root, config) {
    const file = path.join(root, '.vscode', 'c_cpp_properties.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const document = buildIntellisenseFallback(root, config);
    const fallback = document.configurations[0];
    let existing = null;
    try {
        existing = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
    }
    if (existing && Array.isArray(existing.configurations)) {
        existing.configurations = existing.configurations.filter((item) => !String(item.name || '').startsWith(FALLBACK_NAME_PREFIX));
        existing.configurations.push(fallback);
        existing.version = existing.version || 4;
        document.configurations = existing.configurations;
        document.version = existing.version;
    }
    fs.writeFileSync(file, `${JSON.stringify(document, null, 4)}\n`, 'utf8');
    return document;
}

function verifyIntellisenseFallback(root, config) {
    const file = path.join(root, '.vscode', 'c_cpp_properties.json');
    let document;
    try {
        document = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return { ok: false, reason: 'c_cpp_properties.json not readable' };
    }
    const fallback = (document.configurations || []).find((item) => String(item.name || '').startsWith(FALLBACK_NAME_PREFIX));
    if (!fallback) {
        return { ok: false, reason: 'STM32 Workflow fallback configuration not found' };
    }
    const context = resolveBuildContext(root, config);
    const compile = readCompileCommands(path.join(context.directory, 'compile_commands.json'));
    if (!compile) {
        return { ok: false, reason: 'compile_commands.json not found' };
    }
    const actual = new Set(compile.defines);
    const expected = new Set(fallback.defines || []);
    const missing = [...actual].filter((item) => !expected.has(item));
    const extra = [...expected].filter((item) => !actual.has(item));
    return { ok: missing.length === 0 && extra.length === 0, missing, extra, actual: [...actual].sort() };
}

module.exports = {
    FALLBACK_NAME_PREFIX,
    parseCmakeSetList,
    parseBspDefinitions,
    parseBspIncludeDirs,
    parseProjectIncludeDirs,
    parseCompileCommandDefines,
    parseCompileCommandIncludes,
    readCompileCommands,
    buildIntellisenseFallback,
    writeIntellisenseFallback,
    verifyIntellisenseFallback
};
