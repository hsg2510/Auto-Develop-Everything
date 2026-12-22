// Page frame shared by the museum and its member portal.
export const style = `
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

export interface Frame {
    readonly title: string;
    readonly body: string;
    readonly script: string;
    readonly front?: boolean;
    // Markup at the end of the header, such as a login link.
    readonly account?: string;
    readonly styles?: string;
}
export function frame(page: Frame): string {
    const { title, body, script, front = false, account = '', styles = '' } = page;
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${title}</title>
 <meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}${styles}</style>
 <body><header><span>MULBIT MUSEUM</span>${front ? '서울 · 한강' : '<a href="/">첫 화면</a>'}${account}</header>
 <main><h1>${title}</h1>${body}<p role="status"></p></main>
 <script type="module" src="${script}"></script></body></html>`;
}
/** Front page: one link for each room, then the recommendation of the month. */
export function entrance(rooms: Iterable<readonly [url: string, name: string]>): string {
    const nav = Array.from(
        rooms,
        ([url, name]) => `<a href="${url}">${name}<span aria-hidden="true">↗</span></a>`
    ).join('');
    return `<p>강변의 작은 전시장에서 작품과 사람을 잇습니다.</p><nav aria-label="서비스">${nav}</nav><aside><h2>이번 달 추천</h2><a href="/gallery">전시 둘러보기</a></aside>`;
}
