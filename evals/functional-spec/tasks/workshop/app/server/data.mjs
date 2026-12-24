/** 다시 띄우면 처음 자료로 돌아간다. */
function person(id, name, role, rest = {}) {
    const usual = { trained: true, news: false, shown: true, start: '/', restUntil: '' };
    return { id, name, role, ...usual, messages: [], ...rest };
}
function tool(id, name, kind, rest = {}) {
    return { id, name, kind, state: 'in', deposit: 10_000, waiting: [], checks: [], ...rest };
}
function lesson(id, title, date, slot, rest) {
    const usual = { bench: '', needsTraining: false, safety: false, students: [] };
    return { id, title, date, slot, ...usual, waiting: [], came: [], ...rest };
}
export function createData() {
    return {
        people: [
            person('danbi', '김단비', 'member', { trained: false }),
            person('jihun', '오지훈', 'member', { trained: false, shown: false, news: true }),
            person('mirae', '정미래', 'member'),
            person('sera', '박세라', 'staff'),
            person('gitae', '한기태', 'owner'),
        ],
        tools: [
            tool(1, '전동 드릴', 'power', {
                deposit: 20_000,
                checks: [{ day: '2026-05-02', who: '박세라' }],
            }),
            tool(2, '직소', 'power', { deposit: 30_000, state: 'out' }),
            tool(3, '손대패', 'hand'),
            tool(4, '클램프 세트', 'hand', { state: 'out', waiting: ['mirae'] }),
            tool(5, '트리머', 'power', { deposit: 30_000, state: 'check' }),
            tool(6, '접이식 사다리', 'hand'),
            tool(7, '각끌기', 'power', { onsite: true, deposit: 0 }),
            tool(8, '끌 세트', 'hand', { state: 'out' }),
            tool(9, '원형 샌더', 'power', { deposit: 20_000 }),
            tool(10, '조각도', 'hand', { state: 'out' }),
        ],
        loans: [
            { tool: 2, who: 'mirae', due: '2026-05-16', extended: false },
            { tool: 4, who: 'jihun', due: '2026-05-13', extended: false },
            { tool: 8, who: 'danbi', due: '2026-05-17', extended: false },
            { tool: 10, who: 'jihun', due: '2026-05-19', extended: false },
        ],
        bookings: [
            booking(11, 'jihun', 'wood', '2026-05-12', 'afternoon'),
            booking(12, 'mirae', 'metal', '2026-05-19', 'morning', true),
            booking(13, 'mirae', 'wood', '2026-05-15', 'evening'),
            booking(14, 'sera', 'clay', '2026-05-20', 'morning'),
        ],
        classes: [
            lesson(1, '안전 교육', '2026-05-15', 'afternoon', {
                seats: 6,
                safety: true,
                students: ['danbi'],
                about: '전동 공구를 다루기 전에 듣습니다.',
            }),
            lesson(2, '목공 기초', '2026-05-16', 'afternoon', {
                seats: 4,
                bench: 'wood',
                students: ['mirae'],
                about: '도마를 만들며 톱질과 사포질을 익힙니다.',
            }),
            lesson(3, '물레 첫걸음', '2026-05-17', 'afternoon', {
                seats: 1,
                bench: 'clay',
                students: ['jihun'],
                about: '작은 그릇 하나를 빚습니다.',
            }),
            lesson(4, '금속 심화', '2026-05-21', 'evening', {
                seats: 3,
                bench: 'metal',
                needsTraining: true,
                about: '등받이 의자의 다리를 용접합니다.',
            }),
            lesson(5, '서랍 만들기', '2026-05-12', 'afternoon', {
                seats: 4,
                bench: 'wood',
                students: ['jihun', 'mirae'],
                about: '서랍 한 칸을 짭니다.',
            }),
        ],
        repairs: [
            repair(21, 'mirae', 'furniture', '원목 의자', { state: 'working', by: 'sera' }),
            repair(22, 'danbi', 'electric', '전기 인두', { parts: true, cost: 8000 }),
            repair(23, 'jihun', 'hand', '접이식 톱', { cost: 4000 }),
        ],
        stock: [
            { id: 31, name: '소나무 판재', wood: 'pine', count: 24, low: 10 },
            { id: 32, name: '참나무 판재', wood: 'oak', count: 14, low: 12 },
            { id: 33, name: '자작나무 판재', wood: 'birch', count: 12, low: 5 },
            { id: 34, name: '호두나무 판재', wood: 'walnut', count: 0, low: 3 },
            { id: 35, name: '사포 묶음', count: 40, low: 10 },
            { id: 36, name: '목공 본드', count: 4, low: 5 },
        ],
        history: [{ who: '한기태', item: '목공 본드', change: -1, why: '덜기' }],
        orders: [],
        notices: [
            {
                id: 41,
                title: '집진기를 새로 들였습니다',
                text: '목공 작업대를 쓴 뒤에는 집진기를 2분 더 돌려 주세요.',
                fixed: false,
                by: '박세라',
            },
        ],
        closedDays: [],
        next: 100,
    };
}
function booking(id, who, bench, date, slot, helper = false) {
    return { id, who, bench, date, slot, helper };
}
function repair(id, who, kind, name, rest) {
    const usual = { trouble: '흔들립니다', address: '', parts: false, urgent: false };
    return { id, who, kind, name, state: 'waiting', cost: 15_000, ...usual, ...rest };
}
