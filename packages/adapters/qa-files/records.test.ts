import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import type { Bug, QaLedger, QaStep } from '@ade/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectFiles } from './index.js';
import { bug, hostile, TemporaryProject } from './testing/project.js';

const files = new ProjectFiles();
const file = `docs/qa/bugs/${bug.id}.md`;
const ledger: QaLedger = {
    version: 1,
    entries: [{ id: 'TODO-ADD-01', result: 'passed', digest: 'a'.repeat(24), at: 5 }],
};
let project: TemporaryProject;
beforeEach(async () => {
    project = await TemporaryProject.create();
});
afterEach(async () => {
    await project.remove();
});
async function report(changes: Partial<Bug> = {}, capture?: string): Promise<string> {
    await files.saveBug(project.root, { ...bug, ...changes }, capture);
    return readFile(project.at(file), 'utf8');
}

describe('bug reports', () => {
    it('tells a developer how to see the bug, test it and fix it', async () => {
        expect(await files.saveBug(project.root, bug)).toBe(file);
        const text = await report({}, 'qa/run-1/BUG-3F9A1C2E.webp');
        for (const line of [
            '# BUG-3F9A1C2E 같은 할 일이 두 번 저장된다',
            '- 상태: 열림. 아직 재현된다',
            '- 심각도: 중요',
            '- 기능: `TODO-ADD`',
            '- 확인한 항목: `TODO-ADD-Q01`',
            '- 시작 화면: `/todos`',
            '- 역할: `member`',
            '- 화면 캡처: `qa/run-1/BUG-3F9A1C2E.webp` (ade 데이터 폴더 안)',
            '1. `/todos` 화면을 연다.',
            '2. ‘제목’ 입력란에 ‘우유 {{unique}}’라고 입력한다.',
            '3. ‘추가’ 버튼을 빠르게 두 번 누른다.',
            '- 기대: 목록에 한 번만 보인다',
            '- 실제: 목록에 두 번 보인다',
            '- 고친 뒤 참이어야 하는 조건: ‘우유 {{unique}}’라는 글자가 정확히 1번 보인다',
        ])
            expect(text.split('\n')).toContain(line);
        expect(text).toContain('손으로 고치지 않는다');
        expect(text).toContain('이유: 화면과 서버가 함께 움직여야 나타난다');
        expect(text).toContain('`ade qa run <주소> --only BUG-3F9A1C2E`');
        expect(text).toContain("```ts\nimport { expect, test } from '@playwright/test';");
        expect(text.trimEnd().endsWith('```')).toBe(true);
    });
    it('says every step in plain words', async () => {
        const target = { role: 'link', name: '열기' };
        const steps: readonly QaStep[] = [
            { kind: 'open', path: '/a' },
            { kind: 'reload' },
            { kind: 'back' },
            { kind: 'click', target },
            { kind: 'double-click', target },
            { kind: 'hover', target: { ...target, inside: '우유' } },
            { kind: 'fill', target: { role: 'textbox', name: '' }, value: '' },
            { kind: 'select', target: { role: 'combobox', name: '상태' }, option: '완료' },
            { kind: 'press', key: 'Escape' },
            { kind: 'resize', screen: 'phone' },
            { kind: 'click', target: { role: 'constructor', name: 'x' } },
        ];
        const text = await report({ steps });
        expect(text.split('\n').filter((line) => /^\d+\. .*\.$/u.test(line))).toEqual(
            expect.arrayContaining([
                '2. `/a` 화면을 연다.',
                '3. 화면을 새로고침한다.',
                '4. 이전 화면으로 돌아간다.',
                '5. ‘열기’ 링크를 누른다.',
                '6. ‘열기’ 링크를 빠르게 두 번 누른다.',
                '7. ‘우유’ 항목에 있는 ‘열기’ 링크에 마우스를 올린다.',
                '8. 이름 없는 입력란을 비운다.',
                '9. ‘상태’ 선택 상자에서 ‘완료’ 항목을 고른다.',
                '10. Escape 키를 누른다.',
                '11. 화면을 휴대폰 크기(390×844)로 바꾼다.',
                '12. ‘x’ 요소(constructor)를 누른다.',
            ])
        );
    });
    it('returns exactly what was saved, also after a formatter has changed the file', async () => {
        const text = await report();
        const loaded = await files.load(project.root);
        expect(loaded).toMatchObject({ bugs: [bug], problems: [] });
        const start = text.lastIndexOf('```json');
        const formatted = text.slice(0, start) + text.slice(start).replaceAll(/\n */gu, '\n  ');
        await writeFile(project.at(file), formatted.replaceAll('\n', '\r\n'));
        expect(await files.load(project.root)).toMatchObject({ bugs: [bug], problems: [] });
    });
    it('lets no text of a page leave its place', async () => {
        const target = { role: 'button', name: hostile, inside: hostile };
        const evil: Bug = {
            ...bug,
            title: hostile,
            expected: hostile,
            actual: hostile,
            testReason: hostile,
            start: "/a'`${x}<b>",
            steps: [{ kind: 'fill', target, value: hostile }],
            check: { kind: 'text', text: hostile, present: false },
        };
        const text = await report(evil, 'qa/`x`\n# y.webp');
        expect(await files.load(project.root)).toMatchObject({ bugs: [evil], problems: [] });
        const lines = text.split('\n');
        expect(lines.filter((line) => line.startsWith('#'))).toEqual([
            expect.stringMatching(/^# BUG-3F9A1C2E /u),
            '## 재현 절차',
            '## 기대와 실제',
            '## 회귀 테스트',
            '## 재현 데이터',
        ]);
        expect(lines.filter((line) => line.startsWith('```'))).toEqual([
            '```ts',
            '```',
            '```json',
            '```',
        ]);
        // Markup in inline code is only text.
        const prose = text
            .slice(0, text.indexOf('```ts'))
            .replaceAll(/(?<![\\`])(`+)(?!`).*?(?<!`)\1(?!`)/gu, '');
        expect(prose).not.toMatch(/(?<!\\)<|(?<!\\)\[|https:\/\/|[\u2028\u202E]/u);
        expect(text.slice(text.lastIndexOf('```json') + 7, -4)).not.toMatch(/[`<>&\u2028\u202E]/u);
    });
    it('keeps the capture of the last visit that showed the bug', async () => {
        const capture = '- 화면 캡처: `qa/run-1/x.webp` (ade 데이터 폴더 안)';
        expect(await report({}, 'qa/run-1/x.webp')).toContain(capture);
        const settled = await report({ status: 'needs-test' });
        expect(settled).toContain(capture);
        expect(settled).toContain('- 상태: 테스트 필요.');
        const again = await report({}, 'qa/run-2/x.webp');
        expect(again).toContain('qa/run-2/x.webp');
        expect(again).not.toContain('qa/run-1/x.webp');
    });
    it.each([
        ['without the data', (text: string) => text.slice(0, text.indexOf('## 재현 데이터'))],
        ['with broken data', (text: string) => text.replace('"version": 1,', '"version": 1')],
        ['with other data', (text: string) => text.replace('"version": 1,', '"version": 2,')],
        ['of another bug', (text: string) => text.replace('"id": "BUG-3F', '"id": "BUG-00')],
        ['without content', () => ''],
    ])('reports a file %s instead of dropping the bug', async (_name, damage) => {
        await writeFile(project.at('other.txt'), await report());
        const damaged = damage(await readFile(project.at(file), 'utf8'));
        await writeFile(project.at(file), damaged);
        const { bugs, problems } = await files.load(project.root);
        expect(bugs).toEqual([]);
        expect(problems).toHaveLength(1);
        const line = damaged.split('\n').indexOf('```json') + 1;
        expect(problems).toMatchObject([{ file, line: Math.max(line, 1) }]);
    });
    it('refuses a bug that breaks the contract', async () => {
        await expect(files.saveBug(project.root, { ...bug, id: '../x' })).rejects.toThrow();
        expect(await readdir(project.root)).toEqual([]);
    });
});

describe('the ledger', () => {
    it('is empty at first and readable afterwards', async () => {
        const empty = { version: 1, entries: [] };
        expect(await files.load(project.root)).toMatchObject({ ledger: empty, problems: [] });
        await files.saveLedger(project.root, ledger);
        const text = await readFile(project.at('docs/qa/ledger.json'), 'utf8');
        expect(text).toBe(JSON.stringify(ledger, null, 4) + '\n');
        expect(await files.load(project.root)).toMatchObject({ ledger, problems: [] });
        expect(await readdir(project.at('docs/qa'))).toEqual(['ledger.json']);
    });
    it.each(['{', '{"version":2}', '<<<<<<< HEAD'])('reports %s as damaged', async (content) => {
        await project.write('docs/qa/ledger.json', content);
        expect(await files.load(project.root)).toMatchObject({
            ledger: { entries: [] },
            problems: [{ file: 'docs/qa/ledger.json', line: 1 }],
        });
    });
});

describe('links in the project', () => {
    let other: TemporaryProject;
    beforeEach(async () => {
        other = await TemporaryProject.create();
    });
    afterEach(async () => {
        await other.remove();
    });
    it.each(['docs', 'docs/qa'])('are not followed when %s is one', async (part) => {
        if (part === 'docs/qa') await mkdir(project.at('docs'));
        await symlink(other.root, project.at(part));
        await expect(files.saveBug(project.root, bug)).rejects.toThrow('Unsafe path');
        await expect(files.saveLedger(project.root, ledger)).rejects.toThrow('Unsafe path');
        expect(await readdir(other.root)).toEqual([]);
        expect(await files.load(project.root)).toMatchObject({ problems: [{ file: part }] });
    });
    it('are not followed when the ledger or a report is one', async () => {
        await other.write('kept.txt', 'kept');
        await mkdir(project.at('docs/qa/bugs'), { recursive: true });
        for (const name of [file, 'docs/qa/ledger.json'])
            await symlink(other.at('kept.txt'), project.at(name));
        const { problems } = await files.load(project.root);
        expect(problems.map((problem) => problem.file)).toEqual([file, 'docs/qa/ledger.json']);
        await expect(files.saveBug(project.root, bug)).rejects.toThrow('Unsafe path');
        await files.saveLedger(project.root, ledger);
        expect(await readFile(other.at('kept.txt'), 'utf8')).toBe('kept');
        expect(await files.load(project.root)).toMatchObject({ ledger });
    });
});

it('says that a project does not exist', async () => {
    await rm(project.root, { recursive: true });
    await expect(files.load(project.root)).rejects.toThrow('Project folder not found');
});
