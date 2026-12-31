import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ProjectOriginals, ProjectSettings } from './index.js';

const manifest = JSON.stringify({ version: 1, excluded: [], defects: [] }, null, 4) + '\n';
const own = ['.gitignore', 'config.json', 'ade.mjs', 'ade.lock.json', 'qa/agent.json'];
/** As a project had written it by hand before ADE managed the folder. */
const listed = [
    '*',
    '!/.gitignore',
    '!/config.json',
    '!/qa/',
    '!/qa/agent.json',
    '!/qa/checks/',
    '!/qa/checks/a.mjs',
    '!/qa/lib/',
    '!/qa/lib/b.mjs',
    '',
].join('\n');

let base: string;
let project: string;
const settings = new ProjectSettings();
const originals = new ProjectOriginals();
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade-settings-')));
    project = path.join(base, 'app');
    await mkdir(project);
    git('init', '-q');
});
afterEach(() => rm(base, { recursive: true, force: true }));

function git(...args: readonly string[]): string {
    const who = ['-c', 'user.name=t', '-c', 'user.email=t@example.test'];
    return execFileSync('git', [...who, ...args], { cwd: project, encoding: 'utf8' });
}
async function write(files: Readonly<Record<string, string>>): Promise<void> {
    for (const [name, text] of Object.entries(files)) {
        const file = path.join(project, '.ade', name);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, text);
    }
}
const read = (name: string) => readFile(path.join(project, '.ade', name), 'utf8');
/** What a commit of everything would bring into a clone. */
function shared(): readonly string[] {
    const args = ['ls-files', '-co', '--exclude-standard', '.ade'];
    return [...new Set(git(...args).split('\n'))].filter(Boolean).toSorted();
}
const junk = {
    'qa/checks/debug.tmp.mjs': 'x',
    'qa/checks/auth.mjs': 'secret',
    'qa/lib/.env.mjs': 'secret',
    'qa/checks/token.json': '{}',
    'qa/qa-1/report.json': '{}',
    'qa/current.json': '{}',
    'ade.sqlite': 'x',
    'sessions/member.json': '{}',
    'cache/x': 'x',
    'tmp/x': 'x',
    'runs/x.json': '{}',
};
const kept = {
    'config.json': '{}',
    'ade.mjs': '//',
    'ade.lock.json': '{}',
    'qa/agent.json': manifest,
    'qa/checks/a.mjs': 'a',
    'qa/lib/b.mjs': 'b',
};
const wanted = ['.gitignore', ...Object.keys(kept)].map((name) => '.ade/' + name).toSorted();

it.each([
    ['untracked', false],
    ['tracked', true],
])(
    'ADE-PROJECT-02 ADE-PROJECT-03 keeps %s originals that a project allows one by one',
    async (_name, tracked) => {
        await write({ '.gitignore': listed, ...kept, ...junk });
        if (tracked) {
            git('add', '.ade');
            git('commit', '-qm', 'before');
        }
        expect(await settings.show(project, own)).toEqual([]);
        const text = await read('.gitignore');
        expect(text).toBe(listed + '!/ade.mjs\n!/ade.lock.json\n');
        await settings.show(project, own);
        expect(await read('.gitignore')).toBe(text);
        expect(shared()).toEqual(wanted);
        const files = await originals.read(project);
        expect([...files!.keys()].toSorted()).toEqual(['agent.json', 'checks/a.mjs', 'lib/b.mjs']);

        git('add', '.ade');
        git('commit', '-qm', 'after');
        const clone = path.join(base, 'clone');
        git('clone', '-q', project, clone);
        const found = execFileSync('git', ['ls-files', '.ade'], { cwd: clone, encoding: 'utf8' });
        expect(found.trim().split('\n').toSorted()).toEqual(wanted);
        expect(await originals.read(clone)).toEqual(files);
    }
);
it.each([
    ['every name', '*\n'],
    ['every name at the top', '/*\n'],
    ['the folder', 'qa/\n/ade*\n/sessions\n/cache\n/tmp\n/runs\n!/.gitignore\n'],
])('ADE-PROJECT-03 shows only named files under a rule for %s', async (_name, rules) => {
    await write({ '.gitignore': rules, ...kept, ...junk });
    const names = [...own, 'qa/checks/a.mjs', 'qa/lib/b.mjs'];
    expect(await settings.show(project, names)).toEqual([]);
    const text = await read('.gitignore');
    expect(text.startsWith(rules)).toBe(true);
    expect(shared()).toEqual(wanted);
    await settings.show(project, names);
    expect(await read('.gitignore')).toBe(text);
});
it.each([
    ['closed folders', '*\n!.gitignore\n!*.json\n!*.mjs\n'],
    ['closed folders and a late rule', '/qa\n*.sqlite\n/sessions\n/cache\n/tmp\n/runs\n'],
])('ADE-PROJECT-03 exposes nothing else behind wide exceptions for %s', async (_name, rules) => {
    await write({ '.gitignore': rules, ...kept, ...junk });
    expect(shared().some((file) => file.startsWith('.ade/qa/'))).toBe(false);
    await settings.show(project, own);
    await settings.show(project, ['qa/checks/a.mjs', 'qa/lib/b.mjs']);
    expect(shared()).toEqual(wanted);
    expect([...(await originals.read(project))!.keys()]).toHaveLength(3);
});
it('ADE-PROJECT-03 adds a line for each saved check and nothing for others', async () => {
    await write({ '.gitignore': listed, ...kept, ...junk, 'qa/checks/new.mjs': 'n' });
    await settings.show(project, [...own, 'qa/checks/new.mjs']);
    expect(await read('.gitignore')).toContain('!/qa/checks/new.mjs\n');
    expect(shared()).toEqual([...wanted, '.ade/qa/checks/new.mjs'].toSorted());
});
it('ADE-PROJECT-03 names a rule of the project that hides the folder and leaves it alone', async () => {
    await writeFile(path.join(project, '.gitignore'), 'dist/\n.ade/\n');
    await write({ '.gitignore': listed, ...kept });
    const hidden = await settings.show(project, own);
    expect(hidden).toContainEqual({ file: '.ade/config.json', rule: '.gitignore:2:.ade/' });
    expect(await read('.gitignore')).toBe(listed);
    expect(await readFile(path.join(project, '.gitignore'), 'utf8')).toBe('dist/\n.ade/\n');
});
it('ADE-PROJECT-03 never reads or changes a module that Git leaves out', async () => {
    await write({ '.gitignore': listed, ...kept, ...junk });
    const files = await originals.read(project);
    expect(files!.has('checks/auth.mjs')).toBe(false);
    const hidden = await originals.hidden(project);
    expect(hidden.map(({ file }) => file)).toContain('.ade/qa/checks/auth.mjs');
    const more = new Map([...files!, ['checks/auth.mjs', 'mine'], ['checks/a.mjs', 'changed']]);
    await expect(originals.write(project, more)).rejects.toThrow('QA original hidden');
    expect(await read('qa/checks/auth.mjs')).toBe('secret');
    expect(await read('qa/checks/a.mjs')).toBe('a');
});
it('ADE-PROJECT-03 works on a subfolder of a repository and outside of Git', async () => {
    const inner = path.join(project, 'packages/app');
    const outer = project;
    project = inner;
    await write({ '.gitignore': listed, ...kept, ...junk });
    await settings.show(inner, own);
    expect(shared()).toEqual(wanted);
    project = outer;
    await rm(path.join(outer, '.git'), { recursive: true });
    const text = await readFile(path.join(inner, '.ade/.gitignore'), 'utf8');
    await settings.show(inner, own);
    await settings.show(inner, own);
    expect(await readFile(path.join(inner, '.ade/.gitignore'), 'utf8')).toBe(text);
});
