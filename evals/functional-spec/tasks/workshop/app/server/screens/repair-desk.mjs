import { REPAIR_KINDS } from '../../public/fees.js';
import { REPAIR_STATE, SHOP } from '../domain/repairs.mjs';
import { button, esc, table, won } from '../html.mjs';

function actions(repair) {
    const at = `/staff/repairs/${repair.id}`;
    if (repair.state === 'waiting') return button(`${at}/take`, '맡기');
    if (repair.state === 'working') {
        return `<form method="post" action="${at}/price" class="inline"><label>부품값 <input name="amount" inputmode="numeric" size="7"></label><button>부품값 적기</button></form>
${button(`${at}/finish`, '다 고침')}`;
    }
    if (repair.state === 'asking') return `${won(repair.asked)} 답을 기다립니다`;
    return button(`${at}/hand-over`, '찾아감');
}
function deskPage({ repairs, person }) {
    const rows = repairs
        .open()
        .map((one) => [
            `${esc(one.name)}${one.urgent ? ' (급함)' : ''}`,
            REPAIR_KINDS[one.kind].name,
            one.who === SHOP ? '공방 공구' : person(one.who).name,
            `${esc(one.trouble)}${one.address ? `<br>가지러 갈 곳: ${esc(one.address)}` : ''}`,
            `${REPAIR_STATE[one.state]}${one.by ? ` (${person(one.by).name})` : ''}`,
            won(one.cost),
            actions(one),
        ]);
    return {
        title: '수리 처리',
        body: `<h1>수리 처리</h1>${table(
            '들어온 수리',
            ['물건', '종류', '맡긴 사람', '고장 난 곳', '상태', '비용', '할 일'],
            rows,
            '들어온 수리가 없습니다.'
        )}`,
    };
}
export function repairDeskRoutes(shop) {
    const { repairs } = shop;
    const act = (name, work) => [
        'POST',
        `/staff/repairs/:id/${name}`,
        ({ params, user, form, say, go }) => {
            say(work(user, repairs.find(params.id), form));
            go('/staff/repairs');
        },
        'repairs',
    ];
    return [
        ['GET', '/staff/repairs', () => deskPage(shop), 'repairs'],
        act('take', (user, repair) => {
            repairs.take(user, repair);
            return '맡았습니다.';
        }),
        act('price', (_user, repair, { amount }) =>
            repairs.price(repair, amount)
                ? '맡긴 사람에게 물었습니다.'
                : '비용에 더했습니다. 이어서 고치세요.'
        ),
        act('finish', (_user, repair) => {
            repairs.finish(repair);
            return '다 고쳤습니다.';
        }),
        act('hand-over', (_user, repair) => {
            repairs.handOver(repair);
            return '찾아갔습니다.';
        }),
    ];
}
