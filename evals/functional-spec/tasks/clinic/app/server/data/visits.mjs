import { KINDS } from '../config/clinic.mjs';
import { dateKey, dayAt, MINUTE, timeAt, weekdayOf } from '../clock.mjs';

const plain = { since: '사흘 전부터', allergy: 'none', allergyDetail: '', medicine: '' };
const healthy = { ...plain, since: '', temperature: 36.6 };
// 날짜, 시각, 의사, 환자, 진료, 상태, 나머지
const rows = [
    ['2026-10-02', '10:00', 'choi', 'serin', 'first', 'done'],
    ['2026-10-06', '14:00', 'lee', 'gihun', 'first', 'done'],
    ['2026-10-07', '10:30', 'lee', 'jun', 'first', 'done'],
    ['2026-10-12', '11:00', 'lee', 'gyeol', 'first', 'missed'],
    ['2026-10-13', '09:30', 'lee', 'hana', 'first', 'done'],
    ['2026-10-14', '09:30', 'lee', 'doyun', 'first', 'done'],
    ['2026-10-15', '15:00', 'choi', 'gihun', 'first', 'cancelled'],
    ['2026-10-16', '10:00', 'choi', 'bom', 'first', 'missed'],
    [
        '2026-10-19',
        '11:00',
        'lee',
        'sora',
        'first',
        'done',
        { finding: '위염 의심', guide: '커피를 줄이고 한 달 안에 피검사를 받으세요.' },
    ],
    ['2026-10-20', '16:00', 'lee', 'jun', 'again', 'missed'],
    ['2026-10-21', '10:00', 'lee', 'serin', 'first', 'cancelled'],
    ['2026-10-22', '14:30', 'lee', 'gihun', 'again', 'cancelled'],
    [
        '2026-10-26',
        '11:00',
        'park',
        'haneul',
        'first',
        'done',
        { finding: '감기', guide: '사흘 뒤에도 열이 나면 다시 오세요.' },
    ],
    ['2026-10-30', '14:00', 'park', 'haneul', 'shot', 'done', { finding: '이상 없음', guide: '' }],
    ['2026-11-02', '09:00', 'lee', 'serin', 'first', 'done'],
    ['2026-11-03', '16:30', 'choi', 'hana', 'first', 'cancelled'],
    ['2026-11-04', '10:00', 'park', 'aram', 'first', 'done'],
    ['2026-11-05', '17:00', 'choi', 'doyun', 'first', 'done'],
    ['2026-11-07', '09:00', 'lee', 'serin', 'again', 'done'],
    ['2026-11-07', '10:00', 'choi', 'gihun', 'first', 'done'],
    ['2026-11-07', '10:30', 'lee', 'hana', 'again', 'cancelled'],
    ['2026-11-07', '11:00', 'choi', 'garam', 'first', 'booked', { answers: plain }],
    [
        '2026-11-09',
        '09:00',
        'lee',
        'serin',
        'again',
        'done',
        { finding: '호전', guide: '약을 다 드시면 끝입니다.' },
    ],
    ['2026-11-09', '09:30', 'lee', 'hana', 'again', 'booked', { memo: '기침이 오래갑니다.' }],
    ['2026-11-09', '10:00', 'lee', 'doyun', 'again', 'arrived'],
    [
        '2026-11-09',
        '10:00',
        'choi',
        'jun',
        'first',
        'booked',
        { answers: { ...plain, allergy: 'yes', allergyDetail: '페니실린' } },
    ],
    [
        '2026-11-09',
        '10:00',
        'park',
        'ideun',
        'shot',
        'booked',
        { answers: { ...healthy, temperature: 37.5 } },
    ],
    ['2026-11-09', '10:30', 'lee', 'gihun', 'again', 'arrived'],
    ['2026-11-09', '10:30', 'park', 'aram', 'shot', 'booked'],
    ['2026-11-09', '11:00', 'lee', 'gyeol', 'first', 'booked', { byDesk: true }],
    ['2026-11-10', '09:30', 'choi', 'gihun', 'again', 'booked'],
    ['2026-11-11', '10:00', 'lee', 'sora', 'again', 'booked', { memo: '속쓰림이 남아 있습니다.' }],
    ['2026-11-12', '15:00', 'choi', 'serin', 'again', 'booked'],
];

export function createVisits(people) {
    return rows.map(([date, clock, doctor, patient, kind, status, more], index) => {
        const start = timeAt(date, clock);
        const { phone } = people.find(({ id }) => id === patient);
        const end = start + KINDS[kind].minutes * MINUTE;
        const visit = {
            id: index + 1,
            doctor,
            patient,
            kind,
            status,
            start,
            end,
            phone,
            memo: '',
            moves: 0,
            ...more,
        };
        if (status === 'done') visit.finding ??= '이상 없음';
        return visit;
    });
}
export function createWaits() {
    const start = timeAt('2026-11-11', '10:00');
    const end = start + KINDS.again.minutes * MINUTE;
    return [
        {
            id: 1,
            doctor: 'lee',
            patient: 'doyun',
            kind: 'again',
            start,
            end,
            phone: '010-6671-9080',
            memo: '',
        },
    ];
}
/** 10월 첫날부터 지난 금요일까지는 이미 마감했다. */
export function createClosings(daysOff) {
    const holidays = new Set(
        daysOff.filter(({ target }) => target === 'all').map(({ date }) => date)
    );
    const closings = [];
    const last = timeAt('2026-11-06');
    for (let day = timeAt('2026-10-01'); day <= last; day = dayAt(day, 1)) {
        const date = dateKey(day);
        if (weekdayOf(day) !== 0 && !holidays.has(date)) closings.push({ date, by: '접수대' });
    }
    return closings;
}
