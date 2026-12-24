import { may } from '../access.mjs';
import { esc, options, table } from '../html.mjs';

function stockPage({ stock }, user, query) {
    const [low, sort] = ['low', 'sort'].map((name) => query.get(name) ?? '');
    const rows = stock.list({ low, sort }).map((item) => {
        const step = (change, label) =>
            `<button type="button" data-step="${change}" data-id="${item.id}" aria-label="${esc(item.name)} ${label}"${change < 0 && item.count === 0 ? ' disabled' : ''}>${label}</button>`;
        const discard = `<form method="post" action="/staff/stock/${item.id}/discard" class="inline" data-ask="‘${esc(item.name)}’을 폐기할까요?"><button${item.count > 0 ? ' disabled' : ''}>폐기 처리</button></form>`;
        return [
            `${esc(item.name)}${stock.isLow(item) ? ' <strong>모자람</strong>' : ''}`,
            `<output id="count-${item.id}">${item.count}</output>`,
            `${step(-1, '덜기')}${step(1, '더하기')}`,
            may(user, 'stock:discard') ? discard : '',
        ];
    });
    const sorts = options(
        [
            ['', '이름 순'],
            ['count', '적은 순'],
        ],
        sort
    );
    return {
        title: '재고 관리',
        scripts: ['stock'],
        body: `<h1>재고 관리</h1><form><label>차례 <select name="sort">${sorts}</select></label>
<label><input type="checkbox" name="low" value="1"${low === '1' ? ' checked' : ''}> 모자란 것만</label> <button>보기</button></form>
<p><a href="/staff/stock.csv?sort=${encodeURIComponent(sort)}&low=${encodeURIComponent(low)}">지금 보이는 목록 내려받기</a></p>
${table('재료', ['이름', '수량', '바꾸기', ''], rows, '재료가 없습니다.')}<p id="answer" role="alert"></p>
<h2>새 재료</h2><form method="post" action="/staff/stock"><label>이름 <input name="name" maxlength="30" required></label>
<label>수량 <input name="count" type="number" min="1" max="500" required></label> <button>등록</button></form>`,
    };
}
function historyPage({ stock }) {
    const rows = stock
        .history()
        .map(({ who, item, change, why }) => [
            esc(who),
            esc(item),
            change > 0 ? `+${change}` : String(change),
            why,
        ]);
    return {
        title: '재고 이력',
        body: `<h1>재고 이력</h1><p>가장 최근 것부터 스무 건을 보여 줍니다.</p>${table('이력', ['누가', '재료', '수량', '까닭'], rows, '이력이 없습니다.')}`,
    };
}
function csv(items) {
    const lines = items.map(
        ({ name, count, low }) => `"${name.replaceAll('"', '""')}",${count},${low}`
    );
    return ['이름,수량,모자람 기준', ...lines].join('\r\n');
}
export function stockRoutes(shop) {
    const { stock } = shop;
    return [
        ['GET', '/staff/stock', ({ user, query }) => stockPage(shop, user, query), 'stock'],
        ['GET', '/staff/stock/history', () => historyPage(shop), 'stock'],
        [
            'GET',
            '/staff/stock.csv',
            ({ query }) => ({
                file: {
                    name: 'stock.csv',
                    type: 'text/csv;charset=utf-8',
                    text: csv(stock.list({ sort: query.get('sort') })),
                },
            }),
            'stock',
        ],
        [
            'POST',
            '/staff/stock',
            ({ user, form, say, go }) => {
                stock.add(user, form);
                say('재료를 등록했습니다.');
                go('/staff/stock');
            },
            'stock',
        ],
        [
            'POST',
            '/staff/stock/:id/step',
            ({ user, params, form }) => {
                const item = stock.find(params.id);
                stock.step(user, item, form.change);
                return { json: { count: item.count } };
            },
            'stock',
        ],
        [
            'POST',
            '/staff/stock/:id/discard',
            ({ user, params, say, go }) => {
                stock.discard(user, stock.find(params.id));
                say('폐기했습니다.');
                go('/staff/stock');
            },
            'stock:discard',
        ],
    ];
}
