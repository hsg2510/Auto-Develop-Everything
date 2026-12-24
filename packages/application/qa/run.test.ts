import { beforeEach, expect, it } from 'vitest';
import { qaReportSchema, qaRequestSchema, type QaReport } from '@ade/contracts';
import type { QaSignal } from '@ade/contracts';
import type { QaEvent } from '@ade/ports';
import { CheckQaHandler, RunQaHandler } from './index.js';
import {
    adding,
    adds,
    conclusion,
    does,
    FakeProject,
    FakeService,
    list,
    listed,
    reloading,
    reloads,
    ScriptedAdvisor,
    specOf,
} from './testing/service.js';

let service: FakeService;
let project: FakeProject;
let advisor: ScriptedAdvisor;
let events: QaEvent[];
const url = 'http://127.0.0.1:3000/#token=secret';

beforeEach(() => {
    service = new FakeService();
    project = new FakeProject();
    advisor = new ScriptedAdvisor();
    events = [];
});
async function run(options: object = {}, signal?: AbortSignal): Promise<QaReport> {
    let time = 1000;
    const handler = new RunQaHandler({
        project,
        advisor,
        archive: project,
        browser: () => service.browser(),
        guard: { check: () => Promise.resolve() },
        clock: { now: () => time++ },
        observe: (event) => events.push(event),
    });
    const request = qaRequestSchema.parse({ url, ai: true, ...options });
    const { report } = await handler.execute(request, signal);
    return qaReportSchema.parse(report);
}
/** Lets a run report the bug that later tests look at again. */
async function withBug(): Promise<string> {
    service.loses = () => true;
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    const { bugs } = await run();
    service.loses = () => false;
    advisor.turns.length = 0;
    return bugs[0]!.id;
}

it('QA-CHECK-03 remembers a proven criterion until the document or the code changes', async () => {
    advisor.moves.set('TODO-ADD-01', adds());
    const first = await run();
    expect(first.outcomes).toMatchObject([{ id: 'TODO-ADD-01', result: 'passed', bugIds: [] }]);
    expect(first.gate.ready).toBe(true);
    expect(await run()).toMatchObject({ outcomes: [] });
    expect(await run({ all: true })).toMatchObject({ outcomes: [{ result: 'passed' }] });
    project.specs = [specOf(1, { codeDigest: 'b'.repeat(24) })];
    expect(await new CheckQaHandler(project).execute('.')).toMatchObject({ ready: false });
    expect(await run()).toMatchObject({ outcomes: [{ result: 'passed' }] });
});

it('QA-RUN-02 does not take the word of the model for a pass', async () => {
    service.loses = () => true;
    advisor.moves.set('TODO-ADD-01', adds());
    const { outcomes, bugs } = await run({ maxTurns: 4 });
    expect(outcomes).toMatchObject([{ result: 'blocked' }]);
    expect(bugs).toEqual([]);
    expect(advisor.turns.at(-1)?.objection).toContain('{{unique}}');
});

it('reports a failure that a fresh browser repeats, with steps that need no model', async () => {
    service.loses = () => true;
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    const { outcomes, bugs, gate } = await run();
    expect(bugs).toMatchObject([
        { status: 'open', subjectId: 'TODO-ADD-01', oracle: 'spec', steps: adding, check: listed },
    ]);
    const id = bugs[0]!.id;
    expect(outcomes).toMatchObject([{ result: 'bug', bugIds: [id] }]);
    expect(gate.blockers.map(({ kind }) => kind)).toContain('open-bug');
    expect(project.captures).toContain(id);
    expect(project.shown[0]).toMatch(/^qa\/qa-[a-f\d-]+\/BUG-/u);
    // Different data in both visits, so the first one cannot decide the second.
    expect(new Set(service.visits.map(({ unique }) => unique)).size).toBe(2);
    expect(JSON.stringify([project.reports, [...project.bugs]])).not.toContain('secret');
});

it('QA-RUN-03 keeps a failure that does not repeat as a suspicion', async () => {
    service.loses = (visit) => visit === 1;
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    const { outcomes, bugs } = await run();
    expect(outcomes).toMatchObject([{ result: 'suspected', capture: 'TODO-ADD-01.png' }]);
    expect(bugs).toEqual([]);
    expect(advisor.claims).toEqual([]);
});

it('QA-RUN-04 asks for a second opinion before a difference becomes a bug', async () => {
    service.loses = () => true;
    advisor.opinion = { supported: false, reason: '명세에 없다' };
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    const { outcomes, bugs } = await run();
    expect(outcomes[0]).toMatchObject({ result: 'suspected' });
    expect(outcomes[0]?.reason).toContain('명세에 없다');
    expect(bugs).toEqual([]);
});

it('leaves a purely visual complaint to a person', async () => {
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed', checks: [] }));
    const { outcomes } = await run();
    expect(outcomes).toMatchObject([{ result: 'suspected', capture: 'TODO-ADD-01.png' }]);
});

it('reports an error of the service although the model saw nothing wrong', async () => {
    service.signal = () => ({ kind: 'page-error', detail: 'x is not a function' });
    advisor.moves.set('TODO-ADD-01', adds());
    const { outcomes, bugs } = await run();
    expect(outcomes).toMatchObject([{ result: 'bug' }]);
    expect(bugs).toMatchObject([{ oracle: 'page-error', actual: 'x is not a function' }]);
    expect(advisor.claims).toEqual([]);
});

it('does not blame the service for a change that the browser refused to send', async () => {
    service.loses = () => true;
    service.signal = () => ({ kind: 'write-blocked', detail: 'POST api.example.com' });
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    const { outcomes, bugs } = await run();
    expect(outcomes).toMatchObject([{ result: 'blocked' }]);
    expect(bugs).toEqual([]);
});

it('QA-RUN-05 QA-RUN-06 looks at known bugs without a model', async () => {
    const id = await withBug();
    const { outcomes, bugs } = await run({ ai: false });
    expect(outcomes).toMatchObject([
        { id, kind: 'retest', result: 'passed' },
        { id: 'TODO-ADD-01', result: 'skipped' },
    ]);
    expect(bugs).toMatchObject([{ id, status: 'needs-test' }]);
    expect(advisor.turns).toEqual([]);
    project.testFor(id);
    const again = await run({ ai: false, only: [id] });
    expect(again.bugs).toMatchObject([{ id, status: 'closed' }]);
});

it('does not call a bug fixed after one lucky visit', async () => {
    const id = await withBug();
    const lucky = service.visits.length + 1;
    service.loses = (visit) => visit !== lucky;
    const { outcomes, bugs } = await run({ only: [id] });
    expect(outcomes).toMatchObject([{ id, result: 'bug' }]);
    expect(bugs).toMatchObject([{ status: 'open', seen: 2, reopened: 0 }]);
});

it('investigates again when the recorded steps no longer fit the service', async () => {
    const id = await withBug();
    service.renamed = true;
    const stuck = await run({ ai: false });
    expect(stuck.outcomes).toMatchObject([{ id, result: 'blocked' }, { result: 'skipped' }]);
    expect(project.bugs.get(id)?.status).toBe('open');
    const checks = [{ kind: 'text', text: '없는 글자', present: false } as const];
    advisor.moves.set('TODO-ADD-01', does([{ kind: 'reload' }], { checks }));
    const { outcomes } = await run();
    expect(outcomes).toMatchObject([
        { id, result: 'blocked' },
        { id: 'TODO-ADD-01', result: 'passed' },
    ]);
    expect(project.bugs.get(id)?.status).toBe('needs-test');
});

it('investigates side by side, but confirms failures one at a time', async () => {
    project.specs = [specOf(4)];
    service.loses = () => true;
    for (const { id } of project.specs[0]!.criteria)
        advisor.moves.set(id, adds({ verdict: 'failed' }));
    const { outcomes } = await run({ workers: 4 });
    expect(outcomes.map(({ result }) => result)).toEqual(['bug', 'bug', 'bug', 'bug']);
    expect(service.company).toEqual([1, 2, 3, 4, 1, 1, 1, 1]);
});

it('QA-RUN-10 goes on when a page answers no more', async () => {
    project.specs = [specOf(2)];
    service.freezes = (visit) => visit === 1;
    for (const { id } of project.specs[0]!.criteria) advisor.moves.set(id, adds());
    const { outcomes, bugs, stopReason } = await run({ workers: 1 });
    expect(stopReason).toBeNull();
    expect(bugs).toEqual([]);
    expect(outcomes).toMatchObject([
        { id: 'TODO-ADD-01', result: 'suspected', steps: adding },
        { id: 'TODO-ADD-02', result: 'passed' },
    ]);
    expect(service.active).toBe(0);
});

it('does not call a bug fixed when its steps freeze the page', async () => {
    const id = await withBug();
    service.freezes = () => true;
    const { outcomes } = await run({ ai: false, only: [id] });
    expect(outcomes).toMatchObject([{ id, result: 'blocked' }, { result: 'skipped' }]);
    expect(project.bugs.get(id)?.status).toBe('open');
});

/** Entry number 7 is another one in every visit, but the error stays the same. */
function broken(visit: number): QaSignal {
    return { kind: 'page-error', detail: `entry ${String(visit)} is undefined` };
}
const wandering = [
    { kind: 'press', key: 'Tab' },
    { kind: 'resize', screen: 'phone' },
    ...adding,
    { kind: 'reload' },
    { kind: 'press', key: 'Escape' },
] as const;

it('QA-RUN-11 leaves only the steps that an error needs', async () => {
    service.signal = broken;
    advisor.moves.set('TODO-ADD-01', does([...wandering]));
    const { bugs } = await run();
    expect(bugs).toMatchObject([{ oracle: 'page-error', steps: [adding[1]], seen: 1 }]);
    expect(service.active).toBe(0);
});

it('QA-RUN-17 keeps all steps when the shorter way does not fail again', async () => {
    let clicks = 0;
    service.signal = (visit) => {
        clicks++;
        // Once to see it, once to repeat it, and once for the first shorter way.
        return clicks <= 3 ? broken(visit) : undefined;
    };
    advisor.moves.set('TODO-ADD-01', does([...wandering]));
    const { bugs } = await run();
    expect(bugs).toMatchObject([{ steps: wandering }]);
});

it('QA-RUN-18 reports the error although the run stops while it is reduced', async () => {
    const abort = new AbortController();
    service.signal = (visit) => {
        if (visit > 2) abort.abort();
        return broken(visit);
    };
    advisor.moves.set('TODO-ADD-01', does([...wandering]));
    const { bugs, outcomes, stopReason } = await run({}, abort.signal);
    expect(stopReason).toBe('Cancelled');
    expect(bugs).toMatchObject([{ oracle: 'page-error', steps: wandering }]);
    expect(outcomes).toMatchObject([{ result: 'bug' }]);
});

it('QA-RUN-19 never shortens the way to a difference from the document', async () => {
    service.loses = () => true;
    advisor.moves.set('TODO-ADD-01', does([...wandering], { verdict: 'failed' }));
    const { bugs } = await run();
    expect(bugs).toMatchObject([{ oracle: 'spec', steps: wandering }]);
    expect(service.visits).toHaveLength(2);
});

it('QA-RUN-12 does not take another error for the one it has seen', async () => {
    service.signal = (visit) => ({
        kind: 'page-error',
        detail: visit === 1 ? 'x is not a function' : 'y is undefined',
    });
    advisor.moves.set('TODO-ADD-01', adds());
    const { outcomes, bugs } = await run();
    expect(outcomes).toMatchObject([{ result: 'suspected', bugIds: [] }]);
    expect(bugs).toEqual([]);
});

it('QA-RUN-13 accepts no pass before the steps of the criterion', async () => {
    service.entries.push('우유');
    const checks = [{ kind: 'text', text: '우유', present: true } as const];
    advisor.moves.set('TODO-ADD-01', () => ({ ...conclusion, checks }));
    const { outcomes } = await run({ maxTurns: 3 });
    expect(outcomes).toMatchObject([{ result: 'blocked', steps: [] }]);
    expect(advisor.turns.at(-1)?.objection).toContain('"when"');
});

it('QA-RUN-14 finds what does not stay the same and shows the model what it was', async () => {
    service.entries.push('우유');
    service.grows = () => true;
    advisor.moves.set('TODO-ADD-01', reloads);
    const { bugs } = await run();
    const check = { kind: 'same', target: list };
    expect(bugs).toMatchObject([{ oracle: 'spec', steps: reloading, check }]);
    expect(advisor.turns[1]?.history[0]?.result).toEqual({ status: 'done', content: '우유' });
    expect(advisor.claims).toMatchObject([{ remembered: '우유\n빵' }]);
});

it('QA-RUN-14 shows the reviewer only what the failed check compares', async () => {
    service.grows = () => true;
    const other = { kind: 'remember', target: { ...list, name: '다른 목록' } } as const;
    const claim = { verdict: 'failed', checks: [{ kind: 'same', target: list }] } as const;
    const steps = [reloading[0]!, ...adding, other, { kind: 'reload' } as const];
    const checks = [...claim.checks];
    advisor.moves.set('TODO-ADD-01', does(steps, { ...claim, checks }));
    await run();
    // The first visit has left two entries. The second one remembered them before its own.
    expect(advisor.claims[0]?.remembered).toMatch(/^우유 \S+\n빵$/u);
});

it('QA-RUN-16 looks again alone when other visits may have changed the page', async () => {
    project.specs = [specOf(2)];
    service.grows = (visit) => visit === 1;
    advisor.moves.set('TODO-ADD-01', reloads);
    advisor.moves.set('TODO-ADD-02', adds());
    const { outcomes } = await run({ workers: 2 });
    expect(new Map(outcomes.map(({ id, result }) => [id, result]))).toEqual(
        new Map([
            ['TODO-ADD-01', 'passed'],
            ['TODO-ADD-02', 'passed'],
        ])
    );
    expect(service.active).toBe(0);
});

it('QA-RUN-20 tells both models what the feature leaves out on purpose', async () => {
    const exclusions = ['할 일을 나눠 맡지 않는다'];
    project.specs = [specOf(1, { exclusions })];
    service.loses = () => true;
    advisor.moves.set('TODO-ADD-01', adds({ verdict: 'failed' }));
    await run();
    expect(advisor.turns[0]?.spec).toMatchObject({ exclusions });
    expect(advisor.claims).toMatchObject([{ spec: { exclusions } }]);
});

it('stops asking a provider that keeps failing and says what was left out', async () => {
    project.specs = [specOf(6)];
    const report = await run({ workers: 1 });
    expect(report.stopReason).toBe('ModelUnavailable');
    expect(advisor.turns).toHaveLength(3);
    expect(report.outcomes).toHaveLength(6);
    expect(report.outcomes.every(({ result }) => result === 'skipped')).toBe(true);
    expect(project.ledger.entries).toEqual([]);
});

it('QA-RUN-08 keeps what it knows when the user stops it', async () => {
    project.specs = [specOf(3)];
    service.loses = (visit) => visit === 2;
    const abort = new AbortController();
    advisor.moves.set('TODO-ADD-01', adds());
    advisor.moves.set('TODO-ADD-02', adds({ verdict: 'failed' }));
    advisor.moves.set('TODO-ADD-03', () => {
        abort.abort();
        return { kind: 'act', steps: [...adding] };
    });
    const { stopReason, outcomes, bugs } = await run({ workers: 1 }, abort.signal);
    expect(stopReason).toBe('Cancelled');
    expect(bugs).toEqual([]);
    expect(outcomes.map(({ id, result }) => [id, result])).toEqual([
        ['TODO-ADD-01', 'passed'],
        ['TODO-ADD-02', 'suspected'],
        ['TODO-ADD-03', 'skipped'],
    ]);
    expect(project.ledger.entries).toHaveLength(2);
    expect(service.active).toBe(0);
});

it('QA-RUN-07 refuses targets and documents that it cannot rely on', async () => {
    await expect(run({ url: 'https://example.com' })).rejects.toThrow(
        'QA needs an isolated target'
    );
    await expect(run({ url: 'http://a:b@localhost' })).rejects.toThrow('Sensitive URL');
    await expect(run({ only: ['NONE-01'] })).rejects.toThrow('Unknown QA subject');
    project.problems = [{ file: 'docs/specs/a.md', line: 3, message: '…' }];
    await expect(run()).rejects.toThrow('QA documents have problems');
    project.problems = [];
    project.specs = [];
    await expect(run()).rejects.toThrow('No QA documents');
    expect(service.visits).toEqual([]);
    expect(events).toEqual([]);
});

it('visits another computer only as a confirmed disposable environment', async () => {
    advisor.moves.set('TODO-ADD-01', adds());
    const report = await run({ url: 'https://qa.example.com/start', isolated: true });
    expect(report).toMatchObject({ origin: 'https://qa.example.com', stopReason: null });
    expect(events.map(({ kind }) => kind)).toEqual(['planned', 'started', 'finished']);
});
