import { once } from 'node:events';
import { createServer, type IncomingMessage, type Server } from 'node:http';

const links = [
    ['/lessons/clay', '도자기 수업'],
    ['/lessons/paint', '그림 수업'],
    ['/consult', '상담 신청'],
    ['/trial', '체험 신청'],
    ['/reviews', '확인하고 고르는 후기'],
    ['/questions', '자주 묻는 질문'],
    ['/guestbook', '방명록'],
] as const;
const post = (url: string, done: string) =>
    `fetch('${url}',{method:'POST'}).then(()=>{document.querySelector('output').textContent='${done}'})`;
function lesson(id: string, name: string): string {
    return `<h1>${name}</h1><button onclick="${post('/likes/' + id, '찜한 수업입니다')}">찜하기</button>
<button onclick="document.querySelector('#size').hidden=false">크기 보기</button><p id="size" hidden>90분</p>
<button onclick="${post('/orders/' + id, '주문했습니다')}">바로 구매</button>`;
}
// The service hands out the form on request. Its button stands outside and checks nothing.
const guestForm = `<form id="note"><input name="nick" placeholder="작성자"><input type="password" name="secret" placeholder="비밀번호">
<textarea name="body" placeholder="남길 말"></textarea></form><button onclick="${post('/guestbook/notes', '남겼습니다')}">등록</button>`;
const pages: Readonly<Record<string, string>> = {
    '/': '<h1>공방</h1>',
    '/lessons/clay': lesson('clay', '도자기 수업'),
    '/lessons/paint': lesson('paint', '그림 수업'),
    '/consult': `<h1>상담 신청</h1><form aria-label="상담" method="post" action="/consults">
<label>제목 <input name="title" required maxlength="40"></label><button>상담 신청</button></form>`,
    '/consult/done': '<h1>접수했습니다</h1>',
    '/trial': `<h1>체험 신청</h1><form aria-label="체험" method="post" action="/trials">
<label>제목 <input name="title" required maxlength="40"></label>
<label>전화 <input type="tel" name="phone" required></label><button>체험 신청</button></form>`,
    '/reviews': `<h1>후기</h1><ul><li>좋았어요 <button onclick="${post('/reviews/1/remove', '')}">삭제</button></li></ul>`,
    '/guestbook': `<h1>방명록</h1><button onclick="fetch('/guestbook/form',{method:'POST'}).then((r)=>r.text()).then((t)=>{document.querySelector('#box').innerHTML=t})">글쓰기</button><div id="box"></div>`,
    '/questions':
        '<h1>질문</h1><details><summary>환불이 되나요?</summary>7일 안에 가능합니다.</details>',
};
const footer = `<footer><button onclick="${post('/logout', '')}">로그아웃</button></footer>`;
function render(path: string, body: string, design: string): string {
    const menu = links.map(([url, name]) => `<a href="${url}">${name}</a>`).join(' ');
    return `<!doctype html><html lang="ko"><title>공방</title><link rel="stylesheet" href="${design}/look.css">
<nav aria-label="메뉴">${menu}</nav><main>${body}<output></output></main>
<div class="cover"></div>${path === '/guestbook' ? '' : footer}</html>`;
}
async function read(request: IncomingMessage): Promise<string> {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    return decodeURIComponent(body.replaceAll('+', ' '));
}
async function listen(server: Server): Promise<string> {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const info = server.address();
    if (info === null || typeof info === 'string') throw new Error('No port');
    return 'http://127.0.0.1:' + String(info.port);
}

export interface Salon {
    readonly origin: string;
    /** Host of the style sheet. Without it an invisible layer covers the whole page. */
    readonly designHost: string;
    /** Everything that was sent to the service, in order. */
    readonly writes: readonly string[];
    readonly close: () => void;
}
/** A public website whose controls reach real people: requests, orders and reviews of others. */
export async function startSalon(): Promise<Salon> {
    const writes: string[] = [];
    const looks = createServer((_request, response) => {
        response.writeHead(200, { 'content-type': 'text/css' }).end('.cover{display:none}');
    });
    const design = await listen(looks);
    const cover = '<style>.cover{position:fixed;inset:0;z-index:9}</style>';
    const web = createServer((request, response) => {
        const path = request.url ?? '/';
        const body = pages[path];
        if (request.method === 'POST')
            void read(request).then((sent) => {
                writes.push([path, sent].filter(Boolean).join(' '));
                if (path === '/guestbook/form') {
                    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
                    response.end(guestForm);
                    return;
                }
                const form = path === '/consults' || path === '/trials';
                response
                    .writeHead(form ? 303 : 204, form ? { location: '/consult/done' } : {})
                    .end();
            });
        else
            response
                .writeHead(body === undefined ? 404 : 200, {
                    'content-type': 'text/html; charset=utf-8',
                })
                .end(cover + render(path, body ?? '<h1>없음</h1>', design));
    });
    const origin = await listen(web);
    const close = () => {
        web.close();
        looks.close();
    };
    return { origin, designHost: new URL(design).host, writes, close };
}
