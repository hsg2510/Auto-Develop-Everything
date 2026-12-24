import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/** 사용자에게 이유를 알려 주고 거부한다. */
export class Refusal extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(value) {
    return String(value).replaceAll(/[&<>"']/gu, (sign) => entities[sign]);
}
export function won(value) {
    return value.toLocaleString('ko') + '원';
}

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp('^' + source + '$', 'u');
    return (path) => {
        const found = expression.exec(path);
        if (!found) return;
        return Object.fromEntries(names.map((name, at) => [name, decodeURIComponent(found[at + 1])]));
    };
}
async function formOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
}

/** 주소 표를 받아 화면을 보내는 작은 서버. 세션은 메모리에만 둔다. */
export function createSite({ routes, layout, userOf }) {
    const table = routes.map(([method, pattern, answer]) => ({
        method,
        match: matcher(pattern),
        answer,
    }));
    const sessions = new Map();
    const sessionOf = (request, response) => {
        const known = /(?:^|;\s*)sid=([\w-]+)/u.exec(request.headers.cookie ?? '')?.[1];
        const found = sessions.get(known);
        if (found) return found;
        const id = randomUUID();
        const session = { notice: '' };
        sessions.set(id, session);
        response.setHeader('set-cookie', `sid=${id}; Path=/; HttpOnly; SameSite=Lax`);
        return session;
    };
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const session = sessionOf(request, response);
        const user = userOf(session);
        const send = (status, body) => {
            const { notice } = session;
            session.notice = '';
            response.writeHead(status, { 'content-type': 'text/html;charset=utf-8' });
            response.end(layout({ body, notice, user, path: url.pathname }));
        };
        const go = (to) => {
            response.writeHead(303, { location: to }).end();
        };
        try {
            for (const { method, match, answer } of table) {
                const params = method === request.method ? match(url.pathname) : undefined;
                if (!params) continue;
                if (!user && url.pathname !== '/login') return go('/login');
                const form = method === 'POST' ? await formOf(request) : {};
                const say = (text) => {
                    session.notice = text;
                };
                const body = answer({ params, query: url.searchParams, form, session, user, say, go });
                if (body !== undefined && !response.headersSent) send(200, body);
                return;
            }
            send(404, '<h1>없는 화면입니다</h1>');
        } catch (error) {
            if (!(error instanceof Refusal)) {
                console.error(error);
                send(500, '<h1>문제가 생겼습니다</h1>');
            } else if (request.method === 'POST') {
                session.notice = error.message;
                const back = request.headers.referer;
                go(back ? new URL(back).pathname + new URL(back).search : '/');
            } else send(error.status, `<h1>${esc(error.message)}</h1><a href="/">처음으로</a>`);
        }
    });
}
