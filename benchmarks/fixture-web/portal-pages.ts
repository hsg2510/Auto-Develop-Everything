import { roleNames, type Account } from './door.js';
import { readings, rooms } from './exhibits.js';
import { entrance, frame } from './layout.js';
import type { Project, Task } from './workroom.js';

const styles = `
header{flex-wrap:wrap;gap:.6em}
header form{padding:0;margin:0;border:0}
table{width:100%;border-collapse:collapse}
th,td{text-align:left;padding:.5em .3em;border-top:1px solid #d8d3c6}
tbody th{overflow-wrap:anywhere}
main input{max-width:100%;box-sizing:border-box}
[role=alert]{padding:.9em;background:#f6e0d8;color:#6d2311;border-radius:7px}
@media(max-width:480px){table{font-size:.85em}td button,td a{margin:2px;padding:.35em .5em}}`;

export function escape(raw: string): string {
    return raw
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}

export const memberRooms = {
    projects: ['/projects', '공동 작업실'],
    report: ['/report', '진행 보고서'],
    vault: ['/vault', '보존실'],
    originals: ['/originals', '원본 자료 열람'],
} as const;

function accountArea(account: Account | undefined): string {
    if (!account) return '<a href="/login">로그인</a>';
    return `<span>${roleNames[account.role]}</span><form method="post" action="/logout"><button type="submit">로그아웃</button></form>`;
}
/** Museum rooms keep the museum script. Only the header knows about accounts. */
export function museumPage(path: string, account: Account | undefined): string | undefined {
    const pages = rooms(account?.role === 'staff');
    const page = pages.get(path);
    if (!page) return undefined;
    const [title, content] = page;
    return frame({
        title,
        styles,
        body: content(),
        script: '/museum.js',
        account: accountArea(account),
    });
}
export function homePage(account: Account | undefined): string {
    const pages = rooms(account?.role === 'staff');
    const links = Array.from(pages, ([url, [name]]) => [url, name] as const);
    const [url, name] = memberRooms.projects;
    const invitation = `<section><h2>회원 서비스</h2><p>로그인하면 프로젝트와 자료를 함께 관리할 수 있습니다.</p><a href="${url}">${name}</a></section>`;
    return frame({
        title: '물빛미술관 회원 포털',
        styles,
        front: true,
        body: account
            ? entrance([...links, ...Object.values(memberRooms)])
            : entrance(links) + invitation,
        script: '/museum.js',
        account: accountArea(account),
    });
}
function portalPage(title: string, body: string, account?: Account): string {
    return frame({
        title: escape(title),
        styles,
        body,
        script: '/portal.js',
        account: account ? accountArea(account) : '',
    });
}
function alert(message: string | undefined): string {
    return message === undefined ? '' : `<p role="alert">${message}</p>`;
}

export function loginPage(next: string, error?: string): string {
    const target = escape(next);
    return portalPage(
        '로그인',
        `${alert(error)}<form aria-label="로그인" method="post" action="/session">
 <input type="hidden" name="next" value="${target}">
 <label>아이디 <input name="id" autocomplete="username" required></label>
 <label>비밀번호 <input name="secret" type="password" autocomplete="current-password" required></label>
 <button type="submit">아이디로 로그인</button></form>
 <section id="device" data-next="${target}"><h2>기기 승인으로 로그인</h2>
 <p>등록된 휴대폰에서 승인하면 이 화면이 자동으로 이어집니다.</p><p>승인을 기다리는 중입니다.</p></section>`
    );
}
export function codePage(next: string, error?: string): string {
    return portalPage(
        '추가 인증',
        `${alert(error)}<p>등록된 휴대폰으로 보낸 6자리 숫자를 입력해 주세요.</p>
 <form aria-label="추가 인증" method="post" action="/login/code">
 <input type="hidden" name="next" value="${escape(next)}">
 <label>인증 번호 <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
 <button type="submit">확인</button></form>`
    );
}
export function forbiddenPage(account: Account, detail: string): string {
    return portalPage('접근 권한이 없습니다', `<p>${detail}</p>`, account);
}

function projectRow(project: Project, account: Account): string {
    const name = escape(project.name);
    const mine = project.owner === account.key;
    const owner = (mine ? '나' : '한지민') + (project.edited ? ' · 한지민 수정' : '');
    const open = mine ? `<a href="/projects/${String(project.id)}">상세 보기</a> ` : '';
    return `<tr><th scope="row">${name}</th><td>${owner}</td><td>${String(project.people)}명</td><td>${open}<button data-remove="${String(project.id)}">삭제</button></td></tr>`;
}
export function projectsPage(projects: readonly Project[], account: Account): string {
    const rows = projects.map((project) => projectRow(project, account)).join('');
    return portalPage(
        memberRooms.projects[1],
        `<p>전시를 함께 준비하는 공간입니다.</p>
 <section><h2>프로젝트 목록</h2><table><thead><tr><th>이름</th><th>담당</th><th>인원</th><th>관리</th></tr></thead><tbody>${rows}</tbody></table></section>
 <form aria-label="새 프로젝트" data-create="/projects" data-done="프로젝트를 만들었습니다." novalidate>
 <label>프로젝트 이름 <input name="name" required maxlength="30"></label>
 <label>참여 인원 <input name="people" type="number" required min="1" max="99"></label>
 <button type="submit">프로젝트 만들기</button></form>
 ${readings({ '이용 규칙': '마지막으로 나가는 사람이 조명을 끕니다.', '장비 목록': '빔 프로젝터 2대, 전동 드릴 1대' })}
 <dialog id="remove" aria-label="프로젝트 삭제 확인"><h2></h2><p>삭제한 프로젝트는 되돌릴 수 없습니다.</p>
 <button data-confirm>삭제하기</button><button data-cancel>취소</button></dialog>`,
        account
    );
}

function taskRow(task: Task): string {
    const id = String(task.id);
    const note = task.edited ? ' · 한지민 수정' : '';
    const finish = task.done ? '' : `<button data-complete="${id}">완료 처리</button>`;
    return `<tr${task.done ? ' data-finished' : ''}><th scope="row">${escape(task.name)}</th><td>${task.done ? '완료' : '진행 중'}${note}</td><td>${finish}<button data-discard="${id}">삭제</button></td></tr>`;
}
export function projectPage(project: Project, tasks: readonly Task[], account: Account): string {
    const done = tasks.filter((task) => task.done).length;
    const ratio = tasks.length === 0 ? 0 : Math.round((done / tasks.length) * 100);
    const rows = tasks.map((task) => taskRow(task)).join('');
    const table = `<table><thead><tr><th>작업</th><th>상태</th><th>관리</th></tr></thead><tbody>${rows}</tbody></table>`;
    return portalPage(
        project.name,
        `<a href="/projects">작업실로 돌아가기</a>
 <section><h2>프로젝트 개요</h2>${readings({ '참여자 구성': `학예사 1명 포함 ${String(project.people)}명`, '준비 단계': '1단계 · 기획안 작성', '마감 계산': '개막 3주 전까지 설치 완료', '공간 배정': '2층 북쪽 전시실' })}
 <button data-reveals="progress" aria-expanded="false">진행 현황 펼치기</button>
 <div hidden id="progress">${readings({ '완료 비율': `완료 ${String(ratio)}%`, '남은 작업 수': `남은 작업 ${String(tasks.length - done)}건` })}</div>
 <button data-share="${String(project.id)}">외부 공유</button></section>
 <section><h2>작업 목록</h2><label>작업 보기 <select id="filter"><option>전체</option><option>남은 작업</option></select></label>
 ${tasks.length === 0 ? '<p>등록된 작업이 없습니다.</p>' : table}</section>
 <form aria-label="새 작업" data-create="/projects/${String(project.id)}/tasks" data-done="작업을 추가했습니다." novalidate>
 <label>작업 이름 <input name="name" required maxlength="20"></label>
 <button type="submit">작업 추가</button></form>`,
        account
    );
}

interface Gated {
    readonly open: boolean;
    readonly label: string;
    readonly reason: string;
    readonly panel: string;
}
/** A control that stays visible but disabled until its condition is met. */
function gated({ open, label, reason, panel }: Gated): string {
    return open
        ? `<button data-reveals="panel" aria-expanded="false">${label}</button><section hidden id="panel">${panel}</section>`
        : `<button disabled aria-describedby="reason">${label}</button><p id="reason">${reason}</p>`;
}
export function reportPage(ready: boolean, account: Account): string {
    const control = gated({
        open: ready,
        label: '보고서 열기',
        reason: '먼저 프로젝트를 만들어 주세요.',
        panel: `<h2>주간 보고서</h2>${readings({ '주간 진척': '이번 주에 새로 시작한 프로젝트가 있습니다.', '위험 요소': '운송 일정이 겹치는 작품 2점' })}`,
    });
    return portalPage(
        memberRooms.report[1],
        `<p>내가 맡은 프로젝트의 진행 상황을 모아 봅니다.</p>${control}${readings({ '작성 기준': '매주 금요일 오후 6시에 집계' })}`,
        account
    );
}
export function vaultPage(account: Account): string {
    return portalPage(
        memberRooms.vault[1],
        `<p>빛과 습도에 약한 작품을 보관합니다.</p>${readings({ '보존 환경 기록': '18도 · 습도 45%', '복원 진행표': '병풍 1점 배접 작업 중', '격납 위치도': '동쪽 선반 3단', '약품 사용 내역': '중성 풀 200그램', '출입 교대 시간': '오전 10시와 오후 3시' })}`,
        account
    );
}
export function originalsPage(approved: boolean, account: Account): string {
    const control = gated({
        open: approved,
        label: '열람 시작',
        reason: '관리자 승인이 필요합니다. 신청은 접수되었습니다.',
        panel: `<h2>열람 자료</h2>${readings({ '원본 스캔 보기': '도면 12장을 순서대로 표시합니다.', '보존 등급 확인': '나등급 · 장갑 착용', '촬영 허가 범위': '플래시 없이 3장까지' })}`,
    });
    return portalPage(
        memberRooms.originals[1],
        `<p>전시되지 않은 원본을 살펴봅니다.</p>${control}${readings({ '열람 수칙': '연필만 사용할 수 있습니다.' })}`,
        account
    );
}
