import { createServer } from 'node:http';
import { once } from 'node:events';

/** What a developer could get wrong about the schedule that the page shows. */
export interface FlowMistakes {
    /** The page shows another time than the one that is stored. */
    shifts?: boolean;
    /** The button can be pressed although nothing has changed. */
    enables?: boolean;
}
export interface FlowApp {
    /** Address with the token that signs a person in. */
    readonly entry: string;
    readonly origin: string;
    readonly token: string;
    readonly mistakes: FlowMistakes;
    /** Addresses and headers of every request, to look for a token that has leaked. */
    readonly requests: readonly string[];
    readonly close: () => Promise<void>;
}
const page = ({ shifts = false, enables = false }: FlowMistakes) => `<!doctype html>
<html lang="ko"><meta charset="utf-8"><title>발송 흐름</title><h1>발송 흐름</h1><main></main>
<script>
const main = document.querySelector('main');
async function start() {
    const token = new URLSearchParams(location.hash.slice(1)).get('token');
    if (token) {
        await fetch('/api/login', { method: 'POST', body: token });
        history.replaceState(null, '', location.pathname);
    }
    const answer = await fetch('/api/schedule');
    if (!answer.ok) { main.textContent = '로그인이 필요합니다'; return; }
    const { start, day } = await answer.json();
    const shown = ${String(shifts)} ? '00:00' : start;
    main.innerHTML = '<section aria-label="예약 설정"><label>시작 시간 <input type="time"></label>' +
        '<p class="summary">매주 <b></b>요일 <span></span>에 보냅니다</p><button>저장</button></section>';
    const input = main.querySelector('input'), button = main.querySelector('button');
    input.value = shown; button.disabled = ${String(!enables)};
    main.querySelector('b').textContent = day; main.querySelector('span').textContent = shown;
    input.oninput = () => { button.disabled = input.value === start; };
}
start();
</script></html>`;

/** Shows a stored schedule at `/flow`. Only a token in the hash of the address opens it. */
export async function startFlow(token: string): Promise<FlowApp> {
    const mistakes: FlowMistakes = {};
    const requests: string[] = [];
    const server = createServer((request, response) => {
        const { url = '/', headers } = request;
        requests.push([url, headers.referer ?? ''].join(' '));
        const signedIn = headers.cookie === 'session=1';
        if (url === '/api/login') {
            let body = '';
            request.setEncoding('utf8');
            request.on('data', (chunk) => (body += String(chunk)));
            request.on('end', () => {
                const right = body === token;
                const cookie = right ? { 'set-cookie': 'session=1; HttpOnly; Path=/' } : {};
                response.writeHead(right ? 204 : 401, cookie).end();
            });
        } else if (url === '/api/schedule') {
            response.writeHead(signedIn ? 200 : 401, { 'content-type': 'application/json' });
            response.end(signedIn ? JSON.stringify({ start: '09:30', day: '화' }) : '{}');
        } else {
            response.writeHead(200, { 'content-type': 'text/html;charset=UTF-8' });
            response.end(page(mistakes));
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected a port');
    const origin = 'http://127.0.0.1:' + String(address.port);
    return {
        origin,
        token,
        mistakes,
        requests,
        entry: `${origin}/#token=${token}`,
        async close() {
            server.closeAllConnections();
            server.close();
            await once(server, 'close');
        },
    };
}
