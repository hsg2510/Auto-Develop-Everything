import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { ProjectExcerpts } from './index.js';

let root = '';
afterEach(() => rm(root, { recursive: true, force: true }));
async function project(files: Readonly<Record<string, string>>): Promise<ProjectExcerpts> {
    root = await mkdtemp(path.join(tmpdir(), 'ade-excerpts-'));
    for (const [name, text] of Object.entries(files)) {
        await mkdir(path.dirname(path.join(root, name)), { recursive: true });
        await writeFile(path.join(root, name), text);
    }
    return new ProjectExcerpts(() => 1);
}

it('QA-AGENT-01 finds addresses of a Python server and tests in any language', async () => {
    const sources = await project({
        'server/app.py': `@app.get("/api/flow")\ndef flow(): ...\n@app.route("/api/save", methods=["POST"])\ndef save(): ...\nif path == "/api/runs": ...\n`,
        'tests/test_flow.py': 'assert plan["start"] == "09:30"  # 2026-10-14 09:30:00',
        'console/src/api.ts': `export const load = () => fetch('/api/flow');`,
        'console/src/flow.test.ts': `it('FLOW-01', () => {});`,
    });
    const facts = await sources.facts(root);
    const endpoints = facts.flatMap((fact) =>
        fact.kind === 'endpoint' ? [`${fact.method} ${fact.path} ${String(fact.place.line)}`] : []
    );
    expect(endpoints).toEqual(['GET /api/flow 1', 'POST /api/save 3', 'ANY /api/runs 5']);
    const tests = await sources.tests(root);
    expect(tests.map(({ file }) => file)).toEqual([
        'console/src/flow.test.ts',
        'tests/test_flow.py',
    ]);
    expect(tests[1]?.text).toContain('2026-10-14 09:30:00');
});
it('QA-AGENT-01 leaves out keys, hidden files and links', async () => {
    const sources = await project({
        'src/a.py': `KEY = "sk-live-abcdef123456"\nTOKEN='${'a1b2c3d4'.repeat(4)}'\nname = "kim@example.com"\n  start = "09:30"\n`,
        'src/.env': 'SECRET=1',
        'src/credentials.json': '{}',
        '.hidden/x.py': 'x = 1',
    });
    await symlink('/etc/hosts', path.join(root, 'src/link.py'));
    const found = await sources.read(root, ['src/', '.hidden', '../outside']);
    expect(found.map(({ file }) => file)).toEqual(['src/a.py']);
    expect(found[0]?.text).toBe(
        `KEY = "[private]"\nTOKEN='[private]'\nname = "[private]"\n  start = "09:30"\n`
    );
});
