import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { publishMap } from '../apps/cli/code-map.js';
import { CliSummary } from '../packages/adapters/model-cli/summary.js';

async function fixture() {
    const root = await mkdtemp(path.join(tmpdir(), 'ade-map-'));
    await mkdir(path.join(root, 'docs/specs'), { recursive: true });
    await writeFile(
        path.join(root, 'docs/specs/demo.md'),
        `---
id: DEMO
title: "자료 저장"
status: ready
roles: [member]
code: [src.ts]
---

## 목적

화면에서 자료를 저장한다.

## 인수 조건

### DEMO-01 저장 <script>

- 검증: unit
- 위험: 보통
- 조작: 자료를 저장한다.
- 기대: 저장된다.
`
    );
    await writeFile(path.join(root, 'src.ts'), '// private source');
    await writeFile(path.join(root, 'src.test.ts'), "it('DEMO-01', () => {});");
    return root;
}
const signal = new AbortController().signal;
it('CODE-MAP-01 publishes linked evidence only after QA and preserves user files', async () => {
    const root = await fixture();
    const file = path.join(root, 'docs/code-map.html');
    try {
        await publishMap(root, signal);
        const html = await readFile(file, 'utf8');
        for (const text of [
            'specs/demo.md',
            '../src.ts',
            'src.test.ts',
            'DEMO-01',
            '&lt;script&gt;',
        ])
            expect(html).toContain(text);
        await writeFile(file, 'owned');
        await expect(publishMap(root, signal)).rejects.toThrow();
        expect(await readFile(file, 'utf8')).toBe('owned');
        await rm(file);
        await rm(path.join(root, 'src.test.ts'));
        await expect(publishMap(root, signal)).rejects.toThrow();
        await expect(readFile(file)).rejects.toThrow();
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
it('CODE-MAP-02 sends only titles, validates summaries and keeps previous output on failure', async () => {
    const root = await fixture();
    const file = path.join(root, 'docs/code-map.html');
    try {
        const seen: string[] = [];
        const summary = new CliSummary({
            ask(question, convert) {
                seen.push(question.input);
                return Promise.resolve(convert({ summary: '저장 결과를 확인합니다.' }));
            },
        });
        await publishMap(root, signal, summary);
        expect(seen).toHaveLength(1);
        expect(seen[0]).toContain('자료 저장');
        expect(seen[0]).not.toMatch(/private source|src.ts|화면에서/u);
        const before = await readFile(file, 'utf8');
        expect(before).toContain('저장 결과를 확인합니다.');
        const bad = new CliSummary({
            ask(_q, convert) {
                return Promise.resolve(convert({ summary: '' }));
            },
        });
        await expect(publishMap(root, signal, bad)).rejects.toThrow();
        expect(await readFile(file, 'utf8')).toBe(before);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

it('CODE-MAP-01 does not replace a working map when all specs are draft or missing', async () => {
    const root = await fixture();
    const file = path.join(root, 'docs/code-map.html');
    const spec = path.join(root, 'docs/specs/demo.md');
    try {
        await publishMap(root, signal);
        const before = await readFile(file, 'utf8');
        const readySpec = await readFile(spec, 'utf8');
        await writeFile(spec, readySpec.replace('status: ready', 'status: draft'));
        await expect(publishMap(root, signal)).rejects.toThrow('Map empty');
        await rm(spec);
        await expect(publishMap(root, signal)).rejects.toThrow('Map empty');
        expect(await readFile(file, 'utf8')).toBe(before);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
