'use strict';

function parseSizeSections(output) {
    const sections = [];
    for (const line of String(output || '').split(/\r?\n/)) {
        const match = line.match(/^\s*(\S+)\s+(\d+)\s+(\d+)\s*$/);
        if (!match || match[1] === 'section') {
            continue;
        }
        sections.push({ name: match[1], size: Number(match[2]), address: Number(match[3]) });
    }
    return sections;
}

function computeSize(sections, memory) {
    const allocated = sections.filter((section) => section.address > 0);
    const flashSections = allocated.filter((section) => section.address >= 0x08000000 && section.address < 0x20000000);
    const ramSections = allocated.filter((section) => section.address >= 0x20000000);
    const dataSections = ramSections.filter((section) => section.name === '.data');
    const data = dataSections.reduce((total, section) => total + section.size, 0);
    const bss = ramSections
        .filter((section) => section.name !== '.data')
        .reduce((total, section) => total + section.size, 0);
    const text = flashSections.reduce((total, section) => total + section.size, 0);
    const flash = text + data;
    const ram = data + bss;
    if (flash <= 0 || ram <= 0 || !memory?.flash || !memory?.ram) {
        throw new Error('Invalid ELF sections or memory configuration');
    }
    return {
        text,
        data,
        bss,
        flash,
        ram,
        memory,
        flashPct: (flash / memory.flash) * 100,
        ramPct: (ram / memory.ram) * 100
    };
}

module.exports = { parseSizeSections, computeSize };
