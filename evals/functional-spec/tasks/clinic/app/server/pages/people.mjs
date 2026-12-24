import { describePerson } from '../data/store.mjs';
import { isRestricted, missedCount } from '../policy/limits.mjs';
import { statusLabel } from '../services/notices.mjs';
import { button, esc, facts, input, link, list } from '../web/html.mjs';
import { describeVisit } from './parts.mjs';

export function peoplePage({ now }, { words, found }) {
    const items = found?.map(
        (one) => `${link(`/people/${one.id}`, describePerson(one, now()))} · ${one.phone}`
    );
    return `<h1>환자 찾기</h1><form>${input('이름이나 연락처 뒤 네 자리', 'find', words)}<button>찾기</button></form>
${items ? list(items, '찾는 환자가 없습니다.') : ''}`;
}
export function personPage({ store, waiting, now }, person) {
    const owner = store.ownerOf(person.id);
    const misses = person.misses.map(({ date }) => date).toSorted();
    const rows = [
        ['이름', esc(describePerson(person, now()))],
        ['연락처', person.phone],
        ['오지 않은 횟수', `${missedCount(person)}번`],
        ['오지 않은 날', misses.join(', ') || '없음'],
        ['온라인 예약', isRestricted(person) ? '제한됨' : '가능'],
        [
            '가족',
            store
                .familyOf(person.id)
                .map((one) => esc(one.name))
                .join(', ') || '없음',
        ],
    ];
    if (owner !== person)
        rows.push(['대신 예약하는 사람', link(`/people/${owner.id}`, owner.name)]);
    const visits = store.visitsOf(person.id).toSorted((one, other) => other.start - one.start);
    const lines = visits.map(
        (one) =>
            `${link(`/desk/visits/${one.id}`, describeVisit(store, one))} · ${esc(statusLabel(one))}`
    );
    const waits = waiting.waitsOf([person.id]).map((one) => describeVisit(store, one));
    return `<h1>환자 정보</h1>${facts(rows)}<p>${link(`/desk/book?patient=${person.id}`, '대리 예약')}</p>
<h2>예약</h2>${list(lines, '예약이 없습니다.')}<h2>기다리는 중</h2>${list(waits, '기다리는 예약이 없습니다.')}`;
}
export function blockedPage({ reception }) {
    const items = reception
        .restricted()
        .map(
            (one) =>
                `${link(`/people/${one.id}`, one.name)} · ${missedCount(one)}번 오지 않음${button(`/blocked/${one.id}`, '제한 풀기')}`
        );
    return `<h1>예약 제한</h1><p>최근 여섯 달 동안 세 번 오지 않은 분들입니다. 온라인으로 예약할 수 없습니다.</p>
${list(items, '제한된 사람이 없습니다.')}`;
}
