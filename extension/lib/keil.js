'use strict';

function decodeXml(value) {
    return String(value || '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");
}

function readFirst(block, tag) {
    const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
    return match ? decodeXml(match[1].trim()) : '';
}

function readLastNonEmpty(block, tag) {
    const matches = [...block.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'gi'))];
    return matches.map((match) => decodeXml(match[1].trim())).filter(Boolean).pop() || '';
}

function splitList(value, separator) {
    return String(value || '').split(separator).map((item) => item.trim()).filter(Boolean);
}

function countFiles(files) {
    const counts = { c: 0, cpp: 0, asm: 0, header: 0, other: 0 };
    for (const file of files) {
        const lower = file.toLowerCase();
        if (lower.endsWith('.c')) counts.c++;
        else if (lower.endsWith('.cpp') || lower.endsWith('.cxx')) counts.cpp++;
        else if (lower.endsWith('.s')) counts.asm++;
        else if (lower.endsWith('.h') || lower.endsWith('.hpp')) counts.header++;
        else counts.other++;
    }
    return counts;
}

function parseTarget(block) {
    const targetOption = readFirst(block, 'TargetOption') || block;
    const cads = readFirst(targetOption, 'Cads') || targetOption;
    const groups = [];
    for (const groupMatch of block.matchAll(/<Group(?:\s[^>]*)?>([\s\S]*?)<\/Group>/gi)) {
        const group = groupMatch[1];
        const name = readFirst(group, 'GroupName');
        const files = [...group.matchAll(/<FilePath[^>]*>([\s\S]*?)<\/FilePath>/gi)]
            .map((match) => decodeXml(match[1].trim()))
            .filter(Boolean);
        groups.push({ name, files });
    }
    const files = [...block.matchAll(/<FilePath[^>]*>([\s\S]*?)<\/FilePath>/gi)]
        .map((match) => decodeXml(match[1].trim()))
        .filter(Boolean);
    const fileOptions = [];
    for (const fileMatch of block.matchAll(/<File(?:\s[^>]*)?>([\s\S]*?)<\/File>/gi)) {
        const file = fileMatch[1];
        const filePath = readFirst(file, 'FilePath');
        const fileOption = readFirst(file, 'FileOption') || file;
        const fileCads = readFirst(fileOption, 'Cads') || fileOption;
        const defines = splitList(readLastNonEmpty(fileCads, 'Define'), /[,;]/);
        const includePaths = splitList(readLastNonEmpty(fileCads, 'IncludePath'), ';');
        if (filePath && (defines.length > 0 || includePaths.length > 0)) {
            fileOptions.push({ path: filePath, defines, includePaths });
        }
    }
    return {
        targetName: readFirst(block, 'TargetName'),
        device: readFirst(block, 'Device'),
        defines: splitList(readLastNonEmpty(cads, 'Define'), /[,;]/),
        includePaths: splitList(readLastNonEmpty(cads, 'IncludePath'), ';'),
        fileOptions,
        groups,
        files,
        counts: countFiles(files)
    };
}

function parseKeilProject(xml) {
    const blocks = [...String(xml || '').matchAll(/<Target(?:\s[^>]*)?>([\s\S]*?)<\/Target>/gi)];
    return blocks.map((match) => parseTarget(match[1])).filter((target) => target.targetName || target.device);
}

function mergeKeilConfig(existing, target, preset) {
    const config = { ...(existing || {}) };
    const existingName = typeof config.name === 'string' ? config.name.trim() : '';
    if (!existingName) {
        config.name = target.targetName;
    }
    if (preset.bspId) {
        config.device = preset.device;
        config.bsp = preset.bspId;
    } else {
        // Legacy projects have no BSP directory: never invent a bsp field from device metadata.
        if (!config.device) {
            config.device = preset.device;
        }
    }
    config.buildPreset = config.buildPreset || 'debug';
    config.openocdTarget = preset.openocdTarget;
    config.debugConfig = `DAPLink: ${config.device || preset.device}`;
    config.memory = { flash: preset.flash, ram: preset.ram };
    if (preset.svdFile) {
        config.svdFile = preset.svdFile;
    }
    return { config, namePreserved: Boolean(existingName), previousName: existingName || undefined };
}

module.exports = { parseKeilProject, countFiles, mergeKeilConfig };
