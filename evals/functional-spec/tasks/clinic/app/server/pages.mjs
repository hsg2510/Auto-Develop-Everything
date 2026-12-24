import { Clinic, DAYS, KINDS, STATUS } from './clinic.mjs';
import { dayAt, dayLabel, timeLabel } from './clock.mjs';
import { esc } from './web.mjs';

export function layout({ body, notice, user }) {
    const menu = user
        ? `<nav aria-label="주 메뉴">${user.role === 'desk' ? '<a href="/desk">오늘 예약</a> <a href="/blocked">예약 제한</a>' : '<a href="/">예약하기</a> <a href="/visits">내 예약</a>'}</nav><p>${user.name}</p><form method="post" action="/logout"><button>나가기</button></form>`
        : '';
    return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>온마음 의원</title><body><header>${menu}</header><main>${notice ? `<p role="status">${esc(notice)}</p>` : ''}${body}</main></body></html>`;
}
export function loginPage(people) {
    return `<h1>온마음 의원</h1>${people.map(({ id, name }) => `<form method="post" action="/login"><input type="hidden" name="id" value="${id}"><button>${name}</button></form>`).join('')}`;
}
function pick(label, name, options, chosen) {
    return `<label>${label} <select name="${name}">${options.map(([value, text]) => `<option value="${value}"${String(value) === String(chosen) ? ' selected' : ''}>${text}</option>`).join('')}</select></label> `;
}
export function bookPage(clinic, { doctor, offset, kind }) {
    const days = Array.from({ length: DAYS }, (_none, at) => [at, dayLabel(dayAt(clinic.now(), at))]);
    const slots = clinic.slots(doctor, offset, kind);
    const hidden = `<input type="hidden" name="doctor" value="${doctor}"><input type="hidden" name="offset" value="${offset}"><input type="hidden" name="kind" value="${kind}">`;
    const list = slots.map(
        ({ start, free }, at) =>
            `<li><label><input type="radio" name="start" value="${start}"${at === 0 ? ' checked' : ''}> ${timeLabel(start)}${free ? '' : ' (찼음 · 기다리기)'}</label></li>`
    );
    return `<h1>예약하기</h1><p>점심시간 12:30–13:30에는 진료하지 않습니다.</p>
<form>${pick('의사', 'doctor', clinic.data.doctors.map(({ id, name }) => [id, name]), doctor)}${pick('날짜', 'offset', days, offset)}${pick('진료', 'kind', Object.entries(KINDS).map(([id, { label }]) => [id, label]), kind)}<button>시간 보기</button></form>
${slots.length === 0 ? '<p>고를 수 있는 시간이 없습니다.</p>' : `<form method="post" action="/visits">${hidden}<fieldset><legend>시간</legend><ul>${list.join('')}</ul></fieldset><p><label>연락처 <input name="phone" placeholder="010-0000-0000"></label></p><p><label>증상 <textarea name="memo"></textarea></label></p><button>예약</button></form>`}`;
}
function describe(clinic, { doctor, start, kind }) {
    return `${dayLabel(start)} ${timeLabel(start)} · ${clinic.doctor(doctor).name} · ${KINDS[kind].label}`;
}
export function visitsPage(clinic, user) {
    const visits = clinic.visits(user).map((visit) => {
        const button = clinic.cancellable(user, visit)
            ? `<form method="post" action="/visits/${visit.id}/cancel"><button>예약 취소</button></form>`
            : '';
        return `<li>${describe(clinic, visit)} · ${STATUS[visit.status]}${button}</li>`;
    });
    const waits = clinic
        .waits(user)
        .map((wait, at) => `<li>${describe(clinic, wait)}<form method="post" action="/waits/${at}/leave"><button>그만 기다리기</button></form></li>`);
    return `<h1>내 예약</h1>${visits.length > 0 ? `<ul>${visits.join('')}</ul>` : '<p>예약이 없습니다.</p>'}<h2>기다리는 중</h2>${waits.length > 0 ? `<ul>${waits.join('')}</ul>` : '<p>기다리는 예약이 없습니다.</p>'}`;
}
export function deskPage(clinic) {
    const rows = clinic.today().map((visit) => {
        const buttons = (Clinic.next[visit.status] ?? []).map(
            (status) =>
                `<form method="post" action="/desk/${visit.id}"><input type="hidden" name="status" value="${status}"><button>${STATUS[status]}</button></form>`
        );
        return `<tr><td>${timeLabel(visit.start)}</td><td>${visit.name}</td><td>${clinic.doctor(visit.doctor).name}</td><td>${esc(visit.phone)}</td><td>${esc(visit.memo)}</td><td>${STATUS[visit.status]}</td><td>${buttons.join('')}</td></tr>`;
    });
    return `<h1>오늘 예약</h1>${rows.length > 0 ? `<table><tbody>${rows.join('')}</tbody></table>` : '<p>오늘은 예약이 없습니다.</p>'}`;
}
export function blockedPage(clinic) {
    const rows = clinic
        .blocked()
        .map(({ id, name, missed }) => `<li>${name} · ${missed}번 오지 않음<form method="post" action="/blocked/${id}"><button>제한 풀기</button></form></li>`);
    return `<h1>예약 제한</h1>${rows.length > 0 ? `<ul>${rows.join('')}</ul>` : '<p>제한된 사람이 없습니다.</p>'}`;
}
