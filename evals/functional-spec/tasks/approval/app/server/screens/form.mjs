import { today } from '../clock.mjs';
import { edits, findSeen, writes } from '../domain/access.mjs';
import { createDraft, editRequest } from '../domain/draft.mjs';
import { ALLOWANCE, CATEGORIES, KINDS, PLACES } from '../domain/kinds.mjs';
import { esc, hidden, input, select, won } from '../web/html.mjs';
import { Refusal } from '../web/refusal.mjs';
import { only } from './layout.mjs';

const same = (values) => values.map((one) => [one, one]);

function spendingFields(values) {
    return `<p>${input('거래처', 'vendor', values.vendor, 'required maxlength="30"')}</p>
<p>${input('쓴 날', 'usedOn', values.usedOn, `type="date" required max="${today}"`)}</p>
<p>${input('금액', 'amount', values.amount, 'required inputmode="numeric"')}</p>`;
}
const fieldsOf = {
    expense: (values) => `${spendingFields(values)}
<p>${select('분류', 'category', same(CATEGORIES), values.category, '고르세요')}</p>
<p>${input('영수증 번호', 'receipt', values.receipt, 'maxlength="20"')}</p>`,
    card: (values) => `${spendingFields(values)}
<p>${input('카드 번호 뒤 네 자리', 'cardNo', values.cardNo, 'required inputmode="numeric" maxlength="4"')}</p>`,
    trip: (values) => `<p>${select('가는 곳', 'place', Object.entries(PLACES), values.place)}</p>
<p>${input('떠나는 날', 'startOn', values.startOn, 'type="date" required')}</p>
<p>${input('돌아오는 날', 'endOn', values.endOn, 'type="date" required')}</p>
<p>${input('교통비와 숙박비', 'base', values.base, 'required inputmode="numeric"')}</p>
<p>일비는 하루에 국내 ${won(ALLOWANCE.domestic)}, 해외 ${won(ALLOWANCE.abroad)}입니다. 합계: <output></output></p>`,
};
function formPage({ kind, to, title, values = {} }) {
    const trip =
        kind === 'trip'
            ? ` data-trip data-domestic="${ALLOWANCE.domestic}" data-abroad="${ALLOWANCE.abroad}"`
            : '';
    return `<h1>${title}</h1><p>${KINDS[kind].hint}</p>
<form method="post" action="${to}"${trip}>${hidden('kind', kind)}
<p>${input('제목', 'title', values.title, 'required maxlength="40"')}</p>
${fieldsOf[kind](values)}
<p><label>설명 <textarea name="memo" maxlength="200">${esc(values.memo)}</textarea></label></p>
<p id="memo-help" hidden>누구를 왜 만났는지 10자 이상 적으세요.</p>
<p>${input('예산 초과 사유', 'overReason', values.overReason, 'maxlength="100"')}</p>
<p><label><input type="checkbox" name="urgent"${values.urgent ? ' checked' : ''}> 급함</label></p>
<button>저장</button></form>`;
}
function choicePage() {
    const kinds = Object.entries(KINDS).map(
        ([key, { label, hint }]) => `<li><a href="/new/${key}">${label}</a> ${hint}</li>`
    );
    return `<h1>새 신청</h1><p>무엇을 신청할까요?</p><ul>${kinds.join('')}</ul>`;
}
/** 저장하지 못하면 적던 것을 그대로 두고 이유를 알린다. */
function saveOr(page, say, work) {
    try {
        work();
    } catch (error) {
        if (!(error instanceof Refusal)) throw error;
        say(error.message);
        return formPage(page);
    }
}

function newPage(kind) {
    return { kind, to: '/requests', title: `새 ${KINDS[kind].label} 신청` };
}
function editPage({ id, kind }) {
    return { kind, to: `/requests/${id}/edit`, title: '신청 고치기' };
}

export function formRoutes(store) {
    return [
        [
            'GET',
            '/new',
            ({ user }) => {
                only(writes(user));
                return choicePage();
            },
        ],
        [
            'GET',
            '/new/:kind',
            ({ user, params }) => {
                only(writes(user));
                if (!Object.hasOwn(KINDS, params.kind)) throw new Refusal('없는 화면입니다', 404);
                return formPage(newPage(params.kind));
            },
        ],
        [
            'POST',
            '/requests',
            ({ user, form, say, go }) => {
                if (!Object.hasOwn(KINDS, form.kind ?? ''))
                    throw new Refusal('신청 종류를 고르세요.');
                return saveOr({ ...newPage(form.kind), values: form }, say, () => {
                    const { id } = createDraft(store, user, form.kind, form);
                    say('저장했습니다. 제출해야 결재가 시작됩니다.');
                    go(`/requests/${id}`);
                });
            },
        ],
        [
            'GET',
            '/requests/:id/edit',
            ({ user, params }) => {
                const request = findSeen(store, user, params.id);
                if (!edits(user, request)) throw new Refusal('고칠 수 없는 신청입니다', 403);
                return formPage({ ...editPage(request), values: request });
            },
        ],
        [
            'POST',
            '/requests/:id/edit',
            ({ user, params, form, say, go }) => {
                const request = findSeen(store, user, params.id);
                return saveOr({ ...editPage(request), values: form }, say, () => {
                    editRequest(user, request, form);
                    say('고쳤습니다. 제출해야 결재가 이어집니다.');
                    go(`/requests/${request.id}`);
                });
            },
        ],
    ];
}
