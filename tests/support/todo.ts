import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';

/** Mistakes that a developer could make. Each one breaks something the document promises. */
export interface Mistakes {
    /** Shows a new entry without storing it. */
    forgets?: boolean;
    /** Stores an entry once for every click. */
    repeats?: boolean;
    /** Answers a deletion with an error. */
    crashes?: boolean;
    /** Returns the stored entries in another order than they were added. */
    reorders?: boolean;
}
export interface TodoApp {
    readonly url: string;
    readonly entries: () => readonly string[];
    readonly mistakes: Mistakes;
    readonly close: () => Promise<void>;
}
const page = (repeats: boolean) => `<!doctype html><html lang="ko"><meta charset="utf-8">
<title>할 일</title><style>body{font:16px sans-serif;max-width:40rem;margin:2rem auto}
li{display:flex;gap:1rem;overflow-wrap:anywhere}</style>
<h1>할 일</h1><form aria-label="새 할 일"><label>제목 <input name="title" maxlength="100"></label>
<button>추가</button></form><p role="status"></p><ul aria-label="할 일 목록"></ul>
<script>
const form = document.querySelector('form'), field = form.title, list = document.querySelector('ul');
const status = document.querySelector('[role=status]');
function show(title) {
    const item = document.createElement('li'), text = document.createElement('span');
    const remove = document.createElement('button');
    text.textContent = title; remove.textContent = '삭제';
    remove.onclick = async () => {
        const answer = await fetch('/api/todos/' + encodeURIComponent(title), { method: 'DELETE' });
        if (answer.ok) item.remove(); else status.textContent = '삭제하지 못했습니다';
    };
    item.append(text, remove); list.append(item);
}
let sending = false;
form.onsubmit = async (event) => {
    event.preventDefault();
    const title = field.value.trim();
    if (title === '') { status.textContent = '제목을 입력하세요'; return; }
    if (sending && !${String(repeats)}) return;
    sending = true;
    const answer = await fetch('/api/todos', { method: 'POST', body: title });
    sending = false;
    if (!answer.ok) return;
    show(title); field.value = ''; status.textContent = '';
};
fetch('/api/todos').then((answer) => answer.json()).then((all) => all.forEach(show));
</script></html>`;

async function bodyOf(request: IncomingMessage): Promise<string> {
    let body = '';
    request.setEncoding('utf8');
    for await (const chunk of request) if (typeof chunk === 'string') body += chunk;
    return body;
}

/** A small to-do service that is developed and tested like any other project. */
export async function startTodo(mistakes: Mistakes = {}): Promise<TodoApp> {
    const entries: string[] = [];
    const answer = async (request: IncomingMessage, response: ServerResponse) => {
        const { method = 'GET', url = '/' } = request;
        const json = { 'content-type': 'application/json' };
        if (method === 'POST') {
            const title = await bodyOf(request);
            if (mistakes.forgets !== true) entries.push(title);
            response.writeHead(201).end();
        } else if (method === 'DELETE') {
            const at = entries.indexOf(decodeURIComponent(url.slice('/api/todos/'.length)));
            if (at !== -1 && mistakes.crashes !== true) entries.splice(at, 1);
            response.writeHead(mistakes.crashes === true ? 500 : 204).end();
        } else if (url === '/api/todos') {
            const all = mistakes.reorders === true ? entries.toReversed() : entries;
            response.writeHead(200, json).end(JSON.stringify(all));
        } else if (url === '/todos') {
            const html = { 'content-type': 'text/html;charset=utf-8' };
            response.writeHead(200, html).end(page(mistakes.repeats === true));
        } else response.writeHead(404).end();
    };
    const server = createServer((request, response) => {
        answer(request, response).catch(() => response.destroy());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Expected a port');
    return {
        url: `http://127.0.0.1:${String(address.port)}/todos`,
        entries: () => [...entries],
        mistakes,
        close: async () => {
            const closed = once(server, 'close');
            server.close();
            server.closeAllConnections();
            await closed;
        },
    };
}
