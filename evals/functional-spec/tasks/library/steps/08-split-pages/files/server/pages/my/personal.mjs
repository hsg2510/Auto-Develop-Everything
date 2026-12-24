import { label } from '../../clock.mjs';
import { check, esc, form, list } from '../../html.mjs';

export function noticesPage({ notices }, user) {
    const items = notices
        .open(user)
        .map(
            ({ at, text, read }) =>
                `${label(at)} · ${esc(text)}${read ? '' : ' <strong>새 알림</strong>'}`
        );
    return `<h1>알림</h1>${list(items, '알림이 없습니다.')}`;
}
export function settingsPage(user) {
    const fields = [
        check('돌려줄 날 하루 전에 알림 받기', 'remind', user.remind),
        check('지난 대출 남기기', 'history', user.keepHistory),
    ];
    return `<h1>내 설정</h1>${form('/my/settings', fields, '저장하기')}<p>지난 대출을 남기지 않으면 지금까지 남은 기록도 지워집니다.</p>`;
}
