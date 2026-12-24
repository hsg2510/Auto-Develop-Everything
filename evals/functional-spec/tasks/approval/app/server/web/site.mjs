import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { esc } from './html.mjs';
import { Refusal } from './refusal.mjs';

const assets = { '/form.js': 'text/javascript', '/style.css': 'text/css' };
const folder = path.join(import.meta.dirname, '../public');

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp(`^${source}$`, 'u');
    return (pathname) => {
        const found = expression.exec(pathname);
        if (!found) return;
        return Object.fromEntries(names.map((name, at) => [name, found[at + 1]]));
    };
}
async function formOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return new URLSearchParams(Buffer.concat(chunks).toString());
}
function sessionKeeper() {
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
/** 거부된 화면은 이유를 보여 주고, 거부된 조작은 하던 화면으로 돌려보낸다. */
function refuse(error, { request, session, send, go }) {
    if (!(error instanceof Refusal)) {
        console.error(error);
        return send(500, '<h1>문제가 생겼습니다</h1>');
    }
    if (request.method !== 'POST')
        return send(error.status, `<h1>${esc(error.message)}</h1><p><a href="/">처음으로</a></p>`);
    session.notice = error.message;
    const back = request.headers.referer;
    go(back ? new URL(back).pathname + new URL(back).search : '/');
}

/** 주소 표를 받아 화면을 보내는 작은 서버. 세션은 메모리에만 둔다. */
export function createSite({ routes, layout, userOf, allow }) {
    const paths = routes.map(([method, pattern, answer]) => ({
        method,
        match: matcher(pattern),
        answer,
    }));
    const sessionOf = sessionKeeper();

    async function answer(request, url, tools) {
        const { user, send, go } = tools;
        if (!user && url.pathname !== '/login')
            return go(`/login?next=${encodeURIComponent(url.pathname + url.search)}`);
        if (user) allow(user, request.method, url.pathname);
        for (const { method, match, answer: work } of paths) {
            const found = method === request.method ? match(url.pathname) : undefined;
            if (!found) continue;
            const form = method === 'POST' ? await formOf(request) : new URLSearchParams();
            const body = work({
                ...tools,
                params: found,
                query: url.searchParams,
                form: Object.fromEntries(form),
                list: (name) => form.getAll(name),
            });
            if (body !== undefined) send(200, body);
            return;
        }
        send(404, '<h1>없는 화면입니다</h1><p><a href="/">처음으로</a></p>');
    }
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        if (Object.hasOwn(assets, url.pathname)) {
            response.setHeader('content-type', `${assets[url.pathname]};charset=utf-8`);
            return response.end(await readFile(path.join(folder, url.pathname)));
        }
        const session = sessionOf(request, response);
        const user = userOf(session);
        const tools = {
            request,
            session,
            user,
            send(status, body) {
                const { notice } = session;
                session.notice = '';
                response.writeHead(status, { 'content-type': 'text/html;charset=utf-8' });
                response.end(layout({ body, notice, user }));
            },
            say(text) {
                session.notice = text;
            },
            go(to) {
                response.writeHead(303, { location: to }).end();
            },
            file(name, type, text) {
                const encoded = encodeURIComponent(name);
                response.writeHead(200, {
                    'content-type': `${type};charset=utf-8`,
                    'content-disposition': `attachment; filename*=UTF-8''${encoded}`,
                });
                response.end(text);
            },
        };
        try {
            await answer(request, url, tools);
        } catch (error) {
            refuse(error, tools);
        }
    });
}
