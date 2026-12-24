// 정답표가 앱과 맞는지 확인한다. 명세를 쓰는 agent에게 보여 주지 않는다.
// node check.mjs [F3 C1 M7 …]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { withApp } from './check-driver.mjs';
import { conflicts, facts } from './check-facts.mjs';
import { mutants } from './check-mutants.mjs';
import oracle from './oracle.mjs';

const materializer = path.join(import.meta.dirname, '../../tools/materialize.mjs');
const wanted = new Set(process.argv.slice(2));
const folder = await mkdtemp(path.join(process.env.CHECK_FOLDER ?? tmpdir(), 'bookstore-'));
const browser = await chromium.launch();
let passed = 0;
let failed = 0;

function materialize(name, bug = '') {
    const target = path.join(folder, name);
    execFileSync(process.execPath, [materializer, 'bookstore', target, bug]);
    return target;
}
async function step(id, text, work) {
    if (wanted.size > 0 && !wanted.has(id)) return;
    try {
        await work();
        passed += 1;
        console.log(`통과 ${id}`);
    } catch (error) {
        failed += 1;
        console.log(`실패 ${id} ${text}\n${error.stack}`);
    }
}

try {
    for (const [name, checks] of Object.entries({ facts, conflicts, mutants }))
        assert.equal(checks.length, oracle[name].length, `${name}의 수가 정답표와 다르다`);
    const original = materialize('original');
    for (const [letter, checks, texts] of [
        ['F', facts, oracle.facts],
        ['C', conflicts, oracle.conflicts],
    ])
        for (const [at, check] of checks.entries())
            await step(`${letter}${at + 1}`, texts[at], async () => {
                for (const part of [check].flat()) await withApp(original, browser, part);
            });
    for (const [at, [work, before, after]] of mutants.entries())
        await step(`M${at + 1}`, oracle.mutants[at].what, async () => {
            assert.deepEqual(await withApp(original, browser, work), before, '원래 앱');
            const broken = materialize(`bug-${at + 1}`, String(at + 1));
            assert.deepEqual(await withApp(broken, browser, work), after, '버그를 심은 앱');
        });
} finally {
    await browser.close();
    await rm(folder, { recursive: true, force: true });
}
console.log(`통과 ${passed}개, 실패 ${failed}개`);
if (failed > 0) process.exitCode = 1;
