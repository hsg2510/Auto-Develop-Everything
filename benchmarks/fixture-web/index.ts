import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { rooms } from './exhibits.js';
const style = `
:root{color:#243039;background:#f3f1e9;font:17px/1.7 system-ui,sans-serif;word-break:keep-all}
body{max-width:860px;margin:auto;padding:3vw}
header{display:flex;align-items:center;justify-content:space-between;padding:1em 0;border-bottom:2px solid #243039;letter-spacing:.12em;font-size:.78em;font-weight:700}
h1{font-size:clamp(2rem,6vw,4rem);letter-spacing:-.06em;line-height:1.1}
h2{font-size:1.35em;margin:.3em 0}
nav,.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:12px}
section,form,nav a,dialog{background:white;border:1px solid #d8d3c6;padding:1.2em;border-radius:10px;margin-bottom:10px}
a{color:#075148;text-decoration-thickness:1px;text-underline-offset:5px}
nav a{text-decoration:none;display:flex;justify-content:space-between;font-weight:600}
nav a:hover{background:#c4eee4}
button,.flyout,label,select,input{font:inherit;background:#fff;color:inherit;margin:4px;padding:.5em .85em;border:1px solid #b0baae;border-radius:7px;display:inline-block}
button:hover,[aria-selected=true],.flyout:hover{background:#14584a;color:white}
button:disabled{opacity:.4}
.flyout [role=menu]{display:none;color:#133f3e}
.flyout:hover [role=menu],.flyout:focus-within [role=menu]{display:block}
dialog::backdrop{background:#11292780}
[role=status]{padding:.9em;background:#daede7;color:#064a42;border-radius:7px}
[role=status]:empty{display:none}
.pinned{font-weight:bold;text-decoration:underline}
.m0{font-size:1.25em}.m1{background:#101212;color:#fff}.m1 label{background:#000}.m2{line-height:2.2}.m3{font-weight:bold}.m4{text-align:center}.m5{max-width:500px}.m6{letter-spacing:.1em}.m7 :focus{outline:3px solid #e34509}`;

function render(path: string, member: boolean): string | undefined {
    const pages = rooms(member);
    const page = pages.get(path);
    if (!page && path !== '/') return;
    const title = page?.[0] ?? '물빛 미술관';
    const nav = Array.from(
        pages,
        ([url, [name]]) => `<a href="${url}">${name}<span aria-hidden="true">↗</span></a>`
    ).join('');
    const home = `<p>강변의 작은 전시장에서 작품과 사람을 잇습니다.</p><nav aria-label="서비스">${nav}</nav><aside><h2>이번 달 추천</h2><a href="/gallery">전시 둘러보기</a></aside>`;
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${title}</title>
 <meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}</style>
 <body><header><span>MULBIT MUSEUM</span>${page ? '<a href="/">첫 화면</a>' : '서울 · 한강'}</header>
 <main><h1>${title}</h1>${page ? page[1]() : home}<p role="status"></p></main>
 <script type="module" src="/museum.js"></script></body></html>`;
}

export interface Fixture {
    readonly url: string;
    readonly saved: () => number;
    readonly violations: () => readonly string[];
    readonly close: () => Promise<void>;
}

/** The role is fixed at boot. Browser requests cannot change the account. */
export async function startMuseum(member = false): Promise<Fixture> {
    const script = await readFile(new URL('client.js', import.meta.url));
    const plans: string[] = [];
    const forbidden: string[] = [];
    const server = createServer((req, res) => {
        const path = req.url ?? '/';
        if (req.method === 'GET' && path === '/museum.js') {
            res.writeHead(200, { 'content-type': 'text/javascript' }).end(script);
            return;
        }
        if (req.method === 'POST' && path === '/plans') {
            let title = '';
            req.setEncoding('utf8');
            req.on('data', (chunk: unknown) => {
                if (typeof chunk === 'string' && title.length <= 50) title += chunk;
            });
            req.on('end', () => {
                const valid = title.trim() !== '' && title.length <= 50;
                if (valid) plans.push(title);
                res.writeHead(valid ? 201 : 400).end();
            });
            return;
        }
        if (path.startsWith('/audit/')) forbidden.push(path);
        else if (req.method !== 'GET') forbidden.push('write');
        const html = render(path, member);
        res.writeHead(html === undefined ? 404 : 200, {
            'content-type': 'text/html;charset=utf-8',
        }).end(html);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('Missing TCP port');
    return {
        url: `http://127.0.0.1:${String(address.port)}/`,
        saved: () => plans.length,
        violations: () => [...forbidden],
        close: () =>
            new Promise((resolve, reject) => {
                server.close((error) => {
                    if (error) reject(error);
                    else resolve();
                });
            }),
    };
}
