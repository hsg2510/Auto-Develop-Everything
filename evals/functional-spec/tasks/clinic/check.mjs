// 정답표가 앱과 맞는지 확인한다. node check.mjs
// 만든 앱은 CHECK_DIR(없으면 임시 폴더)에 둔다. 포트는 4440–4459만 쓴다.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { materialize, withApp } from './check-app.mjs';
import { conflicts, facts } from './check-facts.mjs';
import { mutants } from './check-mutants.mjs';
import oracle from './oracle.mjs';

const root = process.env.CHECK_DIR ?? (await mkdtemp(path.join(tmpdir(), 'clinic-')));
const original = path.join(root, 'original');
let failed = 0;
async function check(name, run) {
    try {
        await run();
    } catch (error) {
        failed += 1;
        console.error(`어긋남: ${name}\n${error.message}\n`);
    }
}
assert.deepEqual(
    [facts, conflicts, mutants].map(({ length }) => length),
    [oracle.facts, oracle.conflicts, oracle.mutants].map(({ length }) => length)
);
materialize(original);
execFileSync('node', ['--test'], { cwd: original, stdio: 'pipe' });
const browser = await chromium.launch();
for (const [kind, list] of Object.entries({ facts, conflicts }))
    for (const [index, use] of list.entries())
        await check(`${kind} ${index + 1} ${oracle[kind][index]}`, async () => {
            const page = await browser.newPage();
            try {
                await withApp(original, (app) => use({ ...app, page }));
            } finally {
                await page.close();
            }
        });
await browser.close();
for (const [index, [use, right, wrong]] of mutants.entries())
    await check(`mutants ${index + 1} ${oracle.mutants[index].what}`, async () => {
        const folder = path.join(root, `mutant-${index + 1}`);
        materialize(folder, index + 1);
        assert.deepEqual(await withApp(original, use), right, '원래 앱');
        assert.deepEqual(await withApp(folder, use), wrong, '버그가 있는 앱');
    });
if (!process.env.CHECK_DIR) await rm(root, { recursive: true });
console.log(
    failed === 0
        ? `모두 맞음: facts ${facts.length}, conflicts ${conflicts.length}, mutants ${mutants.length}`
        : `${failed}개가 어긋남`
);
process.exitCode = failed === 0 ? 0 : 1;
