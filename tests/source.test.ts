import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    catalogSchema,
    reportSchema,
    type ReportView,
    type SourceCatalog,
    type SourceFact,
} from '@ade/contracts';
import { Lab, type FakeProcess, type ProcessOptions } from './support/lab.js';

const place = { file: 'src/help.tsx', line: 4, symbol: 'Help' };
const nothing = { needs: [], linked: true };
const plain = { region: [], shown: [], enabled: [], opens: null, calls: [], rules: [] };
const facts: readonly SourceFact[] = [
    { ...nothing, id: 'r-help', kind: 'route', path: '/help', place },
    { ...nothing, id: 'r-items', kind: 'route', path: '/items', place },
    { ...nothing, id: 'r-admin', kind: 'route', path: '/admin', place, linked: false },
    {
        ...plain,
        id: 'c-hours',
        kind: 'control',
        role: 'button',
        name: 'Show hours',
        pages: ['/help'],
        place,
    },
    {
        ...plain,
        id: 'c-name',
        kind: 'control',
        role: 'textbox',
        name: 'Item name',
        pages: ['/items'],
        rules: ['maxlength=20'],
        place,
    },
    {
        ...plain,
        id: 'c-purge',
        kind: 'control',
        role: 'button',
        name: 'Purge everything',
        pages: ['/admin'],
        place,
    },
];
const catalog: SourceCatalog = catalogSchema.parse({
    version: 1,
    analyzer: 'test',
    project: 'shop',
    revision: 'a'.repeat(40),
    dirty: false,
    build: { revision: null, relation: 'unknown' },
    analyzedAt: 1,
    files: { read: 1, skipped: 0, unsupported: 0 },
    warnings: [],
    facts,
    changes: [],
});
const analyzed: ProcessOptions = { analyzer: { analyze: () => Promise.resolve(catalog) } };
const folder = '/private/projects/shop';
const source = { path: folder };
const reading = {
    allow: [],
    login: { role: 'member', account: 'primary', policy: 'never' },
} as const;

const view = async (process: FakeProcess, request: Parameters<FakeProcess['explore']>[0]) => {
    const { serviceId, runId } = await process.explore(request);
    return process.agent.view(serviceId, runId);
};
/** What a run decided, without its random identity. */
const decisions = ({ attempts, autonomy }: ReportView) => ({
    attempts: attempts.map(({ kind, actionId, from, status }) => [kind, actionId, from, status]),
    plans: autonomy?.plans.map(({ goal, origin, status }) => [goal, origin, status]),
});
function evidenceOf({ evidence }: ReportView) {
    return evidence.filter(({ kind }) => kind === 'source');
}

describe('a run without a project', () => {
    it('neither reads one nor mentions it', async () => {
        await using lab = await Lab.create();
        // The analyzer of this process refuses every call.
        const found = await view(lab.process(), reading);
        expect(found.autonomy?.status).toBe('Finished');
        expect(found).not.toHaveProperty('source');
        expect(evidenceOf(found)).toEqual([]);
    });
    it('decides the same as one whose project suggests nothing', async () => {
        const seen: ReturnType<typeof decisions>[] = [];
        for (const request of [reading, { ...reading, source }]) {
            await using lab = await Lab.create();
            seen.push(decisions(await view(lab.process(analyzed), request)));
        }
        expect(seen[0]?.attempts.length).toBeGreaterThan(5);
        expect(seen[1]).toEqual(seen[0]);
    });
});

describe('a run with a project', () => {
    it('puts the code next to what the browser saw', async () => {
        await using lab = await Lab.create();
        const found = await view(lab.process(analyzed), { ...reading, source });
        const [evidence] = evidenceOf(found);
        expect(evidence).toMatchObject({ collector: 'source-v1', masked: true });
        expect(evidence?.path).toMatch(/\.json$/u);
        const { source: read, features } = reportSchema.parse(found);
        const name = (id: string) => features.find((feature) => feature.id === id)?.name;
        expect(read?.evidenceId).toBe(evidence?.id);
        expect(
            read?.links.map(({ featureId, factId }) => [name(featureId), factId])
        ).toContainEqual(['Show hours', 'c-hours']);
        expect(read?.conflicts).toMatchObject([
            { kind: 'rule', factId: 'c-name', source: 'maxlength=20', observed: 'maxlength=40' },
        ]);
    });
    it('names a hidden page but never opens it', async () => {
        await using lab = await Lab.create();
        const found = await view(lab.process(analyzed), { ...reading, source });
        expect(found.source?.candidates.map(({ factId, reason }) => [factId, reason])).toEqual([
            ['r-admin', 'hidden'],
            ['c-purge', 'hidden'],
        ]);
        expect(JSON.stringify([found.states, found.attempts, found.pending])).not.toContain(
            'admin'
        );
        expect(found.features.map(({ name }) => name)).not.toContain('Purge everything');
    });
    it('keeps where the project lies to itself', async () => {
        await using lab = await Lab.create();
        const receipt = await lab.process(analyzed).explore({ ...reading, source });
        const database = path.join(lab.root, 'ade.sqlite');
        const texts = [database, database + '-wal', ...receipt.files].map(async (file) =>
            readFile(file, 'latin1').catch(() => '')
        );
        const read = await Promise.all(texts);
        const text = read.join('\n');
        expect(text).toContain('Show hours');
        expect(text).not.toContain(folder);
    });
    it('does not start when the project cannot be read', async () => {
        await using lab = await Lab.create();
        const process = lab.process({
            analyzer: { analyze: () => Promise.reject(new Error('Source folder not found')) },
        });
        await expect(process.explore({ source })).rejects.toThrow('Source folder not found');
        expect(process.agent.list()).toEqual([]);
    });
});

/** The first process dies after a few steps. The next one has no access to the project. */
async function interrupt(lab: Lab): Promise<{ second: FakeProcess; runId: string }> {
    let commits = 0;
    const first: FakeProcess = lab.process({
        ...analyzed,
        probe: (at) => {
            if (at === 'committed' && ++commits === 4) first.kill();
        },
    });
    await expect(first.explore({ ...reading, source })).rejects.toThrow();
    const second = lab.process();
    const [run] = second.agent.list();
    expect(run?.status).toBe('Interrupted');
    return { second, runId: run?.runId ?? '' };
}

describe('resuming', () => {
    it('uses what was read when the run was started', async () => {
        await using lab = await Lab.create();
        const { second, runId } = await interrupt(lab);
        const { serviceId } = await second.resume({ runId });
        const found = await second.agent.view(serviceId, runId);
        expect(found.autonomy?.status).toBe('Finished');
        expect(found.source?.catalog).toEqual(catalog);
        expect(evidenceOf(found)).toHaveLength(1);
    });
    it('goes on without it when the file is gone', async () => {
        await using lab = await Lab.create();
        const { second, runId } = await interrupt(lab);
        const [stored] = evidenceOf(second.view({ serviceId: 'shop', runId }));
        await rm(path.join(lab.root, 'shop', runId, stored?.path ?? ''));
        const { serviceId } = await second.resume({ runId });
        const found = await second.agent.view(serviceId, runId);
        expect(found.autonomy?.status).toBe('Finished');
        expect(found.diagnostics).toContain('source-unavailable');
        expect(found).not.toHaveProperty('source');
    });
});
