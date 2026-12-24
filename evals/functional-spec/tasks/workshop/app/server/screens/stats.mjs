import { table } from '../html.mjs';

function summary({ data }) {
    const count = (items, key) => {
        const all = new Map();
        for (const item of items) all.set(item[key], (all.get(item[key]) ?? 0) + 1);
        return [...all].toSorted((a, b) => b[1] - a[1]);
    };
    return {
        benches: count(data.bookings, 'bench'),
        borrowers: count(data.loans, 'who'),
        repairs: count(data.repairs, 'kind'),
    };
}
/** 달마다 운영 회의에 가져갈 이용 통계. */
export function statsRoutes(shop) {
    return [
        [
            'GET',
            '/staff/stats',
            () => {
                const { benches, borrowers, repairs } = summary(shop);
                return {
                    title: '이용 통계',
                    body: `<h1>이용 통계</h1>${table('작업대', ['작업대', '예약'], benches, '없음')}${table('공구', ['사람', '빌린 수'], borrowers, '없음')}${table('수리', ['종류', '건수'], repairs, '없음')}
<p><a href="/staff/stats.csv">통계 내려받기</a></p>`,
                };
            },
            'counter',
        ],
        [
            'GET',
            '/staff/stats.csv',
            () => ({
                file: {
                    name: 'stats.csv',
                    type: 'text/csv;charset=utf-8',
                    text: Object.entries(summary(shop))
                        .flatMap(([part, rows]) => rows.map((row) => [part, ...row].join(',')))
                        .join('\r\n'),
                },
            }),
            'counter',
        ],
    ];
}
