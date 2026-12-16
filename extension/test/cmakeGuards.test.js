'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { detectToolsRootFromPath } = require('../lib/toolchain');
const { parseBspDefinitions } = require('../lib/intellisense');

const repo = path.join(__dirname, '..', '..');
const projects = [
    'templates/stm32f103_can',
    'examples/01_F103VE_LED',
    'examples/02_F103C8_LED',
    'examples/03_F103VE_UART',
    'examples/04_F103VE_CAN',
    'examples/MultiBoard/MainController',
    'examples/MultiBoard/SubController'
];

function resolveTools() {
    const root = process.env.STM32_TOOLS_ROOT || detectToolsRootFromPath(process.env.PATH);
    if (!root) {
        return undefined;
    }
    const cmake = path.join(root, 'cmake', 'bin', 'cmake.exe');
    const readelf = path.join(root, 'gcc-arm-none-eabi', 'bin', 'arm-none-eabi-readelf.exe');
    if (!fs.existsSync(cmake) || !fs.existsSync(readelf)) {
        return undefined;
    }
    return { root, cmake, readelf };
}

function copyProject(relative) {
    const source = path.join(repo, relative);
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'stm32-cmake-'));
    fs.cpSync(source, target, {
        recursive: true,
        filter: (entry) => {
            const name = path.basename(entry);
            return name !== '.git' && name !== 'build';
        }
    });
    return target;
}

function run(cmake, args, cwd, toolsRoot) {
    return spawnSync(cmake, args, {
        cwd,
        encoding: 'utf8',
        timeout: 180000,
        env: { ...process.env, STM32_TOOLS_ROOT: toolsRoot }
    });
}

function output(result) {
    return `${result.stdout || ''}${result.stderr || ''}`;
}

test('every project keeps the v0.8.7 CMake guarantees', () => {
    for (const relative of projects) {
        const root = path.join(repo, relative);
        const cmakeLists = fs.readFileSync(path.join(root, 'CMakeLists.txt'), 'utf8');
        const presets = JSON.parse(fs.readFileSync(path.join(root, 'CMakePresets.json'), 'utf8'));
        const toolchain = fs.readFileSync(path.join(root, 'cmake', 'arm-none-eabi.cmake'), 'utf8');
        const label = relative;

        assert.ok(cmakeLists.includes('LINK_DEPENDS "${BSP_LINKER_SCRIPT}"'), `${label}: missing LINK_DEPENDS`);
        assert.ok(cmakeLists.includes('CMAKE_CONFIGURE_DEPENDS "${BSP_JSON}"'), `${label}: missing bsp.json configure dependency`);
        assert.ok(cmakeLists.includes('BSP_REQUIRED_VAR'), `${label}: missing BSP value validation`);
        assert.ok(cmakeLists.includes('option(STM32_PRINTF_FLOAT'), `${label}: missing printf float option`);
        assert.equal(cmakeLists.includes('-u _printf_float\n    --specs'), false, `${label}: printf float must not be unconditional`);
        assert.equal(cmakeLists.includes('--no-warn-rwx-segments'), false, `${label}: RWX warning must not be suppressed`);
        assert.ok(cmakeLists.includes('-Wl,-z,noexecstack'), `${label}: missing noexecstack`);
        assert.ok(cmakeLists.includes('User/Hardware/CAN/can.c'), `${label}: CAN path must match the real directory`);
        assert.equal(cmakeLists.includes('User/Hardware/can/can.c'), false, `${label}: stale lowercase CAN path`);
        assert.ok(cmakeLists.includes('VERBATIM'), `${label}: POST_BUILD needs VERBATIM`);
        assert.ok(cmakeLists.includes('set(USER_SOURCES'), `${label}: missing user source list for warning tiers`);
        assert.ok(cmakeLists.includes('User/syscalls.c'), `${label}: missing newlib syscall hooks`);
        assert.ok(fs.existsSync(path.join(root, 'User', 'syscalls.c')), `${label}: missing User/syscalls.c`);
        assert.ok(
            cmakeLists.includes('COMPILE_OPTIONS "-Wpedantic;-Wshadow;-Wformat=2;-Werror=return-type"'),
            `${label}: missing strict warnings for own code`
        );

        assert.equal(presets.version, 3, `${label}: preset schema must stay 3`);
        const debug = presets.configurePresets.find((preset) => preset.name === 'debug');
        assert.ok(debug.cacheVariables.BSP_ID, `${label}: debug preset needs an explicit BSP_ID`);
        assert.equal(debug.cacheVariables.BSP_ID, cmakeLists.match(/set\(BSP_ID "([^"]+)"/)[1], `${label}: preset BSP_ID must match the CMake default`);

        assert.ok(toolchain.includes('CMAKE_MAKE_PROGRAM'), `${label}: toolchain must resolve Ninja explicitly`);
        assert.ok(toolchain.includes('STM32 toolchain incomplete'), `${label}: toolchain must fail with one consolidated message`);
        assert.ok(toolchain.includes('STM32_DEFAULT_TOOLS_ROOT'), `${label}: toolchain must support the documented default directory`);

        for (const linker of fs.readdirSync(path.join(root, 'ld')).filter((name) => name.endsWith('.ld'))) {
            const text = fs.readFileSync(path.join(root, 'ld', linker), 'utf8');
            for (const section of ['preinit_array', 'init_array', 'fini_array']) {
                assert.ok(text.includes(`.${section} (READONLY) :`), `${label}/${linker}: ${section} must be READONLY`);
            }
        }

        assert.equal(fs.existsSync(path.join(root, '.vscode', 'launch.json')), false, `${label}: static launch.json must not be active`);
        assert.equal(fs.existsSync(path.join(root, '.vscode', 'tasks.json')), false, `${label}: static tasks.json must not be active`);
        assert.equal(fs.existsSync(path.join(root, '.vscode', 'launch.example.json')), true, `${label}: optional example must stay`);

        const settings = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'settings.json'), 'utf8'));
        assert.equal(settings['C_Cpp.default.cStandard'], 'c11', `${label}: C_Cpp.default.cStandard must be c11`);
        assert.equal(settings['files.associations']['*.h'], 'c', `${label}: header files must be associated with C`);
        const projectConfig = JSON.parse(fs.readFileSync(path.join(root, 'stm32.project.json'), 'utf8'));
        const properties = JSON.parse(fs.readFileSync(path.join(root, '.vscode', 'c_cpp_properties.json'), 'utf8'));
        const fallback = properties.configurations.find((item) => String(item.name).startsWith('STM32 Workflow fallback'));
        assert.ok(fallback, `${label}: missing IntelliSense fallback configuration`);
        assert.deepEqual(
            fallback.defines.slice().sort(),
            parseBspDefinitions(fs.readFileSync(path.join(root, 'BSP', projectConfig.bsp, 'bsp.cmake'), 'utf8')).sort(),
            `${label}: fallback defines must match the current BSP, not a hardcoded macro`
        );
        assert.equal(fallback.compilerPath, undefined, `${label}: fallback must not set compilerPath`);
        assert.equal(fallback.configurationProvider, 'ms-vscode.cmake-tools', `${label}: CMake Tools stays the main provider`);
    }
});

test('CMake rejects commented BSP variables, missing files, wrong id and wrong core', (t) => {
    const tools = resolveTools();
    if (!tools) {
        t.skip('toolchain not available');
        return;
    }
    const cases = [
        {
            name: 'commented BSP_MCU_FLAGS',
            mutate(root) {
                const file = path.join(root, 'BSP', 'STM32F103VE', 'bsp.cmake');
                const text = fs.readFileSync(file, 'utf8').replace('set(BSP_MCU_FLAGS', '# set(BSP_MCU_FLAGS');
                fs.writeFileSync(file, text);
            },
            expect: /BSP_MCU_FLAGS must be defined and nonempty/
        },
        {
            name: 'missing linker script',
            mutate(root) {
                fs.rmSync(path.join(root, 'ld', 'STM32F103VE_FLASH.ld'));
            },
            expect: /BSP linker script does not exist/
        },
        {
            name: 'bsp.json id mismatch',
            mutate(root) {
                const file = path.join(root, 'BSP', 'STM32F103VE', 'bsp.json');
                const bsp = JSON.parse(fs.readFileSync(file, 'utf8'));
                bsp.id = 'STM32F103VE_OTHER';
                fs.writeFileSync(file, `${JSON.stringify(bsp, null, 2)}\n`);
            },
            expect: /does not match BSP_ID/
        },
        {
            name: 'missing BSP source',
            mutate(root) {
                fs.rmSync(path.join(root, 'Libraries', 'CMSIS', 'startup', 'startup_stm32f10x_hd_gcc.S'));
            },
            expect: /BSP source does not exist/
        },
        {
            name: 'startup core mismatch',
            mutate(root) {
                const file = path.join(root, 'BSP', 'STM32F103VE', 'bsp.cmake');
                const fake = path.join(root, 'Libraries', 'CMSIS', 'startup', 'startup_fake_gcc.S');
                fs.writeFileSync(fake, '.syntax unified\n.cpu cortex-m4\n.thumb\n');
                const text = fs.readFileSync(file, 'utf8').replace('startup_stm32f10x_hd_gcc.S', 'startup_fake_gcc.S');
                fs.writeFileSync(file, text);
            },
            expect: /BSP startup must contain/
        }
    ];

    for (const item of cases) {
        const root = copyProject('templates/stm32f103_can');
        try {
            item.mutate(root);
            const result = run(tools.cmake, ['--preset', 'debug', '-B', path.join(root, 'build', 'STM32F103VE', 'debug')], root, tools.root);
            assert.notEqual(result.status, 0, `${item.name}: configure must fail`);
            assert.match(output(result), item.expect, `${item.name}: unexpected message`);
        } finally {
            fs.rmSync(root, { recursive: true, force: true });
        }
    }
});

test('reusing a build directory with another preset keeps the explicitly selected BSP', (t) => {
    const tools = resolveTools();
    if (!tools) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    const directory = path.join(root, 'build', 'STM32F103VE', 'debug');
    try {
        const first = run(tools.cmake, ['--preset', 'debug-c8', '-B', directory], root, tools.root);
        assert.equal(first.status, 0, output(first));
        const second = run(tools.cmake, ['--preset', 'debug', '-B', directory], root, tools.root);
        assert.equal(second.status, 0, output(second));
        const cache = fs.readFileSync(path.join(directory, 'CMakeCache.txt'), 'utf8');
        assert.match(cache, /^BSP_ID:STRING=STM32F103VE$/m);
        assert.match(output(second), /-- BSP ID: STM32F103VE/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('editing only the linker script relinks and moves the ELF to the new origin', (t) => {
    const tools = resolveTools();
    if (!tools) {
        t.skip('toolchain not available');
        return;
    }
    const root = copyProject('templates/stm32f103_can');
    const directory = path.join(root, 'build', 'STM32F103VE', 'debug');
    const elf = path.join(directory, 'stm32f103_can.elf');
    const linker = path.join(root, 'ld', 'STM32F103VE_FLASH.ld');
    try {
        const configured = run(tools.cmake, ['--preset', 'debug', '-B', directory], root, tools.root);
        assert.equal(configured.status, 0, output(configured));
        const built = run(tools.cmake, ['--build', directory], root, tools.root);
        assert.equal(built.status, 0, output(built));

        const before = spawnSync(tools.readelf, ['-lW', elf], { encoding: 'utf8' });
        assert.match(output(before), /LOAD\s+0x[0-9a-f]+\s+0x08000000/);

        const text = fs.readFileSync(linker, 'utf8').replace('ORIGIN = 0x08000000', 'ORIGIN = 0x08004000');
        fs.writeFileSync(linker, text);

        const relinked = run(tools.cmake, ['--build', directory], root, tools.root);
        assert.equal(relinked.status, 0, output(relinked));
        assert.match(output(relinked), /Linking C executable/);

        const after = spawnSync(tools.readelf, ['-lW', elf], { encoding: 'utf8' });
        assert.match(output(after), /LOAD\s+0x[0-9a-f]+\s+0x08004000/);
        assert.equal(/LOAD\s+0x[0-9a-f]+\s+0x08000000/.test(output(after)), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
