// 정답표가 앱과 맞는지 확인한다. node check.mjs [이름의 일부]
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '../../../../node_modules/@playwright/test/index.mjs';
import bugs from './check/bugs.mjs';
import { conflicts, facts, traps } from './check/final.mjs';
import rules from './check/first-spec.mjs';
import { expect, using } from './check/visitor.mjs';
import oracle from './oracle.mjs';

const run = promisify(execFile);
const only = process.argv[2] ?? '';
const root = await mkdtemp(path.join(process.env.CHECK_FOLDER ?? tmpdir(), 'library-check-'));
const materialize = (folder, bug = '') =>
    run('node', [
        path.join(import.meta.dirname, '../../tools/materialize.mjs'),
        'library',
        folder,
        bug,
    ]);
const git = async (folder, ...args) => (await run('git', args, { cwd: folder })).stdout.trim();
const last = path.join(root, 'last');
const first = path.join(root, 'first');
const failures = [];
const jobs = [];
const same = (name, one, other) => {
    if (one !== other) failures.push(`${name}: ${one} ≠ ${other}`);
};

const chrome = await chromium.launch();
const inBrowser = async (work) => {
    const context = await chrome.newContext();
    try {
        return await work(await context.newPage());
    } finally {
        await context.close();
    }
};
function job(name, work) {
    if (!name.includes(only)) return;
    jobs.push({ name, work });
}
/** 앱을 띄워 look이 모은 어긋남을 돌려준다. */
const look = (folder, check) =>
    using(folder, async (app) => {
        const t = expect();
        await check(
            Object.assign(app, { browser: inBrowser, git: (...args) => git(folder, ...args) }),
            t
        );
        return t.wrong;
    });

try {
    await materialize(last);
    const history = (await git(last, 'rev-list', '--reverse', 'HEAD')).split('\n');
    await git(last, 'worktree', 'add', '--detach', first, history[1]);

    const specs = path.join(first, 'docs/functional-spec');
    const texts = await Promise.all(
        (await readdir(specs)).map((name) => readFile(path.join(specs, name), 'utf8'))
    );
    const ids = texts.flatMap((text) =>
        [...text.matchAll(/^#+ ([A-Z]+-\d+) /gmu)].map(([, id]) => id)
    );
    same('명세서의 규칙과 확인', ids.toSorted().join(), Object.keys(rules).toSorted().join());
    same(
        '첫 명세서의 기준 커밋',
        texts.join('\n').includes(`\`${history[0].slice(0, 10)}\``),
        true
    );
    same(
        '명세서를 고친 커밋',
        await git(last, 'log', '--format=%h', `${history[1]}..HEAD`, '--', 'docs/functional-spec'),
        ''
    );
    same('facts', oracle.facts.length, facts.length);
    same('conflicts', oracle.conflicts.length, conflicts.length);
    same('traps', oracle.traps.length, traps.length);
    same('mutants', oracle.mutants.length, bugs.length);

    const need = (name, folder, check) =>
        job(name, async () => (await look(folder, check)).map((one) => `${name}: ${one}`));
    for (const [id, check] of Object.entries(rules)) need(`첫 ${id}`, first, check);
    facts.forEach((check, at) => need(`F${at + 1}`, last, check));
    conflicts.forEach((check, at) => need(`C${at + 1}`, last, check));
    // 함정은 거짓이므로 지금 앱에서 반대되는 사실을 확인한다.
    traps.forEach((check, at) => need(`T${at + 1}`, last, check));
    bugs.forEach((check, at) =>
        job(`B${at + 1}`, async () => {
            const folder = path.join(root, `bug-${at + 1}`);
            await materialize(folder, String(at + 1));
            const [right, wrong] = [await look(last, check), await look(folder, check)];
            if (right.length > 0) return right.map((one) => `B${at + 1} 원래 앱: ${one}`);
            return wrong.length > 0 ? [] : [`B${at + 1}: 버그를 심어도 똑같이 보인다`];
        })
    );
    const count = jobs.length;
    await Promise.all(
        Array.from({ length: 12 }, async () => {
            for (let next = jobs.shift(); next; next = jobs.shift()) {
                const { name, work } = next;
                failures.push(
                    ...(await work().catch((error) => [`${name}: ${error.stack ?? error}`]))
                );
            }
        })
    );
    for (const one of failures) console.log(`✗ ${one}`);
    console.log(
        `${count}개 확인, ${failures.length}개 어긋남. 명세서 규칙 ${ids.length}, facts ${facts.length}, conflicts ${conflicts.length}, traps ${traps.length}, mutants ${bugs.length}, 커밋 ${history.length}`
    );
} finally {
    await chrome.close();
    await rm(root, { recursive: true, force: true });
}
if (failures.length > 0) process.exitCode = 1;
