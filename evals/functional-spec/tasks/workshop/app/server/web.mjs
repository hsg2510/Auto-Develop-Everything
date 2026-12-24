import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { may } from './access.mjs';
import { esc } from './html.mjs';

/** 사용자에게 이유를 알려 주고 거부한다. */
export class Refusal extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
const types = { '.js': 'text/javascript;charset=utf-8', '.css': 'text/css;charset=utf-8' };
const publicFolder = path.join(import.meta.dirname, '../public');

function matcher(pattern) {
    const names = [];
    const source = pattern.replaceAll(/:(\w+)/gu, (_all, name) => {
        names.push(name);
        return '([^/]+)';
    });
    const expression = new RegExp('^' + source + '$', 'u');
    return (address) => {
        const found = expression.exec(address);
        if (!found) return;
        return Object.fromEntries(
            names.map((name, at) => [name, decodeURIComponent(found[at + 1])])
        );
    };
}
async function bodyOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    if (request.headers['content-type']?.startsWith('application/json')) {
        return { form: JSON.parse(text || '{}'), fields: new URLSearchParams() };
    }
    const fields = new URLSearchParams(text);
    return { form: Object.fromEntries(fields), fields };
}
async function sendPublic(name, response) {
    const type = types[path.extname(name)];
    const content = type && (await readFile(path.join(publicFolder, name)).catch(() => {}));
    if (!content) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(content);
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
/**
 * 주소 표의 한 줄은 [방법, 주소, 답하는 함수, 필요한 권한]이다.
 * 권한이 'open'이면 로그인하지 않아도 연다.
 */
export function createSite({ routes, layout, userOf }) {
    const table = routes.map(([method, pattern, answer, need]) => ({
        method,
        match: matcher(pattern),
        answer,
        need,
    }));
    const sessionOf = createSessions();
    return createServer(async (request, response) => {
        const url = new URL(request.url, 'http://localhost');
        const asset = /^\/public\/([\w.-]+)$/u.exec(url.pathname);
        if (asset) return sendPublic(asset[1], response);
        const session = sessionOf(request, response);
        const user = userOf(session);
        const viaScript = request.headers['content-type']?.startsWith('application/json');
        const say = (text) => {
            session.notice = text;
        };
        const go = (to) => {
            response.writeHead(303, { location: to }).end();
        };
        const sendJson = (status, value) => {
            response.writeHead(status, { 'content-type': 'application/json;charset=utf-8' });
            response.end(JSON.stringify(value));
        };
        const sendPage = (status, page) => {
            const { notice } = session;
            session.notice = '';
            response.writeHead(status, { 'content-type': 'text/html;charset=utf-8' });
            response.end(layout({ page, notice, user, path: url.pathname }));
        };
        const reply = (answer) => {
            if (answer === undefined || response.headersSent) return;
            if (answer.json) return sendJson(200, answer.json);
            if (!answer.file) return sendPage(200, answer);
            response.writeHead(200, {
                'content-type': answer.file.type,
                ...(answer.file.name && {
                    'content-disposition': `attachment; filename="${answer.file.name}"`,
                }),
            });
            response.end(answer.file.text);
        };
        const refuse = (error) => {
            if (viaScript) return sendJson(error.status, { error: error.message });
            if (request.method === 'POST') {
                say(error.message);
                const back = request.headers.referer;
                return go(back ? new URL(back).pathname + new URL(back).search : '/');
            }
            sendPage(error.status, {
                title: error.message,
                body: `<h1>${esc(error.message)}</h1><p><a href="/">첫 화면으로</a></p>`,
            });
        };
        try {
            for (const { method, match, answer, need } of table) {
                const params = method === request.method ? match(url.pathname) : undefined;
                if (!params) continue;
                if (!user && need !== 'open') return go('/login');
                if (need && need !== 'open' && !may(user, need)) {
                    say('운영진만 여는 화면입니다.');
                    return go('/');
                }
                const body = method === 'POST' ? await bodyOf(request) : {};
                const context = { params, query: url.searchParams, session, user, say, go };
                return reply(answer({ ...context, ...body }));
            }
            if (!user) return go('/login');
            throw new Refusal('찾는 화면이 여기에는 없네요', 404);
        } catch (error) {
            if (error instanceof Refusal) return refuse(error);
            console.error(error);
            sendPage(500, { title: '문제', body: '<h1>문제가 생겼습니다</h1>' });
        }
    });
}
