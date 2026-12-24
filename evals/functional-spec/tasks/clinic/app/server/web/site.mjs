import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { esc } from './html.mjs';
import { homeOf } from './layout.mjs';
import { Refusal } from './refusal.mjs';

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp(`^${source.replaceAll('.', String.raw`\.`)}$`, 'u');
    return (path) => {
        const found = expression.exec(path);
        if (!found) return;
        return Object.fromEntries(
            names.map((name, at) => [name, decodeURIComponent(found[at + 1])])
        );
    };
}
async function formOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString()));
}
function sessionsBy() {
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

/**
 * 주소 표를 받아 화면을 보내는 작은 서버.
 * 주소마다 [방법, 주소, 볼 수 있는 역할들, 답하는 함수]를 적는다. 역할이 없으면 누구나 본다.
 */
export function createSite({ routes, render, userOf }) {
    const pages = routes.map(([method, pattern, roles, answer]) => ({
        method,
        match: matcher(pattern),
        roles,
        answer,
    }));
    const sessionOf = sessionsBy();
    const find = (method, path) => {
        for (const page of pages) {
            const parameters = page.method === method ? page.match(path) : undefined;
            if (parameters) return { ...page, params: parameters };
        }
        return;
    };
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const session = sessionOf(request, response);
        const user = userOf(session);
        const send = (status, body) => {
            const { notice } = session;
            session.notice = '';
            response.writeHead(status, { 'content-type': 'text/html;charset=utf-8' });
            response.end(render({ body, notice, user }));
        };
        const go = (to) => response.writeHead(303, { location: to }).end();
        const download = (name, text, type = 'text/csv') => {
            const headers = { 'content-type': `${type};charset=utf-8` };
            if (name) headers['content-disposition'] = `attachment; filename="${name}"`;
            response.writeHead(200, headers).end(text);
        };
        const say = (text) => {
            session.notice = text;
        };
        const refuse = ({ message, status }) => {
            if (request.method !== 'POST') {
                const home = user ? homeOf(user) : '/login';
                return send(status, `<h1>${esc(message)}</h1><a href="${home}">처음으로</a>`);
            }
            say(message);
            const back = request.headers.referer ? new URL(request.headers.referer) : undefined;
            return go(back ? back.pathname + back.search : homeOf(user));
        };
        try {
            const page = find(request.method, url.pathname);
            if (!user && page?.roles) return go('/login');
            if (!page) return send(404, '<h1>없는 화면입니다</h1>');
            if (page.roles && !page.roles.includes(user.role))
                throw new Refusal('볼 수 없는 화면입니다', 403);
            const form = request.method === 'POST' ? await formOf(request) : {};
            const { params, answer } = page;
            const tools = { say, go, download };
            const body = answer({ params, query: url.searchParams, form, session, user, ...tools });
            if (!response.headersSent) send(200, body);
        } catch (error) {
            if (error instanceof Refusal) return refuse(error);
            console.error(error);
            send(500, '<h1>문제가 생겼습니다</h1>');
        }
        return;
    });
}
