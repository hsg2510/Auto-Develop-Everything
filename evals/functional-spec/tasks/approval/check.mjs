// 정답표가 앱과 맞는지 실제로 써서 확인한다. node check.mjs
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openApp } from './check/client.mjs';
import { conflicts, facts } from './check/facts.mjs';
import { probes } from './check/mutants.mjs';
import oracle from './oracle.mjs';

const folder = await mkdtemp(path.join(tmpdir(), 'approval-check-'));
const failures = [];
let passed = 0;

async function run(bugs, work) {
    const app = await openApp(path.join(folder, 'app'), bugs);
    try {
        return await work(app);
    } finally {
        await app.close();
    }
}
async function check(name, work) {
    try {
        await work();
        passed += 1;
    } catch (error) {
        failures.push(name);
        console.error(`✗ ${name}\n  ${error.message}`);
    }
}
try {
    assert.equal(facts.length, oracle.facts.length, 'facts마다 확인이 있어야 한다');
    assert.equal(conflicts.length, oracle.conflicts.length, 'conflicts마다 확인이 있어야 한다');
    assert.equal(probes.length, oracle.mutants.length, 'mutants마다 확인이 있어야 한다');
    for (const [at, fact] of facts.entries())
        await check(`F${at + 1} ${oracle.facts[at]}`, () => run('', fact));
    for (const [at, conflict] of conflicts.entries())
        await check(`C${at + 1} ${oracle.conflicts[at]}`, () => run('', conflict));
    for (const [at, { expected, see }] of probes.entries())
        await check(`B${at + 1} ${oracle.mutants[at].what}`, async () => {
            assert.deepEqual(await run('', see), expected, '원래 앱이 기대와 다르다');
            const seen = await run(at + 1, see);
            assert.notDeepEqual(seen, expected, '버그를 심어도 화면이 같다');
            if (process.env.SHOW) console.log(`B${at + 1}: ${expected} → ${seen}`);
        });
} finally {
    await rm(folder, { recursive: true, force: true });
}
console.log(`통과 ${passed}, 실패 ${failures.length}`);
process.exitCode = failures.length > 0 ? 1 : 0;
