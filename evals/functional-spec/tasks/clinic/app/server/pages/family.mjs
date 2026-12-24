import { missedCount } from '../policy/limits.mjs';
import { describePerson } from '../data/store.mjs';
import { RELATIONS } from '../services/family.mjs';
import { button, esc, input, list, select } from '../web/html.mjs';

export function familyPage({ store, now }, user) {
    const members = store
        .familyOf(user.id)
        .map(
            (one) =>
                `${esc(describePerson(one, now()))} · ${one.relation} · 오지 않은 횟수 ${missedCount(one)}번${button(`/family/${one.id}/remove`, '목록에서 빼기')}`
        );
    const relations = RELATIONS.map((one) => [one, one]);
    return `<h1>가족</h1><p>등록한 가족은 대신 예약할 수 있습니다.</p>${list(members, '등록한 가족이 없습니다.')}
<h2>가족 등록</h2><form method="post" action="/family">${input('이름', 'name', '', 'required')}
${input('태어난 날', 'birth', '', 'type="date" required')}${select('관계', 'relation', relations)}
<p><label><input type="checkbox" name="consent" value="yes"> 본인의 동의를 받았습니다 (만 14세 이상)</label></p>
<button>등록</button></form>`;
}
