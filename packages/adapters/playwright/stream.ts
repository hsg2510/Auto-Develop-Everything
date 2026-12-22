import type { Request } from 'playwright';

const FIRST_EVENT_MS = 15_000;
const COLLECT_MS = 300;
const MAX_LENGTH = 64_000;

async function headersOf(request: Request): Promise<Record<string, string>> {
    const url = request.url();
    const cookies = await request.frame().page().context().cookies(url);
    const cookie = cookies.map(({ name, value }) => name + '=' + value).join('; ');
    return { ...request.headers(), ...(cookie === '' ? {} : { cookie }) };
}
/** Complete events only. A cut one would arrive as garbage. */
function complete(text: string): string {
    const end = Math.max(text.lastIndexOf('\n\n'), text.lastIndexOf('\r\n\r\n'));
    return end === -1 ? '' : text.slice(0, end) + '\n\n';
}

/** Reads on for a moment after the first event, because events often come together. */
async function collect(body: ReadableStream<Uint8Array>, stop: AbortController): Promise<string> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let timer: NodeJS.Timeout | undefined;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done || text.length > MAX_LENGTH) break;
            text += decoder.decode(value, { stream: true });
            if (complete(text) === '') continue;
            timer ??= setTimeout(() => {
                stop.abort();
            }, COLLECT_MS);
        }
    } catch {
        // Interrupted on purpose or by the service. What has arrived is still valid.
    } finally {
        clearTimeout(timer);
        stop.abort();
    }
    return complete(text);
}

/**
 * First events of an answer that never ends. Playwright can only hand over finished answers,
 * so the page receives an excerpt and asks for the next one like after a lost connection.
 */
export async function excerpt(
    request: Request,
    retryMs: number,
    closed: AbortSignal
): Promise<string | undefined> {
    const stop = new AbortController();
    const signal = AbortSignal.any([closed, stop.signal, AbortSignal.timeout(FIRST_EVENT_MS)]);
    const headers = await headersOf(request);
    const response = await fetch(request.url(), { headers, redirect: 'manual', signal });
    const type = response.headers.get('content-type') ?? '';
    if (response.ok && type.startsWith('text/event-stream') && response.body)
        return 'retry: ' + String(retryMs) + '\n\n' + (await collect(response.body, stop));
    stop.abort();
    return undefined;
}
