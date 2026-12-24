import { REPAIR_KINDS } from '../../public/fees.js';
import { REPAIR_STATE } from '../domain/repairs.mjs';
import { button, esc, table, won } from '../html.mjs';

function actions(repair) {
    const at = `/repairs/${repair.id}`;
    if (repair.state === 'waiting') return button(`${at}/withdraw`, '접수 거두기');
    if (repair.state !== 'asking') return '';
    return `부품값 ${won(repair.asked)} ${button(`${at}/answer`, '바꿔 주세요', { yes: 'on' })} ${button(`${at}/answer`, '그만두기')}`;
}
function listPage({ repairs }, user, query) {
    const all = query.get('all') === '1';
    const rows = repairs.of(user, all).map((one) => {
        const ahead = repairs.ahead(one);
        return [
            `${esc(one.name)}${one.urgent ? ' (급함)' : ''}`,
            one.state === 'waiting'
                ? `${REPAIR_STATE.waiting} · 앞에 ${ahead}건`
                : REPAIR_STATE[one.state],
            won(one.cost),
            actions(one),
        ];
    });
    const toggle = all
        ? '<a href="/repairs">찾아간 것 빼고 보기</a>'
        : '<a href="/repairs?all=1">찾아간 것도 보기</a>';
    return {
        title: '수리',
        body: `<h1>수리</h1><p><a href="/repairs/new">수리 맡기기</a> ${toggle}</p>
${table('내가 맡긴 물건', ['물건', '상태', '예상 비용', '할 일'], rows, '맡긴 물건이 없습니다.')}`,
    };
}
function kindRadios() {
    return Object.entries(REPAIR_KINDS)
        .map(
            ([key, { name }]) =>
                `<label><input type="radio" name="kind" value="${key}"> ${name}</label>`
        )
        .join(' ');
}
function formPage() {
    return {
        title: '수리 맡기기',
        scripts: ['repair-form'],
        body: `<h1>수리 맡기기</h1>
<section id="draft" hidden aria-label="쓰던 신청서"><p>쓰던 신청서가 있습니다.</p><button type="button" id="draft-load">이어 쓰기</button> <button type="button" id="draft-drop">버리기</button></section>
<form id="repair"><p id="step-label" aria-live="polite">1 / 3 단계</p>
<fieldset data-step="1"><legend>무엇을 맡기나요?</legend>
<label>물건 이름 <input name="name" maxlength="40" autocomplete="off"></label><p>${kindRadios()}</p></fieldset>
<fieldset data-step="2" hidden><legend>조금 더 알려 주세요</legend>
<p data-kind="electric"><label>전원 <select name="power"><option value="">고르세요</option><option value="on">켜진다</option><option value="off">켜지지 않는다</option></select></label></p>
<p data-kind="hand"><label><input type="checkbox" name="blade"> 날도 갈아 주세요 (2,000원)</label></p>
<p data-kind="furniture"><label>가장 긴 쪽(cm) <input name="size" inputmode="numeric" autocomplete="off"></label></p>
<p id="pickup" hidden><label><input type="checkbox" name="pickup"> 가지러 와 주세요 (7,000원)</label></p>
<p id="address" hidden><label>주소 <input name="address" autocomplete="off"></label></p></fieldset>
<fieldset data-step="3" hidden><legend>어디가 고장 났나요?</legend>
<label>고장 난 곳 <textarea name="trouble" maxlength="200"></textarea></label> <output id="room">200자 남음</output>
<p><label><input type="checkbox" name="parts"> 부품을 바꿔도 좋습니다</label></p>
<p id="urgent"><label><input type="checkbox" name="urgent"> 급합니다 (5,000원)</label></p>
<p id="fee" aria-live="polite"></p></fieldset>
<button type="button" id="back" hidden>이전</button> <button type="button" id="next" disabled>다음</button> <button id="send" hidden disabled>접수하기</button></form>
<p id="answer" role="alert"></p>`,
    };
}
export function repairRoutes(shop) {
    const { repairs } = shop;
    return [
        ['GET', '/repairs', ({ user, query }) => listPage(shop, user, query)],
        ['GET', '/repairs/new', () => formPage()],
        [
            'POST',
            '/repairs',
            ({ user, form, say }) => {
                const repair = repairs.receive(user, form);
                say(`접수했습니다. 앞에 ${repairs.ahead(repair)}건 있습니다.`);
                return { json: { to: '/repairs' } };
            },
        ],
        [
            'POST',
            '/repairs/:id/withdraw',
            ({ user, params, say, go }) => {
                repairs.withdraw(user, repairs.find(params.id));
                say('접수를 거두었습니다.');
                go('/repairs');
            },
        ],
        [
            'POST',
            '/repairs/:id/answer',
            ({ user, params, form, say, go }) => {
                const yes = form.yes === 'on';
                repairs.answer(user, repairs.find(params.id), yes);
                say(yes ? '부품을 바꿔 고치겠습니다.' : '그만두었습니다. 검사비만 받습니다.');
                go('/repairs');
            },
        ],
    ];
}
