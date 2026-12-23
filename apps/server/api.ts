import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
    answerSchema,
    exportSchema,
    orderNameSchema,
    orderSchema,
    requestSchema,
    type Accepted,
    type LiveRun,
    type OrderName,
    type RunCard,
    type ShownStatus,
} from '@ade/contracts';
import type { FeatureMapAgentFacade } from '@ade/sdk';
import type { Jobs } from './jobs.js';
import { Problem } from './problem.js';
import { streamEvents } from './stream.js';

const MAX_BODY = 64 * 1024;
const name = '([a-zA-Z0-9_-]{1,128})';
interface Call {
    readonly request: IncomingMessage;
    readonly response: ServerResponse;
    readonly url: URL;
    readonly parts: readonly string[];
}
interface Route {
    readonly method: 'GET' | 'POST';
    readonly pattern: RegExp;
    readonly handle: (call: Call) => Promise<void> | void;
}
const possible: Readonly<Record<OrderName, readonly ShownStatus[]>> = {
    pause: ['Running', 'Interrupted'],
    resume: ['Paused', 'Waiting', 'Interrupted'],
    cancel: ['Running', 'Paused', 'Waiting', 'Interrupted'],
};

function route(method: Route['method'], path: string, handle: Route['handle']): Route {
    const pattern = new RegExp(`^/v1/${path.replaceAll(':name', name)}$`, 'u');
    return { method, pattern, handle };
}
export function sendJson(response: ServerResponse, status: number, body: unknown): void {
    response.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
    });
    response.end(JSON.stringify(body));
}
async function readBody(request: IncomingMessage): Promise<string> {
    if (request.headers['content-type']?.split(';')[0] !== 'application/json')
        throw new Problem(415, 'expected-json', 'JSON 형식으로 보내세요.');
    const chunks: Buffer[] = [];
    let size = 0;
    const incoming: AsyncIterable<Buffer> = request;
    for await (const chunk of incoming) {
        size += chunk.length;
        if (size > MAX_BODY) throw new Problem(413, 'too-large', '요청이 너무 큽니다.');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}
function text(value: string | undefined): string {
    if (value === undefined)
        throw new Problem(400, 'invalid-request', '요청 형식이 올바르지 않습니다.');
    return value;
}

// A page must not name folders of this computer. Only its command line can.
const startSchema = requestSchema.omit({ source: true });

/** Translates requests into use cases. It holds no state of a run and decides nothing about it. */
export class Api {
    readonly #routes: readonly Route[];
    // Kept while the server runs. After a restart the interrupted run is visible in the list.
    readonly #accepted = new Map<string, { digest: string; answer: Promise<Accepted> }>();
    constructor(
        private readonly agent: FeatureMapAgentFacade,
        private readonly jobs: Jobs
    ) {
        this.#routes = [
            route('GET', 'runs', ({ response }) => {
                sendJson(response, 200, { runs: agent.list() });
            }),
            route('POST', 'runs', async (call) => this.#start(call)),
            route('GET', 'runs/:name', ({ response, parts: [runId] }) => {
                sendJson(response, 200, this.#live(text(runId)));
            }),
            route('GET', 'runs/:name/events', (call) => {
                this.#events(call);
            }),
            route('POST', 'runs/:name/(pause|resume|cancel)', async (call) => this.#order(call)),
            route('POST', 'runs/:name/exports', async (call) => this.#export(call)),
            route('POST', 'interventions/:name/resolve', async (call) => this.#resolve(call)),
            route(
                'GET',
                'services/:name/maps/:name',
                async ({ response, parts: [service, run] }) => {
                    sendJson(response, 200, await agent.view(text(service), text(run)));
                }
            ),
            route('GET', 'services/:name/maps/:name/evidence/:name', async (call) =>
                this.#evidence(call)
            ),
            route('GET', 'services/:name/comparison', ({ response, url, parts: [service] }) => {
                const base = url.searchParams.get('base') ?? undefined;
                const head = text(url.searchParams.get('head') ?? undefined);
                sendJson(response, 200, agent.compare(text(service), head, base));
            }),
        ];
    }
    async handle(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
        const found = this.#routes.flatMap((route) => {
            const match = route.pattern.exec(url.pathname);
            return match ? [{ route, parts: match.slice(1) }] : [];
        });
        const chosen = found.find(({ route }) => route.method === request.method);
        if (!chosen)
            throw found.length > 0
                ? new Problem(405, 'method', '지원하지 않는 요청 방식입니다.')
                : new Problem(404, 'not-found', '없는 주소입니다.');
        await chosen.route.handle({ request, response, url, parts: chosen.parts });
    }
    #live(runId: string): LiveRun {
        return { ...this.agent.detail(runId), problem: this.jobs.problem(runId) };
    }
    /** The same key answers with the same run, so a lost answer never starts a second one. */
    async #start({ request, response }: Call): Promise<void> {
        const body = await readBody(request);
        const input = startSchema.parse(JSON.parse(body));
        const key = request.headers['idempotency-key'];
        const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
        const launch = async () => this.jobs.explore(async () => this.agent.launch(input));
        if (typeof key !== 'string') {
            sendJson(response, 202, await launch());
            return;
        }
        const known = this.#accepted.get(key);
        if (known && known.digest !== digest)
            throw new Problem(409, 'key-reused', '같은 요청 키로 다른 탐색을 시작할 수 없습니다.');
        const answer = known?.answer ?? launch();
        this.#accepted.set(key, { digest, answer });
        try {
            sendJson(response, 202, await answer);
        } catch (error) {
            this.#accepted.delete(key);
            throw error;
        }
    }
    #require(run: RunCard, order: OrderName, expected: ShownStatus): void {
        if (run.status !== expected)
            throw new Problem(409, 'status-changed', '그 사이 실행 상태가 바뀌었습니다.', true);
        const waits = run.status === 'Waiting' && run.active && order === 'resume';
        if (!possible[order].includes(run.status) || waits)
            throw new Problem(409, 'not-possible', '지금 상태에서는 할 수 없는 작업입니다.');
    }
    async #order({ request, response, parts: [id, action] }: Call): Promise<void> {
        const { expectedStatus } = orderSchema.parse(JSON.parse(await readBody(request)));
        const order = orderNameSchema.parse(action);
        const { run } = this.agent.detail(text(id));
        this.#require(run, order, expectedStatus);
        const { serviceId, runId } = run;
        if (order === 'resume') await this.jobs.explore(async () => this.agent.relaunch({ runId }));
        else this.jobs.order(runId, async () => this.agent[order](runId));
        sendJson(response, 202, { serviceId, runId });
    }
    async #resolve({ request, response, parts: [id] }: Call): Promise<void> {
        const { runId, decision } = answerSchema.parse(JSON.parse(await readBody(request)));
        const { run, requests } = this.agent.detail(runId);
        const asked = requests.find((item) => item.id === id);
        if (!asked) throw new Error('Request not found');
        if (asked.status === 'Resolved' || asked.status === 'Cancelled')
            throw new Error('Request is closed');
        this.jobs.order(runId, async () => this.agent.resolve(asked.id, decision));
        sendJson(response, 202, { serviceId: run.serviceId, runId });
    }
    #events({ request, response, parts: [runId] }: Call): void {
        const last = Number(request.headers['last-event-id'] ?? 0);
        if (!Number.isSafeInteger(last) || last < 0)
            throw new Problem(400, 'invalid-request', '요청 형식이 올바르지 않습니다.');
        streamEvents(this.agent, text(runId), last, response);
    }
    async #export({ request, response, parts: [runId] }: Call): Promise<void> {
        const { format } = exportSchema.parse(JSON.parse(await readBody(request)));
        const { run } = this.agent.detail(text(runId));
        const { files } = await this.agent.report(run.serviceId, run.runId, [format]);
        const data = await readFile(text(files[0]));
        response.writeHead(200, {
            'Content-Type': format === 'html' ? 'text/html; charset=utf-8' : 'application/json',
            'Content-Disposition': `attachment; filename="${run.runId}.${format}"`,
            'Cache-Control': 'no-store',
        });
        response.end(data);
    }
    async #evidence({ response, parts: [service, run, id] }: Call): Promise<void> {
        const found = await this.agent.evidence(text(service), text(run), text(id));
        if (!found) throw new Problem(404, 'evidence-missing', '근거 파일이 없습니다.');
        const { kind, path: file } = found.evidence;
        const image = file.endsWith('.webp') ? 'image/webp' : 'image/png';
        response.writeHead(200, {
            'Content-Type': kind === 'screenshot' ? image : 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
        });
        response.end(found.data);
    }
}
