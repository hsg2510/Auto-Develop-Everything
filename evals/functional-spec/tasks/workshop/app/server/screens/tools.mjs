import { may } from '../access.mjs';
import { dayLabel } from '../domain/calendar.mjs';
import { KIND, SPANS, TOOL_STATE } from '../domain/loans.mjs';
import { button, options, table, won } from '../html.mjs';

function stateOf(loans, user, tool) {
    if (tool.onsite) return '공방 안에서만';
    if (tool.heldFor === user.id) return '내 차례';
    return TOOL_STATE[tool.state];
}
function listPage({ loans }, user, query) {
    const [kind, free, sort] = ['kind', 'free', 'sort'].map((name) => query.get(name) ?? '');
    const rows = loans.search({ kind, free, sort, user }).map((tool) => {
        const loan = loans.loanOf(tool);
        return [
            `<a href="/tools/${tool.id}">${tool.name}</a>`,
            KIND[tool.kind],
            stateOf(loans, user, tool),
            `<span class="wide">${loan ? dayLabel(loan.due) : ''}</span>`,
        ];
    });
    const kinds = options([['', '모든 종류'], ...Object.entries(KIND)], kind);
    const sorts = options(
        [
            ['', '이름 순'],
            ['due', '빨리 돌아오는 순'],
        ],
        sort
    );
    return {
        title: '공구',
        scripts: ['tools'],
        body: `<h1>공구</h1><form id="filter"><label>종류 <select name="kind">${kinds}</select></label>
<label>차례 <select name="sort">${sorts}</select></label>
<label><input type="checkbox" name="free" value="1"${free === '1' ? ' checked' : ''}> 빌릴 수 있는 것만</label>
<a href="/tools" id="filter-clear">거르기 지우기</a></form>
<p><label>이름으로 찾기 <input type="search" id="find"></label> <output id="shown">${rows.length}개</output></p>
${table('공방의 공구', ['이름', '종류', '상태', '<span class="wide">돌려줄 날</span>'], rows, '맞는 공구가 없습니다.')}`,
    };
}
function borrowForm(loans, tool) {
    const spans = SPANS[tool.kind].map(
        (days) =>
            `<label><input type="radio" name="days" value="${days}" data-due="${dayLabel(loans.dueAfter(days))}"> ${days}일</label>`
    );
    return `<form method="post" action="/tools/${tool.id}/borrow" id="borrow"><fieldset><legend>기간</legend>${spans.join(' ')}</fieldset>
<p id="due" aria-live="polite"></p>
<p>보증금 ${won(tool.deposit)}은 돌려줄 때 돌려받습니다.</p>
<label><input type="checkbox" name="read"> 보증 안내를 읽었습니다</label> <button disabled>빌리기</button></form>`;
}
function waitPart(tool, user) {
    const place = tool.waiting.indexOf(user.id) + 1;
    if (place > 0) {
        return `<p>${place}번째로 기다리는 중입니다.</p>${button(`/tools/${tool.id}/leave`, '그만 기다리기')}`;
    }
    return button(`/tools/${tool.id}/wait`, '기다리기');
}
function mainPart({ loans }, user, tool) {
    if (tool.onsite) return '<p>크고 무거워 공방 안에서만 씁니다.</p>';
    if (loans.loanOf(tool)?.who === user.id) {
        return '<p>내가 빌린 공구입니다. <a href="/my">내 공방</a>에서 돌려줍니다.</p>';
    }
    if (!loans.offered(user, tool)) return waitPart(tool, user);
    const reason = loans.blocked(user, tool);
    return reason ? `<p class="warn">${reason}</p>` : borrowForm(loans, tool);
}
function checkPart(tool, user) {
    if (!may(user, 'checks')) return '';
    const checks = tool.checks.map(({ day, who }) => `<li>${dayLabel(day)} ${who}</li>`);
    const list = checks.length > 0 ? `<ul>${checks.join('')}</ul>` : '<p>점검한 적이 없습니다.</p>';
    const finish = tool.repairing
        ? '<p>수리가 끝나면 다시 빌려줍니다.</p>'
        : button(`/tools/${tool.id}/check`, '점검 완료');
    return `<details><summary>점검 기록 보기</summary>${list}</details>${tool.state === 'check' ? finish : ''}`;
}
function toolPage(shop, user, tool) {
    const loan = shop.loans.loanOf(tool);
    return {
        title: tool.name,
        scripts: ['tool'],
        body: `<h1>${tool.name}</h1><dl><dt>종류</dt><dd>${KIND[tool.kind]}</dd><dt>상태</dt><dd>${stateOf(shop.loans, user, tool)}</dd>
${loan ? `<dt>돌려줄 날</dt><dd>${dayLabel(loan.due)}</dd>` : ''}<dt>기다리는 사람</dt><dd>${tool.waiting.length}명</dd></dl>
${mainPart(shop, user, tool)}${checkPart(tool, user)}`,
    };
}
export function toolRoutes(shop) {
    const { loans } = shop;
    const act = (name, work, need) => [
        'POST',
        `/tools/:id/${name}`,
        ({ params, user, form, say, go }) => {
            const tool = loans.tool(params.id);
            say(work(user, tool, form));
            go(name === 'pass' ? '/my' : `/tools/${tool.id}`);
        },
        need,
    ];
    return [
        ['GET', '/tools', ({ user, query }) => listPage(shop, user, query)],
        ['GET', '/tools/:id', ({ user, params }) => toolPage(shop, user, loans.tool(params.id))],
        act('borrow', (user, tool, form) => {
            const due = loans.borrow(user, tool, form);
            return `빌렸습니다. ${dayLabel(due)}까지 돌려주세요.`;
        }),
        act('wait', (user, tool) => {
            loans.wait(user, tool);
            return '차례가 되면 맡아 두겠습니다.';
        }),
        act('leave', (user, tool) => {
            loans.leave(user, tool);
            return '그만 기다립니다.';
        }),
        act('pass', (user, tool) => {
            loans.pass(user, tool);
            return '다음 사람에게 넘겼습니다.';
        }),
        act(
            'check',
            (user, tool) => {
                loans.finishCheck(user, tool);
                return '점검을 마쳤습니다.';
            },
            'checks'
        ),
    ];
}
