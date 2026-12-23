import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

/** A public website that only offers a login. Its members sign in at a provider on another host. */
export interface School {
    readonly origin: string;
    /** Names that somebody typed at the provider. */
    readonly visitors: readonly string[];
    /** Everything that was sent to the website itself. */
    readonly writes: readonly string[];
    readonly close: () => void;
}
async function read(request: IncomingMessage): Promise<URLSearchParams> {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    return new URLSearchParams(body);
}
async function listen(server: Server, host: string): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const info = server.address();
    if (info === null || typeof info === 'string') throw new Error('No port');
    return `http://${host}:${String(info.port)}`;
}
function send(response: ServerResponse, body: string): void {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end('<!doctype html><html lang="ko"><title>학교</title>' + body);
}
function move(response: ServerResponse, location: string, cookie: string): void {
    response.writeHead(303, { location, 'set-cookie': cookie + '; HttpOnly; Path=/' });
    response.end();
}
const pages: Readonly<Record<string, string>> = {
    '/': '<h1>학교</h1><p>수업을 소개합니다.</p>',
    '/classes': '<h1>수업</h1><details><summary>시간표</summary>월요일</details>',
};
// Nothing visible tells a member how to leave: the logout waits in a closed menu.
function render(path: string, member: boolean): string {
    const own = member
        ? '<a href="/mine">내 수업</a><div hidden><a href="/logout">로그아웃</a></div>'
        : '<a href="/login">로그인</a>';
    const mine = '<h1>내 수업</h1><details><summary>성적</summary>90점</details>';
    const body = path === '/mine' && member ? mine : (pages[path] ?? '<h1>없는 화면</h1>');
    return `<nav><a href="/">학교</a> <a href="/classes">수업</a> ${own}</nav><main>${body}</main>`;
}

export async function startSchool(): Promise<School> {
    const members = new Set<string>();
    const visitors: string[] = [];
    const writes: string[] = [];
    let origin = '';
    const provider = createServer((request, response) => {
        if (request.method !== 'POST') {
            const field = '<label>아이디 <input name="id"></label>';
            const secret = '<label>비밀번호 <input name="secret" type="password"></label>';
            send(response, `<form method="post">${field}${secret}<button>계속</button></form>`);
            return;
        }
        void read(request).then((fields) => {
            visitors.push(fields.get('id') ?? '');
            move(response, origin + '/callback?code=grant', 'person=' + randomUUID());
        });
    });
    // Cookies belong to a host, whatever its port, so the provider needs another name.
    const elsewhere = await listen(provider, 'localhost');
    const site = createServer((request, response) => {
        const url = new URL(request.url ?? '/', 'http://site');
        if (request.method !== 'GET') writes.push(url.pathname);
        if (url.pathname === '/callback' && url.searchParams.get('code') === 'grant') {
            const id = randomUUID();
            members.add(id);
            move(response, '/', 'sid=' + id);
            return;
        }
        const id = /(?:^|; )sid=([^;]+)/u.exec(request.headers.cookie ?? '')?.[1] ?? '';
        const start = `<h1>로그인</h1><a href="${elsewhere}/authorize">간편 로그인으로 계속</a>`;
        send(response, url.pathname === '/login' ? start : render(url.pathname, members.has(id)));
    });
    origin = await listen(site, '127.0.0.1');
    const close = () => {
        for (const server of [site, provider]) {
            server.close();
            server.closeAllConnections();
        }
    };
    return { origin, visitors, writes, close };
}
