import {
    acceptedSchema,
    comparisonSchema,
    liveRunSchema,
    problemSchema,
    reportSchema,
    runListSchema,
    type Accepted,
    type Answer,
    type Comparison,
    type ExploreRequest,
    type Format,
    type LiveRun,
    type OrderName,
    type ReportView,
    type RunCard,
} from '@ade/contracts';

const storageKey = 'ade-token';
/**
 * The address that the server prints carries the token. It leaves the address bar at once.
 * Returns false when the address has none.
 */
export function adoptToken(): boolean {
    const found = /^#token=([\w-]+)$/u.exec(location.hash)?.[1];
    if (found === undefined) return false;
    sessionStorage.setItem(storageKey, found);
    history.replaceState(null, '', '/#/');
    return true;
}

/** Why the server did not do what was asked, in words for the user. */
export class Refusal extends Error {
    constructor(
        message: string,
        readonly code: string,
        readonly retryable: boolean
    ) {
        super(message);
    }
}
export function wordsFor(error: unknown): string {
    return error instanceof Refusal ? error.message : '응답을 읽지 못했습니다. 다시 시도하세요.';
}

export async function send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', 'Bearer ' + (sessionStorage.getItem(storageKey) ?? ''));
    let response: Response;
    try {
        response = await fetch('/v1/' + path, { ...init, headers });
    } catch (error) {
        if (init.signal?.aborted === true) throw error;
        const message = '서버에 연결할 수 없습니다. 터미널에서 ade serve가 실행 중인지 확인하세요.';
        throw new Refusal(message, 'offline', true);
    }
    if (response.ok) return response;
    const body: unknown = await response.json().catch(() => null);
    const problem = problemSchema.safeParse(body);
    if (!problem.success)
        throw new Refusal('서버가 요청을 처리하지 못했습니다.', 'unreadable', true);
    const { message, code, retryable } = problem.data;
    throw new Refusal(message, code, retryable);
}
function post(body: unknown, headers: Readonly<Record<string, string>> = {}): RequestInit {
    return {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
    };
}
async function read(path: string, signal?: AbortSignal): Promise<unknown> {
    const response = await send(path, signal ? { signal } : {});
    return response.json();
}

export async function listRuns(signal: AbortSignal): Promise<readonly RunCard[]> {
    return runListSchema.parse(await read('runs', signal)).runs;
}
export async function readRun(runId: string, signal: AbortSignal): Promise<LiveRun> {
    return liveRunSchema.parse(await read('runs/' + runId, signal));
}
export async function readMap(run: RunCard, signal: AbortSignal): Promise<ReportView> {
    return reportSchema.parse(await read(`services/${run.serviceId}/maps/${run.runId}`, signal));
}
export async function compare(
    serviceId: string,
    head: string,
    base: string | undefined,
    signal: AbortSignal
): Promise<Comparison> {
    const query = new URLSearchParams({ head, ...(base === undefined ? {} : { base }) });
    const path = `services/${serviceId}/comparison?${query.toString()}`;
    return comparisonSchema.parse(await read(path, signal));
}
/** Sending the same key again never starts a second run. */
export async function startRun(request: ExploreRequest, key: string): Promise<Accepted> {
    const response = await send('runs', post(request, { 'Idempotency-Key': key }));
    return acceptedSchema.parse(await response.json());
}
export async function orderRun({ runId, status }: RunCard, order: OrderName): Promise<void> {
    await send(`runs/${runId}/${order}`, post({ expectedStatus: status }));
}
export async function answerRequest(requestId: string, answer: Answer): Promise<void> {
    await send(`interventions/${requestId}/resolve`, post(answer));
}
export async function saveReport(runId: string, format: Format): Promise<void> {
    const response = await send(`runs/${runId}/exports`, post({ format }));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await response.blob());
    link.download = `${runId}.${format}`;
    link.click();
    URL.revokeObjectURL(link.href);
}
export async function readPicture(
    { serviceId, runId }: Pick<RunCard, 'serviceId' | 'runId'>,
    evidenceId: string,
    signal: AbortSignal
): Promise<Blob> {
    const path = `services/${serviceId}/maps/${runId}/evidence/${evidenceId}`;
    const response = await send(path, { signal });
    return response.blob();
}
