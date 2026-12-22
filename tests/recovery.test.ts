import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ReportView } from '@ade/contracts';
import { Lab, type FakeProcess } from './support/lab.js';

const human = [
    { name: 'Spring poster', owner: 'human', done: false },
    { name: 'Guest list', owner: 'human', done: false },
];
const names = (view: ReportView) => view.features.map(({ name }) => name).toSorted();
const everything = ['Create item', 'Delete', 'Desk', 'Help', 'Items', 'Show hours', 'Show map'];

/** What must hold at the end, however often the run was interrupted. */
function sound({ site }: Lab, view: ReportView): void {
    expect(site.created, 'a record was created twice').toHaveLength(new Set(site.created).size);
    expect(site.human).toEqual(human);
    expect(view.run.used).toBe(view.attempts.length);
    expect(view.run.used).toBeLessThanOrEqual(view.run.limits.maxActions);
    const open = view.attempts.filter(({ status }) => /^(?:Reserved|Dispatching)$/u.test(status));
    expect(open).toEqual([]);
}
/** A killed process cannot announce its run, so the next one finds it in the database. */
function interrupted({ root }: Lab, { store }: FakeProcess): string {
    const db = new DatabaseSync(path.join(root, 'ade.sqlite'), { readOnly: true });
    try {
        const id = db.prepare('SELECT id FROM run').get()?.['id'];
        if (typeof id !== 'string') throw new Error('No run');
        expect(store.locate(id).status).toBe('Running');
        return id;
    } finally {
        db.close();
    }
}
/** Dies at the given probe call and lets a second process finish. Undefined past the end. */
async function crashAt(
    lab: Lab,
    call: number
): Promise<{ at: string; view: ReportView } | undefined> {
    let count = 0;
    let at: string | undefined;
    const first: FakeProcess = lab.process({
        probe: (boundary, attempt) => {
            count++;
            if (count !== call) return;
            at = [call, boundary, attempt?.kind, attempt?.effect].join(' ');
            first.kill();
        },
    });
    const outcome = await first.explore().catch((error: unknown) => error);
    if (at === undefined) return;
    expect(outcome).toBeInstanceOf(Error);
    const second = lab.process();
    const receipt = await second.resume({ runId: interrupted(lab, second) });
    return { at, view: second.view(receipt) };
}

it('signs in, creates, uses and removes its own data without an interruption', async () => {
    await using lab = await Lab.create();
    const process = lab.process();
    const view = process.view(await process.explore());
    sound(lab, view);
    expect(names(view)).toEqual(expect.arrayContaining([...everything, 'Show shifts']));
    expect(lab.site.created).toHaveLength(1);
    expect(lab.site.remaining).toEqual([]);
    expect(lab.site.log.map((entry) => entry.split(' ')[0])).toEqual([
        'create',
        'update',
        'delete',
    ]);
    expect(view.autonomy?.resources.map(({ cleanup }) => cleanup.status)).toEqual(['Cleaned']);
});

// ADE_CRASH_STRIDE=1 dies at every single storage boundary of the run.
const stride = Number(process.env['ADE_CRASH_STRIDE'] ?? 60);
const lanes = 4;
describe.concurrent('a run that is killed at any storage boundary', () => {
    it.each(Array.from({ length: lanes }, (_, lane) => lane))(
        'continues without repeating a change, lane %i',
        async (lane) => {
            for (let call = 2 + lane * stride; call < 5000; call += lanes * stride) {
                await using lab = await Lab.create();
                const result = await crashAt(lab, call);
                if (!result) return;
                const { at, view } = result;
                sound(lab, view);
                expect(names(view), at).toEqual(expect.arrayContaining(everything));
                expect(lab.site.created, at).toHaveLength(1);
                expect(lab.site.remaining, at).toEqual([]);
                expect(view.autonomy?.unresolvedWrites, at).toEqual([]);
                expect(view.autonomy?.recoveries, at).toHaveLength(1);
            }
        },
        600_000
    );
});
