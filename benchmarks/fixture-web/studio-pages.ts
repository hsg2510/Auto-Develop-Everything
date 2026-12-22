// Pages of the exhibition design studio. Every change on them stays in the browser.

/** The whole design system: five sizes, six colours, one spacing scale, two radii. */
const style = `
:root{--ink:#1f2a30;--muted:#5c6a70;--brand:#0f5c52;--paper:#f5f3ec;--surface:#ffffff;--line:#cfd6d0;
--small:13px;--body:15px;--title:18px;--figure:24px;--display:34px;
--s1:4px;--s2:8px;--s3:12px;--s4:16px;--s5:24px;--s6:32px;--round:6px;--card:12px}
*{box-sizing:border-box}
html{background:var(--paper);color:var(--ink);font:var(--body)/1.6 system-ui,sans-serif;word-break:keep-all}
body{max-width:1008px;margin:0 auto;padding:var(--s5)}
header{display:flex;justify-content:space-between;padding-bottom:var(--s3);border-bottom:1px solid var(--line);font-size:var(--small);color:var(--muted)}
h1{font-size:var(--display);line-height:1.2;margin:var(--s5) 0 var(--s4)}
h2{font-size:var(--title);line-height:1.4;margin:0 0 var(--s2)}
p{margin:0 0 var(--s3)}
a{color:var(--brand)}
.lead,.figure{font-size:var(--figure);line-height:1.4}
.hint,th,caption{font-size:var(--small);color:var(--muted)}
nav,.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:var(--s4);margin-bottom:var(--s4)}
nav a,section,aside{background:var(--surface);border:1px solid var(--line);border-radius:var(--card);padding:var(--s4)}
section{margin-bottom:var(--s4)}
.cards section{margin:0}
.board{display:flex;flex-wrap:wrap;gap:var(--s5);align-items:flex-start;margin-bottom:var(--s4)}
.board aside{flex:1 1 240px}
canvas{display:block}
label{display:inline-block;margin-right:var(--s2)}
.row{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s2);margin-bottom:var(--s3)}
button,select,input{font:inherit;color:var(--ink)}
button,select,input:not([type=checkbox]){background:var(--surface);border:1px solid var(--line);border-radius:var(--round);padding:var(--s2) var(--s3);transition:background-color 150ms ease,border-color 150ms ease}
button{color:var(--brand);border-color:var(--brand)}
button:hover:enabled{background:var(--paper)}
button:disabled{opacity:.5}
[aria-selected=true]{background:var(--brand);color:var(--surface)}
[hidden]{display:none}
ul{margin:0;padding:0;list-style:none}
li{display:flex;justify-content:space-between;align-items:center;padding:var(--s1) 0;border-bottom:1px solid var(--line)}
table{border-collapse:collapse;margin-top:var(--s3)}
th,td{text-align:left;padding:var(--s1) var(--s4) var(--s1) 0}
#message:empty{display:none}`;

interface Page {
    readonly title: string;
    readonly body: string;
}
/** A button that opens and closes one explanation. */
function disclosure(label: string, id: string, content: string): string {
    return `<p><button type="button" data-opens="${id}" aria-expanded="false" aria-controls="${id}">${label}</button></p>
 <p id="${id}" hidden>${content}</p>`;
}
function check(id: string, label: string): string {
    return `<label><input type="checkbox" id="${id}"> ${label}</label>`;
}
function choice(id: string, label: string, options: readonly string[]): string {
    const list = options.map((option) => `<option>${option}</option>`).join('');
    return `<div class="row"><label for="${id}">${label}</label><select id="${id}">${list}</select></div>`;
}
/** Selects whose first entry stands for no choice yet. */
function required(id: string, label: string, options: readonly string[]): string {
    return choice(id, label, options).replace(
        '<option>',
        '<option value="">선택하세요</option><option>'
    );
}
function field(id: string, label: string, more = ''): string {
    return `<div class="row"><label for="${id}">${label}</label><input id="${id}" autocomplete="off"${more}></div>`;
}
const message = '<p id="message" role="status"></p>';

const front: Page = {
    title: '물빛 전시 설계실',
    body: `<p class="lead">전시 공간을 그리고, 비추고, 지켜봅니다.</p>
 <nav aria-label="설계 도구">
 <a href="/guide">작업 안내</a><a href="/plan">전시실 평면도</a><a href="/light">조명 배치</a>
 <a href="/monitor">관람 현황</a><a href="/request">대관 신청</a><a href="/chart">관람객 통계</a></nav>
 <p class="hint">이 화면에서 바꾼 내용은 저장되지 않습니다.</p>`,
};
const plan: Page = {
    title: '전시실 평면도',
    body: `<p>도면에서 장소를 누르면 오른쪽에 설명이 나옵니다.</p>
 <div class="board"><canvas id="plan" width="640" height="400" role="img" aria-label="전시실 평면도"></canvas>
 <aside aria-label="선택한 장소"><div id="place"><p class="hint">선택한 장소가 없습니다.</p></div></aside></div>
 ${message}
 ${disclosure('도면 기호 설명', 'legend', '회색 네모는 기둥, 초록 원은 화분, 갈색 막대는 긴 의자입니다.')}`,
};
const light: Page = {
    title: '조명 배치',
    body: `<p>전등을 누르면 켜지거나 꺼집니다. 떠다니는 빛점은 먼지에 비친 햇빛입니다.</p>
 <div class="board"><canvas id="light" width="640" height="360" role="img" aria-label="조명 배치도"></canvas>
 <aside aria-label="조명 조작"><p id="lit">켜진 전등 4개</p>
 <div class="row"><button type="button" data-lamps="on">모두 켜기</button><button type="button" data-lamps="off">모두 끄기</button></div></aside></div>
 ${message}`,
};
const periods = [
    ['오늘', '오늘은 214명이 다녀갔습니다.'],
    ['이번 주', '이번 주에는 1,386명이 다녀갔습니다.'],
    ['이번 달', '이번 달에는 5,920명이 다녀갔습니다.'],
] as const;
const zones = [
    ['1층', '제1전시실', '38명'],
    ['1층', '원형 홀', '21명'],
    ['2층', 'ㄱ자 전시실', '17명'],
] as const;
function tabs(): string {
    return periods
        .map(
            ([name, text], index) =>
                `<button type="button" role="tab" aria-selected="${String(index === 0)}" aria-controls="period" data-text="${text}">${name}</button>`
        )
        .join('');
}
function zoneTable(): string {
    const rows = zones
        .map(
            ([floor, room, people]) =>
                `<tr data-floor="${floor}"><td>${floor}</td><td>${room}</td><td>${people}</td></tr>`
        )
        .join('');
    return `<table><thead><tr><th>층</th><th>장소</th><th>정원</th></tr></thead><tbody>${rows}</tbody></table>`;
}
const monitor: Page = {
    title: '관람 현황',
    body: `<div class="cards">
 <section><h2>현재 시각</h2><p class="figure" id="clock" role="status" aria-label="현재 시각">--:--:--</p></section>
 <section><h2>순간 조도</h2><p class="figure"><output id="lux" aria-label="순간 조도">320 lx</output></p></section></div>
 <section><h2>실시간 소식</h2><ul id="feed" aria-label="실시간 소식"></ul><p id="detail"></p></section>
 <section><h2>기간별 관람객</h2><div role="tablist" class="row" aria-label="기간">${tabs()}</div>
 <p id="period" role="tabpanel">${periods[0][1]}</p>
 ${disclosure('집계 기준', 'basis', '입구 감지기를 지난 사람을 10분마다 셉니다.')}</section>
 <section><h2>장소별 정원</h2>${choice('zone', '구역 선택', ['전체', '1층', '2층'])}${zoneTable()}</section>`,
};
const request: Page = {
    title: '대관 신청',
    body: `<p>신청서를 내기 전에 조건을 맞춰 보는 화면입니다. 여기서는 아무것도 접수되지 않습니다.</p>
 <section><h2>전시 개요</h2>${field('title', '전시 제목', ' maxlength="40"')}
 <div class="row">${check('rules', '이용 수칙 확인')}</div>
 <button type="button" id="outline" disabled>개요 미리 보기</button></section>
 <section><h2>설치</h2>${required('method', '설치 방식', ['벽에 걸기', '바닥에 놓기', '천장 매달기'])}
 ${field('weight', '작품 무게', ' type="number" min="1" max="500"')}
 <p class="hint">무게는 kg 단위입니다. 하중은 천장에 매다는 작품만 계산합니다.</p>
 <button type="button" id="load" disabled>하중 계산</button></section>
 <section><h2>운송</h2>${required('origin', '출발 지역', ['서울', '대전', '부산'])}
 <div class="row">${check('packed', '포장 완료 확인')}</div>
 ${field('contact', '담당자 이름', ' maxlength="20"')}
 <button type="button" id="transport" disabled>운송 일정 짜기</button></section>
 <section><h2>운영</h2><div class="row">${check('night', '야간 개장 희망')}</div>
 ${required('scale', '전시 규모', ['소형', '중형', '대형'])}
 <p class="hint">대형 전시를 밤에 열면 경비 계획이 필요합니다.</p><div id="guard"></div></section>
 <section><h2>도록</h2><div class="row">${check('catalogue', '도록 제작')}</div>
 <button type="button" id="quote" disabled>도록 견적 보기</button></section>
 <section><h2>기타</h2>${field('note', '남기고 싶은 말', ' maxlength="100"')}</section>
 ${message}`,
};
const chart: Page = {
    title: '관람객 통계',
    body: `<p>막대를 누르면 그날의 관람객 수를 알려 줍니다.</p>
 <div class="board"><canvas id="chart" width="640" height="360" role="img" aria-label="요일별 관람객 그래프"></canvas></div>
 ${message}
 ${disclosure('표로 보기', 'table', '목 96 · 금 182 · 토 140 · 일 228')}
 <p>관람객이 많은 날에는 반입을 피하세요. <a href="/checklist">반입 점검표 바로 가기</a></p>`,
};
const guide: Page = {
    title: '작업 안내',
    body: `<p>전시 준비는 재료 고르기, 보관, 반입 점검 순서로 진행합니다.</p>
 ${disclosure('작업 순서 보기', 'order', '재료를 정하고 보관 장소를 확인한 뒤 반입을 점검합니다.')}
 <p>다음 단계: <a href="/guide/materials">재료 고르기</a></p>`,
};
const materials: Page = {
    title: '재료 고르기',
    body: `<p>작품에 닿는 재료는 산성이 없는 것으로 고릅니다.</p>
 ${disclosure('유리 다루는 법', 'glass', '면장갑을 끼고 두 사람이 함께 옮깁니다.')}
 <p>다음 단계: <a href="/guide/storage">보관 절차</a></p>`,
};
const storage: Page = {
    title: '작품 보관',
    body: `<p>작품은 전시 이틀 전까지 수장고에 둡니다.</p>
 ${disclosure('보관 온도 보기', 'climate', '20도와 습도 50%를 유지합니다.')}
 <p>다음 단계: <a href="/checklist">반입 점검표 열기</a></p>`,
};
const checklist: Page = {
    title: '반입 점검표',
    body: `<section><h2>점검 항목</h2><div class="row">${check('wrapping', '포장재 확인')}</div>
 <div class="row">${check('records', '온습도 기록 확인')}</div>
 <button type="button" id="result">점검 결과 보기</button></section>${message}`,
};
const pages: ReadonlyMap<string, Page> = new Map([
    ['/', front],
    ['/plan', plan],
    ['/light', light],
    ['/monitor', monitor],
    ['/request', request],
    ['/chart', chart],
    ['/guide', guide],
    ['/guide/materials', materials],
    ['/guide/storage', storage],
    ['/checklist', checklist],
]);

/** Undefined for an unknown address. */
export function studioPage(path: string): string | undefined {
    const page = pages.get(path);
    if (!page) return;
    const home = path === '/' ? '' : '<a href="/">첫 화면</a>';
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${page.title}</title>
 <meta name="viewport" content="width=device-width,initial-scale=1"><style>${style}</style></head>
 <body><header><span>MULBIT STUDIO</span>${home}</header><main><h1>${page.title}</h1>${page.body}</main>
 <script type="module" src="/studio.js"></script></body></html>`;
}
