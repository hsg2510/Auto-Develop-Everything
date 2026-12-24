import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

/** 사용자에게 이유를 알려 주고 거부한다. */
export class Refusal extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
const TYPES = {
    html: 'text/html;charset=utf-8',
    script: 'text/javascript;charset=utf-8',
    csv: 'text/csv;charset=utf-8',
};
/** 화면이 아니라 파일로 보낼 내용 */
export class Download {
    constructor(body, type, name) {
        this.body = body;
        this.headers = { 'content-type': TYPES[type] };
        if (name) this.headers['content-disposition'] = `attachment; filename="${name}"`;
    }
}

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll('.', '\\.').replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp('^' + source + '$', 'u');
    return (path) => {
        const found = expression.exec(path);
        if (!found) return;
        return Object.fromEntries(names.map((name, at) => [name, found[at + 1]]));
    };
}
async function formOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return new URLSearchParams(Buffer.concat(chunks).toString());
}
function createSessions() {
    const sessions = new Map();
    return (request, response) => {
        const known = /(?:^|;\s*)sid=([\w-]+)/u.exec(request.headers.cookie ?? '')?.[1];
        const found = sessions.get(known);
        if (found) return found;
        const id = randomUUID();
        const session = { notice: '' };
        sessions.set(id, session);
        response.setHeader('set-cookie', `sid=${id}; Path=/; HttpOnly; SameSite=Lax`);
        return session;
    };
}

/** 주소 표를 받아 화면을 보내는 작은 서버. 세션은 메모리에만 둔다. */
export function createSite({ routes, layout, userOf, open }) {
    const table = routes.map(({ method, path, answer }) => ({
        method,
        match: matcher(path),
        answer,
    }));
    const sessionOf = createSessions();
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const session = sessionOf(request, response);
        const user = userOf(session);
        const send = (status, body) => {
            const { notice } = session;
            session.notice = '';
            response.writeHead(status, { 'content-type': TYPES.html });
            response.end(layout({ body, notice, user }));
        };
        const go = (to) => {
            response.writeHead(303, { location: to }).end();
        };
        const refuse = (error) => {
            if (request.method !== 'POST')
                return send(
                    error.status,
                    `<h1>${error.message}</h1><p><a href="/">처음으로</a></p>`
                );
            session.notice = error.message;
            const back = request.headers.referer;
            go(back ? new URL(back).pathname + new URL(back).search : '/');
        };
        try {
            for (const { method, match, answer } of table) {
                const params = method === request.method ? match(url.pathname) : undefined;
                if (!params) continue;
                if (!user && !open.includes(url.pathname)) return go('/login');
                const form = method === 'POST' ? await formOf(request) : new URLSearchParams();
                const say = (text) => {
                    session.notice = text;
                };
                const body = answer({
                    params,
                    query: url.searchParams,
                    form,
                    session,
                    user,
                    say,
                    go,
                });
                if (body instanceof Download) response.writeHead(200, body.headers).end(body.body);
                else if (body !== undefined && !response.headersSent) send(200, body);
                return;
            }
            send(404, '<h1>없는 화면입니다</h1>');
        } catch (error) {
            if (error instanceof Refusal) return refuse(error);
            console.error(error);
            send(500, '<h1>문제가 생겼습니다</h1>');
        }
    });
}
