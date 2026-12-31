import {
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { AgentManifest, AgentReport, Registration } from '@ade/contracts';
import type { AgentBrief } from '@ade/ports';
import { AgentFiles, ProjectOriginals } from './index.js';

const manifest: AgentManifest = { version: 1, excluded: [], defects: [] };
const brief: AgentBrief = {
    specs: [
        {
            id: 'TODO',
            title: '할 일',
            status: 'ready',
            file: 'docs/specs/todo.md',
            route: '/todos',
            roles: ['guest'],
            code: ['src/todos.ts'],
            codeDigest: 'c'.repeat(24),
            purpose: '할 일을 기억한다',
            exclusions: [],
            preconditions: [],
            fields: [],
            probes: [],
            unknowns: [],
            criteria: [
                {
                    id: 'TODO-01',
                    title: '추가한 할 일이 보인다',
                    given: [],
                    when: ['추가를 누른다'],
                    expected: ['목록에 보인다'],
                    check: 'e2e',
                    risk: 'high',
                    byCase: false,
                    line: 1,
                },
            ],
        },
    ],
    tests: [
        {
            file: 'tests/a.py',
            line: 3,
            title: 'TODO-01',
            level: 'unit',
            ids: ['TODO-01'],
            active: true,
        },
    ],
    testFiles: ['tests/a.py'],
    facts: [
        { kind: 'endpoint', method: 'GET', path: '/api/todos', place: { file: 'app.py', line: 7 } },
    ] as never,
    coverage: { checked: [], tested: [], excluded: [], uncovered: ['TODO-01'] },
    changes: { reprove: [], rewrite: [], remove: [], uncovered: ['TODO-01'] },
};
const report: AgentReport = {
    version: 1,
    runId: 'qa-agent-1',
    agent: 'a'.repeat(24),
    origin: 'http://127.0.0.1:3000',
    startedAt: 1,
    finishedAt: 2,
    partial: false,
    verdict: 'incomplete',
    stopReason: null,
    outcomes: [
        {
            check: 'entry-shown',
            title: '추가한 할 일',
            covers: ['TODO-01'],
            result: 'skipped',
            reason: null,
            violations: [],
            signals: [],
            renewed: false,
            capture: null,
        },
    ],
    coverage: brief.coverage,
};
const module = new Map([['checks/entry-shown.mjs', 'export default {};\n']]);

let base: string;
let project: string;
let home: string;
beforeEach(async () => {
    base = await realpath(await mkdtemp(path.join(os.tmpdir(), 'ade-agent-files-')));
    project = path.join(base, 'app');
    home = path.join(base, 'home');
    await mkdir(path.join(project, 'src'), { recursive: true });
    await writeFile(path.join(project, 'package.json'), '{"name":"app"}');
    await writeFile(path.join(project, 'src/todos.ts'), 'export {};');
});
afterEach(() => rm(base, { recursive: true, force: true }));

const store = (options: object = {}) => new AgentFiles({ home, guide: '# 지침', ...options });
const place = (name?: string) => (name === undefined ? { project } : { project, name });
async function everything(folder: string): Promise<Record<string, string>> {
    const names = await readdir(folder, { recursive: true, withFileTypes: true });
    const files = names.filter((entry) => entry.isFile());
    const texts = files.map(async (entry): Promise<[string, string]> => {
        const file = path.join(entry.parentPath, entry.name);
        return [path.relative(folder, file), await readFile(file, 'utf8')];
    });
    return Object.fromEntries(await Promise.all(texts));
}
function registrationOf(id: string): Registration {
    return {
        version: 1,
        id,
        registeredAt: 1,
        manifest,
        checks: [
            {
                card: {
                    id: 'entry-shown',
                    title: '추가한 할 일',
                    covers: ['TODO-01'],
                    risk: '할 일을 잃어버린다',
                    start: '/todos',
                    role: 'guest',
                    evidence: [{ criterion: 'TODO-01', quote: '목록에 보인다' }],
                    reads: [],
                    accepts: [{ name: '보임', seen: 1 }],
                    rejects: [{ name: '없음', seen: 0, breaks: 'TODO-01' }],
                    faults: [
                        {
                            kind: 'page',
                            name: '숨김',
                            breaks: 'TODO-01',
                            css: 'li',
                            change: { to: 'removed' },
                        },
                    ],
                },
                module: 'b'.repeat(24),
                basis: { statements: {}, code: {}, files: {} },
                proof: 'proven',
                provenAt: 1,
            },
        ],
    };
}

it('QA-AGENT-01 prepares a brief and a place to write without touching the project', async () => {
    const before = await everything(project);
    const { root, draft, brief: file } = await store().prepare(place(), brief);
    const text = await readFile(file, 'utf8');
    for (const part of ['TODO-01 추가한 할 일이 보인다', '위험: 높음', 'src/todos.ts'])
        expect(text).toContain(part);
    expect(text).toMatch(/검사가 없는 조건\n\n- TODO-01/u);
    expect(text).toContain('GET /api/todos — app.py:7');
    expect(text).toContain('tests/a.py');
    expect(await readFile(path.join(root, 'brief/GUIDE.md'), 'utf8')).toBe('# 지침');
    const made = await readdir(draft);
    expect(made.toSorted()).toEqual(['agent.json', 'checks', 'lib']);
    expect(await everything(project)).toEqual(before);
});
it('QA-AGENT-01 keeps what an author has begun to write', async () => {
    await store().prepare(place(), brief);
    await store().write(place(), module, manifest);
    await store().prepare(place(), brief);
    const files = await store().read(place());
    expect(files.has('checks/entry-shown.mjs')).toBe(true);
});

it.each([
    ['the project itself', () => project],
    ['a folder of the project', () => path.join(project, '.ade/agents')],
])('QA-AGENT-02 refuses %s as its place', async (_name, folder) => {
    const before = await everything(project);
    const agents = store({ home: folder() });
    await expect(agents.prepare(place(), brief)).rejects.toThrow('Agent folder inside project');
    expect(await everything(project)).toEqual(before);
});
it('QA-AGENT-02 refuses a place that would hold the project', async () => {
    const agents = store({ home: path.dirname(base) });
    await expect(agents.prepare(place(path.basename(base)), brief)).rejects.toThrow(
        'Agent folder inside project'
    );
});
it('QA-AGENT-02 refuses a home that is a link into the project', async () => {
    await symlink(project, home);
    await expect(store().prepare(place(), brief)).rejects.toThrow('Agent folder inside project');
});
it('QA-AGENT-02 refuses a home behind a link that leads nowhere yet', async () => {
    await symlink(path.join(project, 'later'), home);
    await expect(store().prepare(place(), brief)).rejects.toThrow('Agent folder linked elsewhere');
});
it('QA-AGENT-02 refuses the folder of an agent that is a link to the project', async () => {
    const before = await everything(project);
    await mkdir(home);
    await symlink(project, path.join(home, 'app'));
    const agents = store();
    await expect(agents.prepare(place('app'), brief)).rejects.toThrow('linked elsewhere');
    await expect(agents.write(place('app'), module, manifest)).rejects.toThrow('linked elsewhere');
    expect(await everything(project)).toEqual(before);
});
it.each([
    ['package.json', 'package.json'],
    ['brief', 'src'],
    ['brief/brief.md', 'src/todos.ts'],
    ['draft', 'src'],
    ['draft/checks', 'src'],
    ['draft/lib', 'src'],
    ['draft/agent.json', 'package.json'],
    ['draft/checks/entry-shown.mjs', 'src/todos.ts'],
    ['versions', 'src'],
    ['rejected', 'src'],
    ['runs', 'src'],
    ['current.json', 'package.json'],
])('QA-AGENT-02 never writes through a link at %s', async (name, target) => {
    const agents = store();
    const { root } = await agents.prepare(place(), brief);
    await agents.write(place(), module, manifest);
    const before = await everything(project);
    const link = path.join(root, name);
    await rm(link, { recursive: true, force: true });
    await symlink(path.join(project, target), link);
    const id = 'a'.repeat(24);
    const attempts = [
        () => agents.prepare(place(), brief),
        () => agents.write(place(), module, manifest),
        () => agents.seal(place()),
        () => agents.reject(place(), ['checks/entry-shown.mjs']),
        () => agents.register(place(), registrationOf(id)),
        () => agents.capture(place(), 'qa-agent-1', 'entry-shown', new Uint8Array(20)),
        () => agents.publish(place(), report),
    ];
    const results = [];
    for (const attempt of attempts) results.push(await attempt().then(() => 'done', String));
    expect(results.join('\n')).toMatch(/linked elsewhere|Agent draft invalid/u);
    expect(await everything(project)).toEqual(before);
});

it('QA-AGENT-07 replaces the version in use only when it is told to', async () => {
    const agents = store();
    await agents.prepare(place(), brief);
    await agents.write(place(), module, manifest);
    const first = await agents.seal(place());
    await agents.register(place(), registrationOf(first.id));
    await agents.write(place(), new Map([['checks/entry-shown.mjs', 'broken']]), manifest);
    await agents.seal(place());
    const current = await agents.current(place());
    expect(current?.id).toBe(first.id);
    const opened = await agents.open(place(), current!);
    expect(await readFile(path.join(opened.folder, 'checks/entry-shown.mjs'), 'utf8')).toBe(
        module.get('checks/entry-shown.mjs')
    );
});
it('QA-AGENT-22 refuses a registered version whose files were changed by hand', async () => {
    const agents = store();
    await agents.prepare(place(), brief);
    await agents.write(place(), module, manifest);
    const { id, folder } = await agents.seal(place());
    await writeFile(path.join(folder, 'checks/entry-shown.mjs'), 'changed');
    await expect(agents.open(place(), registrationOf(id))).rejects.toThrow('files changed');
    // The draft is still right, so that sealing it again repairs the version.
    await agents.seal(place());
    await expect(agents.open(place(), registrationOf(id))).resolves.toMatchObject({ id });
});
it('QA-AGENT-14 takes nothing but modules and the manifest from a draft', async () => {
    const agents = store();
    const { draft } = await agents.prepare(place(), brief);
    await writeFile(path.join(draft, 'package.json'), '{}');
    await expect(agents.seal(place())).rejects.toThrow('Agent draft invalid');
});
it('QA-AGENT-19 sets a module aside instead of deleting it', async () => {
    const agents = store();
    const { root } = await agents.prepare(place(), brief);
    await agents.write(place(), module, manifest);
    await agents.reject(place(), ['checks/entry-shown.mjs', 'checks/none.mjs']);
    const left = await agents.read(place());
    expect(left.size).toBe(1);
    expect(await readdir(path.join(root, 'rejected/checks'))).toEqual(['entry-shown.mjs']);
});

it('QA-AGENT-09 writes the report beside the agent and where other runs are kept', async () => {
    const mirror = path.join(base, 'data');
    const agents = store({ mirror });
    const { root } = await agents.prepare(place(), brief);
    const files = await agents.publish(place(), report);
    expect(files).toEqual(
        ['report.json', 'report.md'].map((name) => path.join(mirror, 'qa/qa-agent-1', name))
    );
    const own = await readFile(path.join(root, 'runs/qa-agent-1/report.json'), 'utf8');
    expect(JSON.parse(own)).toEqual(report);
    expect(await readFile(files[0]!, 'utf8')).toBe(own);
});
it('QA-AGENT-09 writes no copy of a report into the project', async () => {
    const before = await everything(project);
    const inside = store({ mirror: path.join(project, '.ade') });
    await inside.prepare(place(), brief);
    const [written] = await inside.publish(place(), report);
    expect(written).toMatch(/home\/.*\/runs\//u);
    const mirror = path.join(base, 'data');
    await mkdir(mirror);
    await symlink(path.join(project, 'src'), path.join(mirror, 'qa'));
    await store({ mirror }).publish(place(), report);
    expect(await everything(project)).toEqual(before);
});

/** What version 0.6.0 has left in the folder that it used for all agents. */
async function unfinished(agents: AgentFiles): Promise<string | undefined> {
    const draft = await agents.read(place());
    return draft.get('checks/unfinished.mjs');
}
async function currentId(agents: AgentFiles): Promise<string | undefined> {
    const current = await agents.current(place());
    return current?.id;
}
async function registeredBefore(before: string) {
    const agents = store({ home: before });
    await agents.prepare(place(), brief);
    await agents.write(place(), module, manifest);
    const { id } = await agents.seal(place());
    await agents.register(place(), registrationOf(id));
    await agents.write(place(), new Map([['checks/unfinished.mjs', 'later']]), manifest);
    return id;
}
it('ADE-PROJECT-11 takes over what an earlier version has registered and leaves it there', async () => {
    const before = path.join(base, 'before');
    const id = await registeredBefore(before);
    const old = await everything(before);
    const agents = store({ before });
    expect(await agents.inherit(place())).toEqual({ taken: true, left: null });
    const current = await agents.current(place());
    expect(current?.id).toBe(id);
    await expect(agents.open(place(), current!)).resolves.toMatchObject({ id });
    const draft = await agents.read(place());
    expect(draft.get('checks/unfinished.mjs')).toBe('later');
    expect(await everything(before)).toEqual(old);
    // From now on the two go their own ways.
    await agents.write(place(), new Map([['checks/unfinished.mjs', 'done']]), manifest);
    expect(await agents.inherit(place())).toEqual({ taken: false, left: null });
    expect(await unfinished(agents)).toBe('done');
});
it('ADE-PROJECT-11 does not take over a version whose files were changed', async () => {
    const before = path.join(base, 'before');
    const id = await registeredBefore(before);
    const { root } = await store({ home: before }).locate(place());
    await writeFile(path.join(root, 'versions', id, 'checks/entry-shown.mjs'), 'changed');
    const agents = store({ before });
    expect(await agents.inherit(place())).toEqual({ taken: true, left: root });
    expect(await agents.current(place())).toBeUndefined();
    const draft = await agents.read(place());
    expect(draft.size).toBe(3);
});
it('ADE-PROJECT-11 names the older folder when something in it is not in use', async () => {
    const before = path.join(base, 'before');
    const id = await registeredBefore(before);
    const older = store({ home: before });
    const { root } = await older.locate(place());
    await writeFile(path.join(root, 'draft/notes.md'), 'x');
    const agents = store({ before });
    // The draft holds a file that no check may have. The registered checks do not suffer from that.
    expect(await agents.inherit(place())).toEqual({ taken: true, left: root });
    expect(await currentId(agents)).toBe(id);
    expect(await agents.inherit(place())).toEqual({ taken: false, left: null });
    // The project went back to the older version and registered other checks there.
    await rm(path.join(root, 'draft/notes.md'));
    const later = await older.seal(place());
    const registration = registrationOf(later.id);
    const registeredAt = registration.registeredAt + 1;
    await older.register(place(), { ...registration, registeredAt });
    expect(await agents.inherit(place())).toEqual({ taken: false, left: root });
    expect(await currentId(agents)).toBe(id);
});
it('ADE-PROJECT-12 sets a draft aside with everything in it', async () => {
    const agents = store();
    const { draft } = await agents.prepare(place(), brief);
    await writeFile(path.join(draft, 'notes.md'), 'mine');
    expect(await agents.draft(place())).toBe('unreadable');
    const kept = await agents.setAside(place());
    expect(await readFile(path.join(kept, 'notes.md'), 'utf8')).toBe('mine');
    expect(await agents.draft(place())).toBeUndefined();
});
it('ADE-PROJECT-11 creates nothing when there is nothing to take over', async () => {
    const agents = store({ before: path.join(base, 'before') });
    expect(await agents.inherit(place())).toEqual({ taken: false, left: null });
    await expect(readdir(home)).rejects.toThrow('ENOENT');
});
it('ADE-PROJECT-11 refuses data of a newer version', async () => {
    const agents = store();
    const { root } = await agents.prepare(place(), brief);
    await writeFile(path.join(root, 'origin.json'), '{"version":2}');
    await expect(agents.origin(place())).rejects.toThrow('Project data is newer');
});
it('ADE-PROJECT-12 knows a manifest again after a formatter has changed it', () => {
    const files = new Map([...module, ['agent.json', JSON.stringify(manifest)]]);
    const other = new Map([...files, ['agent.json', JSON.stringify(manifest, null, 2) + '\r\n']]);
    expect(store().identify(other)).toBe(store().identify(files));
});
it('ADE-PROJECT-13 imports the registered checks of an agent folder, not its draft', async () => {
    const before = path.join(base, 'before');
    await registeredBefore(before);
    const { root } = await store({ home: before }).locate(place());
    const files = await new ProjectOriginals().readAgent(root);
    expect([...files.keys()]).toEqual(['agent.json', 'checks/entry-shown.mjs']);
});
