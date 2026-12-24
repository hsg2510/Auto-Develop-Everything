import { CLINIC, FEE, KINDS } from '../config/clinic.mjs';
import { button, esc, list, table, won } from '../web/html.mjs';

export function feesPage() {
    const rows = Object.values(KINDS).map(({ label, minutes, fee }) => [
        label,
        `${minutes}분`,
        won(fee),
    ]);
    return `<h1>진료비 안내</h1>${table('기본 진료비', ['진료', '걸리는 시간', '금액'], rows)}
<h2>가산과 할인</h2><ul>
<li>평일 오후 5시부터 시작하는 진료와 토요일 진료는 ${FEE.offHoursPercent - 100}%를 더합니다. 접종은 더하지 않습니다.</li>
<li>만 ${FEE.infant.under}세 미만은 초진과 재진 진료비의 절반만 냅니다.</li>
<li>만 65세부터 초진과 재진 진료비의 ${100 - FEE.seniorPercent}%를 깎아 드립니다.</li>
<li>만 ${KINDS.shot.freeUnder}세 미만의 접종은 무료입니다.</li></ul>
<p>결제는 접수대에서 합니다.</p>`;
}
export function noticesPage(notices) {
    const items = notices.map(
        ({ text, isNew }) => `${isNew ? '<strong>새 알림</strong> ' : ''}${esc(text)}`
    );
    return `<h1>알림</h1>${list(items, '알림이 없습니다.')}`;
}
export function loginPage(people) {
    const doors = people.filter(({ role }) => role !== undefined);
    return `<h1>${CLINIC.name}</h1><p>이름을 누르면 들어갑니다.</p>
${doors.map(({ id, name }) => button('/login', name, { id })).join('')}`;
}
