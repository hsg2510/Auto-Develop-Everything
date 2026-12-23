import { beforeEach, expect, it } from 'vitest';
import { qaReportSchema, qaRequestSchema, type QaReport } from '@ade/contracts';
import type { QaEvent } from '@ade/ports';
import { CheckQaHandler, RunQaHandler } from './index.js';
import {
    adding,
    adds,
    conclusion,
    FakeProject,
    FakeService,
    listed,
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
    service.signal = { kind: 'page-error', detail: 'x is not a function' };
    advisor.moves.set('TODO-ADD-01', adds());
    const { outcomes, bugs } = await run();
    expect(outcomes).toMatchObject([{ result: 'bug' }]);
    expect(bugs).toMatchObject([{ oracle: 'page-error', actual: 'x is not a function' }]);
    expect(advisor.claims).toEqual([]);
});

it('does not blame the service for a change that the browser refused to send', async () => {
    service.loses = () => true;
    service.signal = { kind: 'write-blocked', detail: 'POST api.example.com' };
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
    advisor.moves.set('TODO-ADD-01', () => ({
        ...conclusion,
        checks: [{ kind: 'text', text: '없는 글자', present: false }],
    }));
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
    const { outcomes, stopReason } = await run({ workers: 1 });
    expect(stopReason).toBeNull();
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
    const { stopReason, outcomes } = await run({ workers: 1 }, abort.signal);
    expect(stopReason).toBe('Cancelled');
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
