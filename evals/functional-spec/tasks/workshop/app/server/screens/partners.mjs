import { esc, options, table } from '../html.mjs';

const PLACES = [
    ['', '모든 창고'],
    ['north', '북쪽 목재소'],
    ['harbor', '항구 철물'],
];

/** 가까운 협력사 창고의 재고를 함께 본다. */
export function partnerRoutes({ data }) {
    return [
        [
            'GET',
            '/staff/partners',
            ({ query }) => {
                const place = query.get('place') ?? '';
                const rows = (data.partnerStock ?? [])
                    .filter((one) => !place || one.place === place)
                    .map((one) => [
                        esc(one.name),
                        Object.fromEntries(PLACES)[one.place],
                        one.count,
                    ]);
                return {
                    title: '협력사 창고',
                    body: `<h1>협력사 창고</h1><form><label>창고 <select name="place">${options(PLACES, place)}</select></label><button>보기</button></form>
${table('협력사 재고', ['재료', '창고', '수량'], rows, '들어온 재고가 없습니다.')}<p>재고는 하루에 한 번 들어옵니다.</p>`,
                };
            },
            'stock',
        ],
    ];
}
