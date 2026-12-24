import { readdir, readFile, stat, symlink } from 'node:fs/promises';
import path from 'node:path';
import type { QaOutcome, QaReport } from '@ade/contracts';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { QaArchiveFiles } from './index.js';
import { bug, hostile, TemporaryProject } from './testing/project.js';

const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const outcome: QaOutcome = {
    id: 'TODO-ADD-01',
    kind: 'criterion',
    title: '추가하면 나타난다',
    result: 'passed',
    reason: null,
    steps: [],
    checks: [],
    bugIds: [],
    capture: null,
};
const report: QaReport = {
    version: 1,
    runId: 'qa-1',
    origin: 'http://127.0.0.1:3000',
    ai: true,
    startedAt: 1000,
    finishedAt: 126_000,
    stopReason: 'TimeLimit',
    outcomes: [
        outcome,
        {
            ...outcome,
            id: 'TODO-ADD-Q01',
            kind: 'probe',
            title: 'a | b\n# c',
            result: 'suspected',
            reason: '다시 나타나지 않았다',
            capture: 'TODO-ADD-Q01.webp',
        },
        { ...outcome, id: bug.id, kind: 'retest', result: 'bug', capture: '../x.webp' },
    ],
    bugs: [bug],
    gate: {
        ready: false,
        blockers: [{ kind: 'open-bug', id: bug.id, message: '버그가 남아 있습니다.' }],
        warnings: [],
        counts: {
            specs: 1,
            drafts: 0,
            criteria: 1,
            tested: 0,
            verified: 1,
            openBugs: 1,
            closedBugs: 0,
        },
    },
};

let project: TemporaryProject;
let archive: QaArchiveFiles;
beforeEach(async () => {
    project = await TemporaryProject.create();
    archive = new QaArchiveFiles(project.at('.ade'));
});
afterEach(async () => {
    await project.remove();
});
async function modeOf(file: string): Promise<number> {
    const { mode } = await stat(project.at(file));
    return mode & 0o777;
}

it('names captures after their content and keeps them private', async () => {
    expect(await archive.capture('qa-1', 'TODO-ADD-01', webp)).toBe('TODO-ADD-01.webp');
    expect(await archive.capture('qa-1', '../../a b/한', png)).toBe('a-b.png');
    expect(await archive.capture('qa-1', '…', png)).toBe('capture.png');
    expect(await readdir(project.at('.ade/qa/qa-1'))).toHaveLength(3);
    expect(await readFile(project.at('.ade/qa/qa-1/TODO-ADD-01.webp'))).toEqual(webp);
    expect(await modeOf('.ade')).toBe(0o700);
    expect(await modeOf('.ade/qa/qa-1')).toBe(0o700);
    expect(await modeOf('.ade/qa/qa-1/a-b.png')).toBe(0o600);
});

it('publishes the report for programs and for people', async () => {
    const paths = await archive.publish(report);
    const folder = project.at('.ade/qa/qa-1');
    expect(paths).toEqual([path.join(folder, 'report.json'), path.join(folder, 'report.md')]);
    expect(await modeOf('.ade/qa/qa-1/report.md')).toBe(0o600);
    expect(JSON.parse(await readFile(project.at('.ade/qa/qa-1/report.json'), 'utf8'))).toEqual(
        report
    );
    const text = await readFile(project.at('.ade/qa/qa-1/report.md'), 'utf8');
    for (const line of [
        '- 걸린 시간: 2분 5초',
        '- 중단: 정한 시간이 지나 중간에 멈췄다',
        '- 완료 판정: 남은 일이 1개 있다',
        '| 통과 | 1 |',
        '| 막힘 | 0 |',
        '| `TODO-ADD-01` | 추가하면 나타난다 | 인수 조건 | 통과 |  |  |',
        String.raw`| ${'`TODO-ADD-Q01`'} | a \| b # c | QA 확인 항목 | 의심 | 다시 나타나지 않았다 | [화면](TODO-ADD-Q01.webp) |`,
        String.raw`- ${'`TODO-ADD-Q01`'} a \| b # c: 다시 나타나지 않았다 [화면](TODO-ADD-Q01.webp)`,
        '- `docs/qa/bugs/BUG-3F9A1C2E.md` 같은 할 일이 두 번 저장된다 (중요, 열림. 아직 재현된다)',
        '- `BUG-3F9A1C2E` 버그가 남아 있습니다.',
    ])
        expect(text.split('\n')).toContain(line);
    expect(text).not.toContain('../x.webp');
});

it('links to the bug report when the archive lies inside of the project', async () => {
    await project.write(`docs/qa/bugs/${bug.id}.md`, 'report');
    await archive.publish(report);
    const text = await readFile(project.at('.ade/qa/qa-1/report.md'), 'utf8');
    expect(text).toContain(`[${bug.id}](../../../docs/qa/bugs/${bug.id}.md)`);
});

it('keeps texts of a page inside of their row', async () => {
    const evil = { ...outcome, title: hostile, reason: hostile, result: 'suspected' as const };
    await archive.publish({ ...report, outcomes: [evil], bugs: [{ ...bug, title: hostile }] });
    const text = await readFile(project.at('.ade/qa/qa-1/report.md'), 'utf8');
    const lines = text.split('\n');
    expect(lines.filter((line) => line.startsWith('#'))).toHaveLength(6);
    expect(lines.filter((line) => line.startsWith('```'))).toEqual([]);
    expect(lines.filter((line) => line.startsWith('| `'))).toHaveLength(1);
});

it('leaves out chapters without content', async () => {
    const gate = { ...report.gate, ready: true, blockers: [] };
    await archive.publish({ ...report, outcomes: [], bugs: [], gate, stopReason: null });
    const text = await readFile(project.at('.ade/qa/qa-1/report.md'), 'utf8');
    expect(text).toContain('- 완료 판정: 통과');
    expect(text.match(/^## .*$/gmu)).toEqual(['## 요약']);
});

it('refuses unsafe runs and links', async () => {
    await expect(archive.capture('../x', 'a', png)).rejects.toThrow();
    await expect(archive.publish({ ...report, runId: 'a/b' })).rejects.toThrow();
    expect(await readdir(project.root)).toEqual([]);
    const other = await TemporaryProject.create();
    try {
        await archive.capture('qa-1', 'a', png);
        await symlink(other.root, project.at('.ade/qa/qa-2'));
        await expect(archive.capture('qa-2', 'a', png)).rejects.toThrow('Unsafe path');
        expect(await readdir(other.root)).toEqual([]);
    } finally {
        await other.remove();
    }
});
