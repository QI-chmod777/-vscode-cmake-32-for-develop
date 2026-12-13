'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { parseKeilProject, mergeKeilConfig } = require('../lib/keil');

test('parseKeilProject reads the template Keil target and file counts', () => {
    const file = path.join(__dirname, '..', '..', 'templates', 'stm32f103_can', 'Project', 'RVMDK（uv5）', 'BH-STM32.uvprojx');
    const xml = require('fs').readFileSync(file, 'utf8');
    const targets = parseKeilProject(xml);
    assert.ok(targets.length >= 1);
    const target = targets[0];
    assert.equal(target.targetName, 'stm32_can');
    assert.equal(target.device, 'STM32F103VE');
    assert.ok(target.defines.includes('STM32F10X_HD'));
    assert.ok(target.includePaths.some((item) => item.includes('Libraries\\CMSIS')));
    assert.ok(target.counts.c > 0);
    assert.ok(target.counts.header > 0);
});

test('parseKeilProject separates target-level and file-level options', () => {
    const xml = `<Project><Targets><Target>
        <TargetName>demo</TargetName>
        <TargetOption><TargetArmAds><Cads><VariousControls>
            <Define>TARGET_DEF</Define><IncludePath>target\\inc</IncludePath>
        </VariousControls></Cads></TargetArmAds></TargetOption>
        <Groups><Group><GroupName>APP</GroupName><Files><File>
            <FileName>main.c</FileName><FilePath>main.c</FilePath>
            <FileOption><FileArmAds><Cads><VariousControls>
                <Define>FILE_DEF</Define><IncludePath>file\\inc</IncludePath>
            </VariousControls></Cads></FileArmAds></FileOption>
        </File></Files></Group></Groups>
    </Target></Targets></Project>`;
    const target = parseKeilProject(xml)[0];
    assert.deepEqual(target.defines, ['TARGET_DEF']);
    assert.deepEqual(target.includePaths, ['target\\inc']);
    assert.deepEqual(target.fileOptions, [{ path: 'main.c', defines: ['FILE_DEF'], includePaths: ['file\\inc'] }]);
});

test('mergeKeilConfig keeps an existing project name', () => {
    const preset = {
        device: 'STM32F103VE',
        bspId: 'STM32F103VE',
        openocdTarget: 'target/stm32f1x.cfg',
        flash: 524288,
        ram: 65536,
        svdFile: 'Doc/STM32F103xx.svd'
    };
    const result = mergeKeilConfig({ name: 'existing_project' }, { targetName: 'keil_target' }, preset);
    assert.equal(result.config.name, 'existing_project');
    assert.equal(result.namePreserved, true);
    assert.equal(result.config.device, 'STM32F103VE');
    assert.equal(result.config.bsp, 'STM32F103VE');
});

test('mergeKeilConfig never invents bsp for a legacy preset', () => {
    const preset = {
        device: 'STM32F103VE',
        openocdTarget: 'target/stm32f1x.cfg',
        flash: 524288,
        ram: 65536,
        svdFile: 'Doc/STM32F103xx.svd'
    };
    const result = mergeKeilConfig({
        name: 'legacy',
        device: 'STM32F103VET6',
        buildPreset: 'debug',
        custom: { keep: true }
    }, { targetName: 'keil_target' }, preset);
    assert.equal(result.config.bsp, undefined);
    assert.equal(result.config.device, 'STM32F103VET6');
    assert.equal(result.config.buildPreset, 'debug');
    assert.deepEqual(result.config.custom, { keep: true });
});
