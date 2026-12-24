import { design, development } from './product-requests.mjs';
import { finance, sales } from './sales-requests.mjs';

const DESIGN = { team: '디자인팀', division: '제품본부' };
const DEV = { team: '개발팀', division: '제품본부' };
const SALES = { team: '영업팀', division: '사업본부' };
const FINANCE = { team: '재무팀', division: '경영지원' };

const people = [
    { id: 'haneul', name: '김하늘', role: 'staff', ...DESIGN },
    { id: 'doyun', name: '박도윤', role: 'staff', ...DEV },
    { id: 'sua', name: '윤수아', role: 'staff', ...DEV },
    { id: 'nari', name: '오나리', role: 'staff', ...SALES },
    { id: 'seojun', name: '이서준', role: 'lead', ...DESIGN },
    { id: 'yujin', name: '최유진', role: 'lead', ...DEV },
    { id: 'taeho', name: '강태호', role: 'lead', ...SALES },
    { id: 'jaewon', name: '임재원', role: 'head', team: '제품본부', division: '제품본부' },
    { id: 'sora', name: '문소라', role: 'head', team: '사업본부', division: '사업본부' },
    { id: 'mina', name: '정민아', role: 'finance', ...FINANCE },
    { id: 'jiwoo', name: '한지우', role: 'finance', ...FINANCE },
    { id: 'hyunsu', name: '조현수', role: 'chief', ...FINANCE },
    { id: 'eunbi', name: '배은비', role: 'auditor', team: '감사실', division: '감사실' },
];
const monthly = {
    디자인팀: 2_000_000,
    개발팀: 3_000_000,
    영업팀: 8_000_000,
    재무팀: 1_500_000,
};
const budgets = ['2026-09', '2026-10', '2026-11'].flatMap((month) =>
    Object.entries(monthly).map(([team, amount]) => ({ team, month, amount }))
);
const notices = [
    {
        to: 'haneul',
        on: '2026-11-03',
        name: 'finished',
        request: 6,
        text: '승인이 끝났습니다: 디자인 도구 구독',
    },
    {
        to: 'sua',
        on: '2026-11-13',
        name: 'supplement',
        request: 8,
        text: '보완 요청을 받았습니다: 개발 서적',
    },
    {
        to: 'doyun',
        on: '2026-11-13',
        name: 'rejected',
        request: 7,
        text: '반려되었습니다: 서버실 케이블',
    },
    {
        to: 'seojun',
        on: '2026-11-16',
        name: 'asked',
        request: 2,
        text: '결재할 신청이 왔습니다: 모니터 받침대',
    },
    {
        to: 'seojun',
        on: '2026-11-17',
        name: 'asked',
        request: 1,
        text: '결재할 신청이 왔습니다: 회의용 다과',
    },
    {
        to: 'sora',
        on: '2026-11-16',
        name: 'asked',
        request: 4,
        text: '결재할 신청이 왔습니다: 전시회 부스 비용',
    },
    {
        to: 'jaewon',
        on: '2026-11-17',
        name: 'asked',
        request: 9,
        text: '결재할 신청이 왔습니다: 팀 회식',
    },
    {
        to: 'hyunsu',
        on: '2026-11-17',
        name: 'asked',
        request: 14,
        text: '결재할 신청이 왔습니다: 도쿄 전시 참가',
    },
];

/** 처음 자료. 부를 때마다 새로 만든다. */
export function createSeed() {
    const made = [...design(), ...development(), ...sales(), ...finance()].toSorted(
        (a, b) => b.id - a.id
    );
    const audit = made
        .flatMap(({ id, title, log }) =>
            log.map(({ on, who, what, why }) => ({ on, who, what, why, request: id, title }))
        )
        .toSorted((a, b) => Date.parse(a.on) - Date.parse(b.on));
    return {
        people: people.map((one) => ({ ...one, muted: [] })),
        requests: made,
        absences: [
            { id: 1, who: 'yujin', from: '2026-11-16', to: '2026-11-20', deputy: 'seojun' },
            { id: 2, who: 'taeho', from: '2026-11-23', to: '2026-11-25' },
            { id: 3, who: 'jaewon', from: '2026-10-05', to: '2026-10-07', deputy: 'sora' },
        ],
        budgets: budgets.map((one) => ({ ...one })),
        policy: {
            leadLimit: 500_000,
            headLimit: 2_000_000,
            tripLimit: 1_000_000,
            cardLimit: 300_000,
        },
        closedThrough: '2026-09',
        notices: notices.map((one, at) => ({ ...one, id: at + 1, read: one.name === 'finished' })),
        audit: audit.map((one, at) => ({ ...one, id: at + 1 })),
    };
}
