import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentDraft, Registration, Violation } from '@ade/contracts';
import { projectTests } from './view.js';
import { itemsIn, specOf, TOKEN, watching, World, type Behaviour } from './testing/world.js';

let world: World;
const shown = watching('entry-shown', ['TODO-01']);
beforeEach(() => {
    world = new World();
});
function judging(judge: Behaviour['judge']): Behaviour {
    return { ...shown, judge };
}
const lost: Violation = { criterion: 'TODO-01', expected: 'Milk', actual: 'nothing' };
function said({ problems }: { readonly problems: readonly { message: string }[] }): string {
    return problems.map(({ message }) => message).join('\n');
}
async function registered(...checks: readonly Behaviour[]): Promise<Registration> {
    world.draft(...(checks.length > 0 ? checks : [shown]));
    const receipt = await world.validate();
    expect(receipt.problems).toEqual([]);
    world.visits.length = 0;
    return world.store.registration!;
}
function change(expected: string): void {
    const [todo] = world.specs;
    const criteria = todo!.criteria.map((item) => ({ ...item, expected: [expected] }));
    world.specs = [{ ...todo!, criteria }, ...world.specs.slice(1)];
}
function recode(): void {
    world.specs = world.specs.map((spec) => ({ ...spec, codeDigest: 'e'.repeat(24) }));
}

describe('validating a draft', () => {
    it('QA-AGENT-03 registers nothing without evidence from the document', async () => {
        const evidence = [{ criterion: 'TODO-01', quote: 'Sorted by date' }];
        world.draft(watching('entry-shown', ['TODO-01'], { evidence }));
        const receipt = await world.validate();
        expect(said(receipt)).toMatch(/TODO-01.*찾지 못했습니다: Sorted by date/u);
        expect(receipt.registered).toBeNull();
        expect(world.visits).toEqual([]);
    });
    it('QA-AGENT-03 registers nothing when there is no check at all', async () => {
        world.draft();
        const receipt = await world.validate();
        expect(said(receipt)).toMatch(/검사가 없습니다/u);
        expect(world.store.registration).toBeUndefined();
    });
    let calls = 0;
    it.each([
        ['misses a wrong example', () => [], /틀린 예시에서 TODO-01 위반을 찾지 못했습니다: no/u],
        ['refuses a right example', () => [lost], /정상 예시를 거부했습니다: shown/u],
        [
            'passes when nothing was seen',
            (seen: Parameters<Behaviour['judge']>[0]) => (itemsIn(seen)[0] === 'x' ? [lost] : []),
            /아무것도 보지 않아도 통과합니다/u,
        ],
        ['changes its mind', () => (calls++ % 2 === 0 ? [] : [lost]), /일정하지 않습니다/u],
    ])('QA-AGENT-04 refuses a judgement that %s', async (_name, judge, expected) => {
        world.draft(judging(judge));
        const receipt = await world.validate();
        expect(said(receipt)).toMatch(expected);
        expect(world.store.registration).toBeUndefined();
        expect(world.visits).toEqual([]);
    });
    it('QA-AGENT-05 registers a check that passes and notices the defect', async () => {
        world.draft(shown);
        const receipt = await world.validate();
        expect(receipt).toMatchObject({ problems: [], proven: ['entry-shown'], disputed: [] });
        expect(receipt.registered).toBe(world.store.registration?.id);
    });
    it('QA-AGENT-05 refuses a check that misses a defect in the running service', async () => {
        const blind: Behaviour = {
            ...shown,
            observe: async (hands) => {
                await hands.use({ kind: 'see', query: { css: 'li', atLeast: 0 } });
                await hands.use({ kind: 'page' });
                return { items: ['Milk'] };
            },
        };
        world.draft(blind);
        const receipt = await world.validate();
        expect(said(receipt)).toMatch(/결함 ‘hidden TODO-01’을 놓쳤습니다/u);
        expect(world.store.registration).toBeUndefined();
    });
    it.each([
        ['changes nothing', { breakable: false }, /바꾸지 못했습니다/u],
        ['only stops the check', { crashes: true }, /검출로 세지 않습니다/u],
    ])('QA-AGENT-05 refuses a defect that %s', async (_name, patch, expected) => {
        Object.assign(world, patch);
        world.draft(shown);
        expect(said(await world.validate())).toMatch(expected);
        expect(world.store.registration).toBeUndefined();
    });
    it('QA-AGENT-05 refuses a check that has looked at nothing', async () => {
        world.draft({ ...shown, observe: () => Promise.resolve({ items: ['Milk'] }) });
        expect(said(await world.validate())).toMatch(/아무것도 관찰하지 않았습니다/u);
    });
    it('QA-AGENT-06 registers a check of a broken service only with a reason', async () => {
        world.shows = () => ['Bread'];
        world.draft(shown);
        expect(said(await world.validate())).toMatch(/무엇이 틀렸는지/u);
        expect(world.store.registration).toBeUndefined();
        const defects = [{ check: 'entry-shown', reason: 'The service loses entries' }];
        world.store.manifest = { ...world.store.manifest, defects };
        expect(await world.validate()).toMatchObject({ problems: [], disputed: ['entry-shown'] });
        expect(await world.run()).toMatchObject({ verdict: 'failed' });
    });
    it('QA-AGENT-07 keeps the version in use when a new one is refused', async () => {
        const before = await registered();
        world.store.draft.set(
            'checks/entry-shown.mjs',
            world.module(
                judging(() => []),
                '2'
            )
        );
        expect(await world.validate()).toMatchObject({ registered: null });
        expect(world.store.registration).toBe(before);
        expect(world.store.draft.get('checks/entry-shown.mjs')).toMatch(/2$/u);
        expect(await world.run()).toMatchObject({ verdict: 'passed' });
    });
    it('QA-AGENT-08 refuses to lose a criterion unless a reason is given', async () => {
        world.specs = [specOf('TODO', ['TODO-01', 'TODO-02'])];
        const other = watching('entry-kept', ['TODO-02']);
        const before = await registered(shown, other);
        world.draft(shown);
        expect(said(await world.validate())).toMatch(/빠집니다: TODO-02/u);
        expect(world.store.registration).toBe(before);
        const excluded = [{ id: 'TODO-02', reason: 'Checked by hand' }];
        world.store.manifest = { ...world.store.manifest, excluded };
        expect(await world.validate()).toMatchObject({ problems: [] });
    });
});

it('QA-CHECK-12 admits only complete regression IDs in fresh E2E titles', async () => {
    const title = 'BUG-00000001 BUG-00000001 (BUG-AABBCCDD) BUG-00000001A X-BUG-AABBCCCC TODO-02';
    const current = await registered(watching('entry-shown', ['TODO-01'], { title }));
    const read = () =>
        projectTests(
            '/app',
            {
                specs: world.specs,
                tests: [],
                problems: [],
                warnings: [],
                bugs: [],
                ledger: { version: 1, entries: [] },
            },
            current,
            {
                read: () =>
                    Promise.resolve([...world.files].map(([file, item]) => ({ file, ...item }))),
                tests: () => Promise.resolve([]),
                facts: () => Promise.resolve([]),
            }
        );
    expect(await read()).toMatchObject([
        { level: 'e2e', ids: ['TODO-01', 'BUG-00000001', 'BUG-AABBCCDD'] },
    ]);
    recode();
    expect(await read()).toEqual([]);
});

describe('running the registered checks', () => {
    it('QA-AGENT-09 QA-AGENT-10 passes without an author when everything is confirmed', async () => {
        await registered();
        const report = await world.run();
        expect(report).toMatchObject({ verdict: 'passed', outcomes: [{ result: 'passed' }] });
        expect(world.tasks).toEqual([]);
    });
    it('QA-AGENT-10 fails for a violation that shows twice', async () => {
        await registered();
        world.shows = () => ['Bread'];
        const report = await world.run();
        expect(report.verdict).toBe('failed');
        expect(report.outcomes[0]).toMatchObject({
            result: 'failed',
            violations: [{ criterion: 'TODO-01', actual: '["Bread"]' }],
            capture: 'entry-shown.png',
        });
        expect(world.visits).toHaveLength(2);
    });
    it('QA-AGENT-10 is incomplete while nobody watches a criterion', async () => {
        await registered();
        world.specs = [specOf('TODO', ['TODO-01', 'TODO-02'])];
        const report = await world.run();
        expect(report.verdict).toBe('incomplete');
        expect(report.coverage.uncovered).toEqual(['TODO-02']);
    });
    it('QA-AGENT-10 is incomplete when a check could not be carried out', async () => {
        await registered();
        world.behaviours.set(world.store.draft.get('checks/entry-shown.mjs')!, {
            ...shown,
            observe: () => Promise.reject(new Error('target-missing')),
        });
        const report = await world.run();
        expect(report).toMatchObject({ verdict: 'incomplete', outcomes: [{ result: 'blocked' }] });
    });
    it('QA-AGENT-10 does not run without a registered agent or with a misspelled ID', async () => {
        await expect(world.run()).rejects.toThrow('QA agent missing');
        await registered();
        await expect(world.run({ only: ['TODO-1'] })).rejects.toThrow('Unknown QA subject');
    });
    it('QA-AGENT-11 proves a check again after the code has changed', async () => {
        const before = await registered();
        recode();
        const report = await world.run();
        expect(report).toMatchObject({ verdict: 'passed', outcomes: [{ renewed: true }] });
        expect(world.store.registration).not.toEqual(before);
        const again = await world.run();
        expect(again).toMatchObject({ verdict: 'passed', outcomes: [{ renewed: false }] });
    });
    it('QA-AGENT-11 does not count a check that has become blind', async () => {
        const before = await registered();
        recode();
        world.breakable = false;
        const report = await world.run();
        expect(report).toMatchObject({
            verdict: 'incomplete',
            outcomes: [{ result: 'unverified' }],
        });
        expect(world.store.registration).toBe(before);
    });
    it('QA-AGENT-11 reports a violation in changed code', async () => {
        await registered();
        recode();
        world.shows = () => [];
        expect(await world.run()).toMatchObject({ verdict: 'failed' });
    });
    it('QA-AGENT-12 leaves out only the check whose document has changed', async () => {
        world.specs = [specOf('TODO', ['TODO-01']), specOf('DONE', ['DONE-01'])];
        await registered(shown, watching('done-shown', ['DONE-01']));
        change('The entry is on top');
        const report = await world.run();
        expect(report.verdict).toBe('incomplete');
        expect(report.outcomes.map(({ check, result }) => [check, result])).toEqual([
            ['entry-shown', 'stale'],
            ['done-shown', 'passed'],
        ]);
        expect(report.outcomes[0]?.reason).toMatch(/TODO-01/u);
    });
    it('QA-AGENT-12 does not renew an untouched check of a changed document', async () => {
        const before = await registered();
        // The sentence that the check quotes is still there. Only a new one was added.
        const [todo] = world.specs;
        const criteria = todo!.criteria.map((item) => ({
            ...item,
            expected: [...item.expected, 'It has a date'],
        }));
        world.specs = [{ ...todo!, criteria }];
        const receipt = await world.validate();
        expect(said(receipt)).toMatch(/명세가 바뀌었는데 검사가 그대로입니다: TODO-01/u);
        expect(world.store.registration).toBe(before);
    });
    it('QA-AGENT-13 does not call a violation a defect when it shows only once', async () => {
        await registered();
        world.shows = (visit) => (visit === 1 ? [] : ['Milk']);
        const report = await world.run();
        expect(report).toMatchObject({
            verdict: 'incomplete',
            outcomes: [{ result: 'unverified' }],
        });
        expect(report.outcomes[0]?.reason).toMatch(/일정하지 않습니다/u);
    });
    it('QA-AGENT-17 hands the token to the browser and to nobody else', async () => {
        await registered();
        const report = await world.run();
        expect(world.visits.every(({ entry }) => entry.includes(TOKEN))).toBe(true);
        expect(world.visits.some(({ path }) => path.includes(TOKEN))).toBe(false);
        const { registration, versions, briefs } = world.store;
        const kept = [report, registration, [...versions], briefs, world.events];
        expect(JSON.stringify(kept)).not.toContain(TOKEN);
    });
    it('QA-AGENT-18 opens no browser for another computer that nobody has confirmed', async () => {
        await registered();
        const url = 'https://shop.example.com/';
        const visit = world.visit({ url });
        await expect(world.run({ url })).rejects.toThrow();
        await expect(world.workshop.validate(visit)).rejects.toThrow();
        await expect(world.workshop.write(visit)).rejects.toThrow();
        recode();
        await expect(world.workshop.sync(visit)).rejects.toThrow();
        expect(world.visits).toEqual([]);
        expect(world.tasks).toEqual([]);
    });
});

const answer = (
    behaviours: readonly Behaviour[],
    patch: Partial<AgentDraft> = {},
    version = '1'
): AgentDraft => ({
    files: behaviours.map((item) => ({
        path: `checks/${item.card.id}.mjs`,
        content: world.module(item, version),
    })),
    excluded: [],
    defects: [],
    ...patch,
});
const write = () => world.workshop.write(world.visit());

describe('letting an author write', () => {
    it('QA-AGENT-19 hands the reasons back until the check holds', async () => {
        world.answers = [() => answer([judging(() => [])]), () => answer([shown], {}, '2')];
        const receipt = await write();
        expect(receipt).toMatchObject({ problems: [], proven: ['entry-shown'] });
        expect(world.tasks).toHaveLength(2);
        expect(world.tasks[0]?.objections).toEqual([]);
        expect(said({ problems: world.tasks[1]!.objections })).toMatch(/틀린 예시/u);
        expect([...world.tasks[1]!.files.keys()]).toEqual(['checks/entry-shown.mjs']);
    });
    it('QA-AGENT-19 keeps the version in use when three attempts have failed', async () => {
        const before = await registered();
        const draft = new Map(world.store.draft);
        change('The entry is on top');
        world.answers = [() => answer([judging(() => [])], {}, 'bad')];
        const receipt = await write();
        expect(receipt.registered).toBeNull();
        expect(receipt.problems.length).toBeGreaterThan(0);
        expect(world.tasks).toHaveLength(3);
        expect(world.store.registration).toBe(before);
        expect(world.store.draft).toEqual(draft);
        expect(world.store.rejected).toEqual(['checks/entry-shown.mjs']);
    });
    it('QA-AGENT-19 registers nothing when one of several features was given up', async () => {
        world.specs = [specOf('TODO', ['TODO-01']), specOf('DONE', ['DONE-01'])];
        const done = watching('done-shown', ['DONE-01']);
        world.answers = [
            ({ spec }) => answer(spec.id === 'TODO' ? [shown] : [{ ...done, judge: () => [] }]),
        ];
        const receipt = await write();
        expect(receipt).toMatchObject({ registered: null });
        expect(world.store.registration).toBeUndefined();
        // What was finished need not be written again.
        expect([...world.store.draft.keys()]).toEqual(['checks/entry-shown.mjs']);
        world.tasks.length = 0;
        world.answers = [() => answer([done])];
        expect(await write()).toMatchObject({ problems: [] });
        expect(world.tasks.map(({ spec }) => spec.id)).toEqual(['DONE']);
    });
    it('QA-AGENT-19 asks again for a criterion that the author has passed over', async () => {
        world.specs = [specOf('TODO', ['TODO-01', 'TODO-02'])];
        const other = watching('entry-kept', ['TODO-02']);
        world.answers = [() => answer([shown]), () => answer([other])];
        const receipt = await write();
        const { objections } = world.tasks[1]!;
        expect(objections.map(({ check }) => check)).toEqual(['agent.json']);
        expect(said({ problems: objections })).toMatch(/^TODO-02: 검사가 없습니다/u);
        expect(receipt).toMatchObject({ problems: [], coverage: { uncovered: [] } });
    });
    it('QA-AGENT-19 gives up a feature whose criterion stays unanswered', async () => {
        world.specs = [specOf('TODO', ['TODO-01', 'TODO-02'])];
        world.answers = [() => answer([shown])];
        const receipt = await write();
        expect(said(receipt)).toMatch(/TODO-02: 검사가 없습니다/u);
        expect(world.tasks).toHaveLength(3);
        expect(world.store.registration).toBeUndefined();
        expect(world.store.draft.size).toBe(0);
    });
    it('QA-AGENT-19 accepts a reason in place of a check, but only for its own feature', async () => {
        world.specs = [
            specOf('TODO', ['TODO-01', 'TODO-02']),
            specOf('DONE', ['DONE-01'], { route: null }),
        ];
        const reason = 'No browser can see this';
        const excluded = ['TODO-02', 'DONE-01'].map((id) => ({ id, reason }));
        world.answers = [() => answer([shown], { excluded })];
        expect(await write()).toMatchObject({ problems: [] });
        expect(world.store.manifest.excluded).toEqual([{ id: 'TODO-02', reason }]);
    });
    it('QA-AGENT-19 lets an author withdraw a reason and write the check', async () => {
        world.specs = [specOf('TODO', ['TODO-01', 'TODO-02'])];
        const excluded = [{ id: 'TODO-02', reason: 'No browser can see this' }];
        world.answers = [
            () => answer([judging(() => [])], { excluded }),
            () => answer([shown, watching('entry-kept', ['TODO-02'])], {}, '2'),
        ];
        expect(await write()).toMatchObject({ problems: [] });
        expect(world.store.manifest.excluded).toEqual([]);
    });
    it('QA-AGENT-19 objects to a shared module that breaks a check of another feature', async () => {
        world.specs = [specOf('TODO', ['TODO-01'])];
        const before = await registered();
        world.specs = [...world.specs, specOf('DONE', ['DONE-01'])];
        const done = answer([watching('done-shown', ['DONE-01'])]);
        world.answers = [
            () => {
                const text = world.store.draft.get('checks/entry-shown.mjs')!;
                world.behaviours.set(
                    text,
                    judging(() => [])
                );
                return { ...done, files: [...done.files, { path: 'lib/time.mjs', content: 'x' }] };
            },
        ];
        const receipt = await write();
        expect(receipt.problems.map(({ check }) => check)).toContain('entry-shown');
        expect(world.store.registration).toBe(before);
        expect(world.store.draft.has('lib/time.mjs')).toBe(false);
    });
    it('QA-AGENT-19 asks again after an answer that nobody can read', async () => {
        world.answers = [
            () => {
                throw new Error('CLAUDE_MALFORMED_RESPONSE');
            },
            () => answer([shown]),
        ];
        expect(await write()).toMatchObject({ problems: [], proven: ['entry-shown'] });
        expect(said({ problems: world.tasks[1]!.objections })).toMatch(/형식이 맞지 않습니다/u);
    });
    it('QA-AGENT-19 stops writing when the user does', async () => {
        const before = await registered();
        change('The entry is on top');
        const abort = new AbortController();
        world.answers = [
            () => {
                abort.abort();
                return answer([judging(() => [])]);
            },
        ];
        const writing = world.workshop.write(world.visit(), abort.signal);
        await expect(writing).rejects.toThrow('Agent writing stopped');
        expect(world.tasks).toHaveLength(1);
        expect(world.store.registration).toBe(before);
    });
    it('QA-AGENT-19 keeps the version in use when the provider cannot answer', async () => {
        const before = await registered();
        change('The entry is on top');
        await expect(write()).rejects.toThrow('No author here');
        expect(world.store.registration).toBe(before);
    });
});

describe('keeping up with the project', () => {
    const empty = { reprove: [], rewrite: [], remove: [], uncovered: [] };
    it.each([
        ['nothing', () => null, {}],
        ['the code', recode, { reprove: ['entry-shown'] }],
        [
            'a sentence',
            () => {
                change('The entry is on top');
            },
            { rewrite: ['entry-shown'] },
        ],
        [
            'a new criterion',
            () => {
                world.specs = [...world.specs, specOf('DONE', ['DONE-01'])];
            },
            { uncovered: ['DONE-01'] },
        ],
        [
            'a criterion that is gone',
            () => {
                world.specs = [specOf('DONE', ['DONE-01'])];
            },
            { remove: ['entry-shown'], uncovered: ['DONE-01'] },
        ],
    ])('QA-AGENT-20 tells what to do after a change of %s', async (_name, act, expected) => {
        await registered();
        act();
        const receipt = await world.workshop.sync(world.place());
        expect(receipt.changes).toEqual({ ...empty, ...expected });
        expect(receipt.current).toBe(Object.keys(expected).length === 0);
        expect(world.visits).toEqual([]);
    });
    it('QA-AGENT-21 proves unchanged checks again without an author', async () => {
        await registered();
        recode();
        const receipt = await world.workshop.sync(world.visit());
        expect(receipt).toMatchObject({ current: true, renewed: ['entry-shown'], problems: [] });
        expect(world.tasks).toEqual([]);
    });
    it('QA-AGENT-21 leaves a check that has become blind for its author', async () => {
        await registered();
        recode();
        world.breakable = false;
        const receipt = await world.workshop.sync(world.visit());
        expect(receipt).toMatchObject({ current: false, renewed: [] });
        expect(said(receipt)).toMatch(/바꾸지 못했습니다/u);
    });
});
