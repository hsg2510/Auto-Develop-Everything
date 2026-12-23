import { describe, expect, it } from 'vitest';
import {
    acceptedSchema,
    comparisonSchema,
    liveRunSchema,
    problemSchema,
    reportSchema,
    runCardSchema,
    runListSchema,
    type LiveRun,
} from '@ade/contracts';
import { startServer, type RunningServer } from '@ade/server';
import { defaults, Lab, type FakeProcess, type ProcessOptions } from './support/lab.js';

/** A server on a free port, with an explorer that works on the service in memory. */
class Desk {
    private constructor(
        readonly lab: Lab,
        readonly process: FakeProcess,
        readonly server: RunningServer
    ) {}
    static async open(options: ProcessOptions = {}): Promise<Desk> {
        const lab = await Lab.create();
        const process = lab.process(options);
        return new Desk(lab, process, await startServer({ agent: process.agent }));
    }
    fetch(path: string, init: RequestInit = {}): Promise<Response> {
        const headers = new Headers(init.headers);
        headers.set('Authorization', 'Bearer ' + this.server.token);
        return fetch(this.server.origin + '/v1/' + path, { ...init, headers });
    }
    post(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
        return this.fetch(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify(body),
        });
    }
    async start(body: unknown = defaults): Promise<string> {
        const response = await this.post('runs', body);
        expect(response.status).toBe(202);
        const { runId } = acceptedSchema.parse(await response.json());
        return runId;
    }
    async run(runId: string): Promise<LiveRun> {
        return liveRunSchema.parse(await this.read('runs/' + runId));
    }
    /** Waits until no process works on the run any more. */
    async rest(runId: string): Promise<LiveRun> {
        const read = async () => {
            const { run } = await this.run(runId);
            return run.active;
        };
        await expect.poll(read, { timeout: 20_000 }).toBe(false);
        return this.run(runId);
    }
    async order(runId: string, order: string, expectedStatus: string): Promise<number> {
        const { status } = await this.post(`runs/${runId}/${order}`, { expectedStatus });
        return status;
    }
    async read(path: string): Promise<unknown> {
        const response = await this.fetch(path);
        return response.json();
    }
    async [Symbol.asyncDispose](): Promise<void> {
        await this.server.close();
        await this.lab[Symbol.asyncDispose]();
    }
}
interface Message {
    readonly event: string;
    readonly id: number | null;
    readonly data: string;
}
/** Reads the stream until enough was seen, then drops the connection like a closed laptop. */
async function listen(
    desk: Desk,
    runId: string,
    after: number,
    enough: (messages: readonly Message[]) => boolean
): Promise<readonly Message[]> {
    const abort = new AbortController();
    const response = await desk.fetch(`runs/${runId}/events`, {
        headers: { 'Last-Event-ID': String(after) },
        signal: abort.signal,
    });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const messages: Message[] = [];
    let rest = '';
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    while (!enough(messages)) {
        const { done, value } = await reader.read();
        if (done) break;
        const blocks = (rest + value).split('\n\n');
        rest = blocks.pop() ?? '';
        for (const block of blocks) {
            const field = (name: string) => new RegExp(`^${name}: (.*)$`, 'mu').exec(block)?.[1];
            const id = field('id');
            messages.push({
                event: field('event') ?? '',
                id: id === undefined ? null : Number(id),
                data: field('data') ?? '',
            });
        }
    }
    abort.abort();
    return messages;
}
const sequence = (messages: readonly Message[]) => messages.flatMap(({ id }) => id ?? []);

describe('the local server', () => {
    it('starts one run for repeated requests with the same key', async () => {
        await using desk = await Desk.open();
        const key = { 'Idempotency-Key': 'first' };
        const answers = await Promise.all([
            desk.post('runs', defaults, key),
            desk.post('runs', defaults, key),
        ]);
        expect(answers.map(({ status }) => status)).toEqual([202, 202]);
        const [one, two] = await Promise.all(
            answers.map(async (answer) => acceptedSchema.parse(await answer.json()))
        );
        expect(one).toEqual(two);
        const other = await desk.post('runs', { ...defaults, workers: 1 }, key);
        expect(other.status).toBe(409);
        expect(problemSchema.parse(await other.json())).toMatchObject({ code: 'key-reused' });
        await desk.rest(one!.runId);
        const list = runListSchema.parse(await desk.read('runs'));
        expect(list.runs).toMatchObject([{ runId: one!.runId, serviceId: 'shop' }]);
    });
    it('continues the event stream after the last event that arrived', async () => {
        await using desk = await Desk.open();
        desk.lab.site.latencyMs = 5;
        const runId = await desk.start();
        const first = await listen(desk, runId, 0, (all) => sequence(all).length >= 5);
        const last = sequence(first).at(-1) ?? 0;
        const { run } = await desk.rest(runId);
        const second = await listen(
            desk,
            runId,
            last,
            (all) => sequence(all).at(-1) === run.revision
        );
        // Nothing is missing and nothing comes twice.
        expect([...sequence(first), ...sequence(second)]).toEqual(
            Array.from({ length: run.revision }, (_, index) => index + 1)
        );
        const card = second.findLast(({ event }) => event === 'run') ?? first.at(-1);
        expect(runCardSchema.parse(JSON.parse(card?.data ?? '')).runId).toBe(runId);
    });
    it('sends everything again to a reader that is ahead of the store', async () => {
        await using desk = await Desk.open();
        const { runId } = await desk.process.explore();
        const { run } = await desk.run(runId);
        const messages = await listen(
            desk,
            runId,
            run.revision + 50,
            (all) => sequence(all).at(-1) === run.revision
        );
        expect(messages[0]?.event).toBe('reset');
        expect(sequence(messages)[0]).toBe(1);
    });
    it('pauses, resumes and ends a run, but not from an outdated view', async () => {
        await using desk = await Desk.open();
        desk.lab.site.latencyMs = 5;
        desk.lab.site.archive = 'pending';
        const runId = await desk.start();
        const outdated = await desk.post(`runs/${runId}/pause`, { expectedStatus: 'Paused' });
        expect(problemSchema.parse(await outdated.json())).toMatchObject({
            code: 'status-changed',
            retryable: true,
        });
        expect(await desk.order(runId, 'pause', 'Running')).toBe(202);
        const paused = await desk.rest(runId);
        expect(paused.run.status).toBe('Paused');
        expect(await desk.order(runId, 'pause', 'Paused')).toBe(409);
        expect(await desk.order(runId, 'resume', 'Paused')).toBe(202);
        const waiting = await desk.rest(runId);
        expect(waiting).toMatchObject({ run: { status: 'Waiting' }, problem: null });
        expect(waiting.run.used).toBeGreaterThan(paused.run.used);
        expect(await desk.order(runId, 'cancel', 'Waiting')).toBe(202);
        const messages = await listen(desk, runId, 0, (all) => all.at(-1)?.event === 'end');
        expect(messages.at(-1)?.event).toBe('end');
        const { run } = await desk.run(runId);
        expect(run).toMatchObject({ status: 'Finished', stopReason: 'Cancelled' });
    });
    it('passes an answer on and shows what became of it', async () => {
        await using desk = await Desk.open();
        desk.lab.site.archive = 'pending';
        const runId = await desk.start();
        const waiting = await desk.rest(runId);
        const asked = waiting.requests.find(({ kind }) => kind === 'ApprovalRequired');
        const answer = async () => {
            const path = `interventions/${asked?.id ?? ''}/resolve`;
            const { status } = await desk.post(path, { runId, decision: 'recheck' });
            return status;
        };
        const now = async () => {
            const { requests } = await desk.run(runId);
            return requests.find(({ id }) => id === asked?.id)?.status;
        };
        desk.lab.site.archive = 'open';
        expect(await answer()).toBe(202);
        await expect.poll(now, { timeout: 5000 }).toBe('Resolved');
        expect(await answer()).toBe(409);
    });
    it('delivers the map, a comparison and the report of a run', async () => {
        await using desk = await Desk.open();
        const label = 'Kim Example';
        const login = { role: 'member', account: 'primary', policy: 'auto', label } as const;
        const base = await desk.process.explore({ login });
        const head = await desk.process.explore({ since: base.runId });
        const map = await desk.fetch(`services/shop/maps/${base.runId}`);
        const text = await map.text();
        expect(reportSchema.parse(JSON.parse(text)).features.length).toBe(base.features);
        // The account text can be a person's name.
        expect(text).not.toContain(label);
        const versions = await desk.fetch(`services/shop/comparison?head=${head.runId}`);
        expect(comparisonSchema.parse(await versions.json())).toMatchObject({
            base: { runId: base.runId },
            limitations: ['head-incremental'],
        });
        const saved = await desk.post(`runs/${base.runId}/exports`, { format: 'html' });
        expect(saved.headers.get('content-disposition')).toContain(base.runId + '.html');
        expect(await saved.text()).not.toContain(label);
        const missing = await desk.fetch(`services/shop/maps/${base.runId}/evidence/e-none`);
        expect(missing.status).toBe(404);
        const foreign = await desk.fetch(`services/other/maps/${base.runId}`);
        expect(foreign.status).toBe(404);
    });
    it('shows the captures and puts them into the report that is saved', async () => {
        await using desk = await Desk.open();
        const data = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
        const size = { width: 800, height: 450, view: { top: 0, height: 450 }, whole: true };
        desk.lab.site.picture = { ...size, spots: [], data };
        const { runId } = await desk.process.explore({ screenshots: true });
        const map = await desk.fetch(`services/shop/maps/${runId}`);
        const view = reportSchema.parse(await map.json());
        const pictures = view.states.map(({ picture }) => picture?.evidenceId);
        expect(pictures).not.toContain(undefined);
        const image = await desk.fetch(`services/shop/maps/${runId}/evidence/${pictures[0] ?? ''}`);
        expect(image.headers.get('content-type')).toBe('image/webp');
        expect(Buffer.from(await image.arrayBuffer())).toEqual(data);
        const saved = await desk.post(`runs/${runId}/exports`, { format: 'html' });
        expect(await saved.text()).toContain(data.toString('base64'));
    });
    it('explains why a request was refused', async () => {
        await using desk = await Desk.open();
        const refused = async (body: unknown) => {
            const response = await desk.post('runs', body);
            return problemSchema.parse(await response.json()).code;
        };
        expect(await refused({ ...defaults, since: 'latest' })).toBe('no-earlier-run');
        expect(await refused({ ...defaults, password: 'x' })).toBe('invalid-request');
        // Only the command line may name a folder of this computer.
        expect(await refused({ ...defaults, source: { path: '/' } })).toBe('invalid-request');
        expect(await refused({ ...defaults, environment: 'production' })).toBe('expected-sandbox');
        expect(await desk.read('runs/none')).toMatchObject({ code: 'run-not-found' });
        expect(await desk.read('nothing')).toMatchObject({ code: 'not-found' });
        const removal = await desk.fetch('runs', { method: 'DELETE' });
        expect(removal.status).toBe(405);
        expect(await desk.read('runs')).toEqual({ runs: [] });
    });
    it('leaves its runs paused when it stops, so that they can be resumed', async () => {
        await using lab = await Lab.create();
        lab.site.latencyMs = 5;
        const process = lab.process();
        const server = await startServer({ agent: process.agent });
        const { ref, done } = await process.agent.launch(defaults);
        const response = await fetch(server.origin + '/v1/runs', {
            method: 'POST',
            headers: {
                Authorization: 'Bearer ' + server.token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(defaults),
        });
        const own = acceptedSchema.parse(await response.json()).runId;
        await server.close();
        expect(process.agent.detail(own).run).toMatchObject({ status: 'Paused', active: false });
        // A run that the server did not start is not its business.
        expect(process.agent.detail(ref.runId).run.status).not.toBe('Paused');
        await done;
        const resumed = await lab.process().resume({ runId: own });
        expect(resumed.status).toBe('Finished');
    });
    it('serves the page with a policy that forbids foreign and inline code', async () => {
        await using desk = await Desk.open();
        const response = await fetch(desk.server.origin + '/');
        expect(response.status).toBe(200);
        const policy = response.headers.get('content-security-policy') ?? '';
        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("script-src 'self'");
        expect(policy).not.toContain('unsafe');
        expect(await response.text()).not.toContain(desk.server.token);
    });
});
