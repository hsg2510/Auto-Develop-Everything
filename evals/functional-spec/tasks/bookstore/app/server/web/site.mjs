import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { Refusal } from '../core/refusal.mjs';
import { esc } from './html.mjs';

const GROUPS = {
    any: { roles: ['customer', 'keeper', 'packer'], refusal: '' },
    customer: { roles: ['customer'], refusal: '손님만 쓸 수 있습니다' },
    staff: { roles: ['keeper', 'packer'], refusal: '직원만 볼 수 있습니다' },
    keeper: { roles: ['keeper'], refusal: '책방지기만 볼 수 있습니다' },
};

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp(`^${source}$`, 'u');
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

/** 브라우저마다 세션을 하나씩 메모리에 둔다. */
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
function check(group, user) {
    const { roles, refusal } = GROUPS[group];
    if (user && !roles.includes(user.role)) throw new Refusal(refusal, 403);
}

/**
 * 주소 표를 받아 화면을 보내는 작은 서버.
 * 줄마다 [방식, 주소, 쓸 수 있는 사람, 답하는 함수]를 적는다.
 */
export function createSite({ routes, layout, userOf }) {
    const table = routes.map(([method, pattern, group, answer]) => ({
        method,
        match: matcher(pattern),
        group,
        answer,
    }));
    const sessionOf = createSessions();

    async function respond({ request, url, session, user, send, go, say }) {
        for (const { method, match, group, answer } of table) {
            const parameters = method === request.method ? match(url.pathname) : undefined;
            if (!parameters) continue;
            if (!user && url.pathname !== '/login') return go('/login');
            check(group, user);
            const form = method === 'POST' ? await formOf(request) : new URLSearchParams();
            const query = url.searchParams;
            const result = answer({ params: parameters, query, form, session, user, say, go });
            if (result !== undefined) send(200, result);
            return;
        }
        return send(404, '<h1>없는 화면입니다</h1><p><a href="/">책 고르기로</a></p>');
    }
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const session = sessionOf(request, response);
        const user = userOf(session);
        const send = (status, result) => {
            if (typeof result !== 'string') {
                response.writeHead(status, {
                    'content-type': 'text/csv;charset=utf-8',
                    'content-disposition': `attachment; filename="${result.name}"`,
                });
                response.end(result.csv);
                return;
            }
            const { notice } = session;
            session.notice = '';
            response.writeHead(status, { 'content-type': 'text/html;charset=utf-8' });
            response.end(layout({ body: result, notice, user }));
        };
        const say = (text) => {
            session.notice = text;
        };
        const go = (to) => {
            response.writeHead(303, { location: to }).end();
        };
        try {
            await respond({ request, url, session, user, send, go, say });
        } catch (error) {
            if (!(error instanceof Refusal)) {
                console.error(error);
                send(500, '<h1>문제가 생겼습니다</h1>');
            } else if (request.method === 'POST' && error.status === 400) {
                session.notice = error.message;
                const back = request.headers.referer ? new URL(request.headers.referer) : undefined;
                go(back ? back.pathname + back.search : '/');
            } else {
                send(error.status, `<h1>${esc(error.message)}</h1><p><a href="/">처음으로</a></p>`);
            }
        }
    });
}
