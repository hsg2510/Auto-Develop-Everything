/** 이름을 눌러 들어올 수 있는 사람은 `role`이 있다. */
export function createPeople() {
    const missed = (...dates) => dates.map((date) => ({ date }));
    return [
        {
            id: 'sora',
            name: '윤소라',
            role: 'patient',
            birth: '1988-04-12',
            phone: '010-2345-1188',
            misses: [],
        },
        {
            id: 'haneul',
            name: '윤하늘',
            guardian: 'sora',
            relation: '자녀',
            birth: '2020-11-16',
            phone: '010-2345-1188',
            misses: [],
        },
        {
            id: 'okja',
            name: '윤옥자',
            guardian: 'sora',
            relation: '부모',
            birth: '1950-02-03',
            phone: '010-2345-1188',
            misses: [],
        },
        {
            id: 'jun',
            name: '강준',
            role: 'patient',
            birth: '1961-03-05',
            phone: '010-7788-4021',
            misses: missed('2026-09-15', '2026-10-20'),
        },
        {
            id: 'bom',
            name: '서봄',
            role: 'patient',
            birth: '1995-08-30',
            phone: '010-5120-6634',
            misses: missed('2026-08-03', '2026-09-11', '2026-10-16'),
        },
        {
            id: 'dan',
            name: '서단',
            guardian: 'bom',
            relation: '자녀',
            birth: '2018-06-20',
            phone: '010-5120-6634',
            misses: [],
        },
        {
            id: 'garam',
            name: '문가람',
            role: 'patient',
            birth: '2001-12-01',
            phone: '010-9034-7725',
            misses: [],
        },
        {
            id: 'gyeol',
            name: '한결',
            role: 'patient',
            birth: '1979-05-17',
            phone: '010-3381-2096',
            misses: missed('2026-02-10', '2026-08-21', '2026-10-12'),
        },
        { id: 'serin', name: '오세린', birth: '1983-01-22', phone: '010-4402-1357', misses: [] },
        { id: 'doyun', name: '배도윤', birth: '1990-07-08', phone: '010-6671-9080', misses: [] },
        { id: 'hana', name: '임하나', birth: '1999-10-02', phone: '010-2218-5543', misses: [] },
        { id: 'gihun', name: '남기훈', birth: '1972-03-27', phone: '010-8156-3370', misses: [] },
        { id: 'ideun', name: '정이든', birth: '2015-09-14', phone: '010-7349-2261', misses: [] },
        { id: 'aram', name: '오아람', birth: '2017-02-25', phone: '010-4402-1357', misses: [] },
        { id: 'desk', name: '접수대', role: 'desk' },
        { id: 'lee', name: '이 원장', role: 'doctor' },
        { id: 'park', name: '박 원장', role: 'doctor' },
        { id: 'choi', name: '최 원장', role: 'doctor' },
        { id: 'manager', name: '사무장', role: 'manager' },
    ];
}
/** `weekly`는 매주 쉬는 요일이다. 0이 일요일이다. */
export function createDoctors() {
    return [
        {
            id: 'lee',
            name: '이 원장',
            field: '내과',
            kinds: ['first', 'again', 'test'],
            weekly: { weekday: 3, part: 'afternoon' },
        },
        {
            id: 'park',
            name: '박 원장',
            field: '소아청소년과',
            children: true,
            kinds: ['first', 'again', 'shot'],
            weekly: { weekday: 4, part: 'all' },
        },
        {
            id: 'choi',
            name: '최 원장',
            field: '가정의학과',
            kinds: ['first', 'again', 'test', 'shot'],
        },
    ];
}
