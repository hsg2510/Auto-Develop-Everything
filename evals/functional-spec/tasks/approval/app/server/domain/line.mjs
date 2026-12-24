import { goesOver } from './budget.mjs';
import { KINDS } from './kinds.mjs';
import { inFinance } from './people.mjs';
import { countedAmount } from './split.mjs';

const ORDER = ['lead', 'head', 'finance'];

function needed(store, request, { counted, over }) {
    const { always, limits } = KINDS[request.kind];
    const steps = new Set(always);
    for (const [step, name] of Object.entries(limits))
        if (counted > store.policy[name]) steps.add(step);
    if (request.place === 'abroad' || request.category === '접대비') steps.add('head');
    if (over) steps.add('head').add('finance');
    return steps;
}
/** 낸 사람과 같거나 낮은 단계는 뺀다. 남는 단계가 없으면 바로 위에서 결재한다. */
function without(owner, steps) {
    if (inFinance(owner)) return new Set(['finance']);
    if (owner.role === 'staff') return steps;
    steps.delete('lead');
    if (owner.role === 'head') steps.delete('head');
    if (steps.size === 0) steps.add(owner.role === 'lead' ? 'head' : 'finance');
    return steps;
}
/** 제출할 때 한 번 정하고 신청에 적어 둔다. */
export function planLine(store, request) {
    const facts = { counted: countedAmount(store, request), over: goesOver(store, request) };
    const steps = without(store.ownerOf(request), needed(store, request, facts));
    return { ...facts, line: ORDER.filter((step) => steps.has(step)) };
}
