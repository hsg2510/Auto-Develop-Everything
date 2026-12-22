import { describe, expect, it } from 'vitest';
import type { Comparison, ReportView } from '@ade/contracts';
import { Lab, type FakeProcess } from './support/lab.js';

const LATER = 'left-for-later';
const names = ({ features }: ReportView) => features.map(({ name }) => name).toSorted();
const run = async (process: FakeProcess, request: Parameters<FakeProcess['explore']>[0] = {}) =>
    process.view(await process.explore(request));
function changes({ items }: Comparison): Readonly<Record<string, string>> {
    return Object.fromEntries(items.map(({ name, status }) => [name, status]));
}
const compare = (process: FakeProcess, base: ReportView, head: ReportView) =>
    process.browser.compare(head.serviceId, head.runId, base.runId);

describe('two runs of a service', () => {
    it('are the same when the service is the same', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const [base, head] = [await run(process), await run(process)];
        const result = compare(process, base, head);
        expect(new Set(Object.values(changes(result)))).toEqual(new Set(['Unchanged']));
        expect(result.limitations).toEqual([]);
        expect(result.roles).toMatchObject([
            { role: 'guest', explored: 'both', base: 0, head: 0 },
            { role: 'member', explored: 'both', base: 0, head: 0 },
        ]);
    });
    it('show what was added, renamed, changed or not seen again', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        lab.site.topics = 1;
        lab.site.removed.add('Show map');
        lab.site.renamed.set('Items', 'Stock');
        lab.site.hours = 'page';
        const result = compare(process, base, await run(process));
        expect(changes(result)).toMatchObject({
            'Show topic A': 'Added',
            'Show map': 'NotObserved',
            'Show hours': 'Modified',
            Stock: 'Modified',
            Help: 'Unchanged',
        });
        const [renamed, moved, gone] = ['Stock', 'Show hours', 'Show map'].map((name) =>
            result.items.find((item) => item.name === name)
        );
        expect(renamed?.aspects).toEqual([{ kind: 'name', before: ['Items'], after: ['Stock'] }]);
        expect(moved?.aspects).toMatchObject([{ kind: 'outcome' }]);
        // The page was opened again. That still does not prove a removal.
        expect(gone?.reasons).toEqual(['page-visited']);
    });
    it('tell the roles apart in which a feature was seen', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        lab.site.privateItems = true;
        const result = compare(process, base, await run(process));
        const create = result.items.find(({ name }) => name === 'Create item');
        expect(create?.roles).toEqual(
            expect.arrayContaining([
                { role: 'guest', seen: 'base' },
                { role: 'member', seen: 'both' },
            ])
        );
        expect(result.roles.find(({ role }) => role === 'guest')?.base).toBeGreaterThan(0);
    });
    it('say why a feature is missing when a role was not explored', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        const login = { role: 'member', account: 'primary', policy: 'never' } as const;
        const result = compare(process, base, await run(process, { login }));
        const shifts = result.items.find(({ name }) => name === 'Show shifts');
        expect(shifts).toMatchObject({ status: 'NotObserved' });
        expect(shifts?.reasons).toContain('role-not-explored');
        expect(result.limitations).toContain('roles-differ');
    });
    it('recognise a feature that comes back', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const first = await run(process);
        lab.site.removed.add('Show map');
        const base = await run(process);
        lab.site.removed.clear();
        const result = compare(process, base, await run(process));
        expect(result.items.find(({ name }) => name === 'Show map')).toMatchObject({
            status: 'Reappeared',
            earlierRunId: first.runId,
        });
    });
    it('are not compared when they looked at different environments', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        const other = { environment: 'staging', isolated: false, allow: [] } as const;
        const result = compare(process, base, await run(process, other));
        expect(result).toMatchObject({ blockers: ['environment'], items: [] });
        const alone = await run(process, { ...other, environment: 'production' });
        // Only a run with the same target is chosen by itself.
        expect(() => process.browser.compare('shop', alone.runId)).toThrow('No earlier run');
    });
});

describe('an incremental run', () => {
    it('needs far fewer actions and still sees every feature', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        const head = await run(process, { since: 'latest' });
        expect(names(head)).toEqual(names(base));
        expect(head.attempts.length).toBeLessThan(base.attempts.length / 2);
        expect(head.autonomy?.baseline).toEqual({ runId: base.runId, revision: base.revision });
        expect(head.pending.some(({ reason }) => reason === LATER)).toBe(true);
        const statuses = new Set(Object.values(changes(compare(process, base, head))));
        // What it did not repeat stays open. Nothing is reported as changed.
        expect(statuses).toEqual(new Set(['Unchanged', 'Unconfirmed']));
        expect(lab.site.remaining).toEqual([]);
    });
    it('explores a screen in full once it shows something new', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        lab.site.topics = 2;
        const head = await run(process, { since: base.runId });
        const result = compare(process, base, head);
        expect(changes(result)).toMatchObject({
            'Show topic A': 'Added',
            'Show topic B': 'Added',
            'Show map': 'Unchanged',
            'Show hours': 'Unchanged',
        });
    });
    it('confirms over several runs what each of them repeated only in part', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const first = await run(process);
        const second = await run(process, { since: 'latest' });
        const third = await run(process, { since: 'latest' });
        expect(third.autonomy?.baseline?.runId).toBe(second.runId);
        expect(third.attempts.length).toBeLessThan(first.attempts.length / 2);
        const head = await run(process);
        // The full run used everything. The first one still knows what that should do.
        const states = Object.values(changes(compare(process, third, head)));
        expect(new Set(states)).toEqual(new Set(['Unchanged']));
    });
    it('finds the same rest after an interruption', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        const base = await run(process);
        let count = 0;
        const doomed: FakeProcess = lab.process({
            probe: (boundary) => {
                if (boundary === 'reserved' && ++count === 6) doomed.kill();
            },
        });
        await expect(doomed.explore({ since: base.runId })).rejects.toThrow('Killed');
        const later = lab.process();
        const [open] = later.browser.list();
        expect(open).toMatchObject({ status: 'Interrupted', baselineRunId: base.runId });
        const head = later.view(await later.resume({ runId: open?.runId ?? '' }));
        expect(names(head)).toEqual(names(base));
        expect(head.attempts.length).toBeLessThan(base.attempts.length / 2);
        expect(head.pending.some(({ reason }) => reason === LATER)).toBe(true);
        expect(lab.site.remaining).toEqual([]);
    });
    it('creates the data that a new feature waits for', async () => {
        await using lab = await Lab.create();
        lab.site.report = true;
        lab.site.removed.add('Open report');
        const process = lab.process();
        const base = await run(process);
        lab.site.removed.clear();
        const head = await run(process, { since: base.runId });
        expect(changes(compare(process, base, head))).toMatchObject({ 'Open report': 'Added' });
        const opened = head.features.find(({ name }) => name === 'Open report');
        expect(opened?.levels).toContain('Executed');
        // The user is not asked for data that the run can create itself.
        expect(head.autonomy?.interventions).toEqual([]);
        expect(lab.site.remaining).toEqual([]);
    });
    it('refuses a base that cannot be compared', async () => {
        await using lab = await Lab.create();
        const process = lab.process();
        await expect(process.explore({ since: 'latest' })).rejects.toThrow('No earlier run');
        await expect(process.explore({ since: 'run-none' })).rejects.toThrow('Run not found');
        const base = await run(process);
        await expect(process.explore({ since: base.runId, role: 'visitor' })).rejects.toThrow(
            'Baseline does not match'
        );
        let count = 0;
        const paused = lab.process({
            probe: (boundary) => {
                if (boundary !== 'reserved' || ++count !== 5) return;
                const [open] = process.browser.list();
                void process.stop(open?.runId ?? '', 'pause');
            },
        });
        const { runId } = await paused.explore();
        await expect(process.explore({ since: runId })).rejects.toThrow('Baseline is not finished');
        expect(process.browser.list()).toHaveLength(2);
    });
});
