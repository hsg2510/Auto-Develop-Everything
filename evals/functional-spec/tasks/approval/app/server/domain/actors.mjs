import { currentAbsence } from './absence.mjs';
import { isOpen, stepOf } from './kinds.mjs';
import { inFinance } from './people.mjs';
import { CHIEF_LIMIT, DEPUTY_LIMIT } from './policy.mjs';

/** 자리를 비운 사람 대신 결재할 사람. 대리인이 못 하면 한 단계 위로 올라간다. */
function standIn(store, person, request) {
    const absence = currentAbsence(store, person);
    if (!absence) return person;
    const deputy = store.person(absence.deputy);
    if (deputy && deputy.id !== request.owner && request.amount < DEPUTY_LIMIT) return deputy;
    if (person.role === 'head') return store.chief();
    return standIn(store, store.headOf(person.division), request);
}
function financeFor(store, request) {
    const chief = store.chief();
    if (request.amount > CHIEF_LIMIT && request.owner !== chief.id) return [chief];
    return store.people.filter((one) => inFinance(one) && one.id !== request.owner);
}
/** 지금 단계를 결재할 수 있는 사람들. 대신하는 사람이면 instead에 원래 사람이 있다. */
export function actorsOf(store, request) {
    if (!isOpen(request)) return { people: [] };
    const step = stepOf(request);
    if (step === 'finance') return { people: financeFor(store, request) };
    const { team, division } = store.ownerOf(request);
    const person = step === 'lead' ? store.leadOf(team) : store.headOf(division);
    const actor = standIn(store, person, request);
    return { people: [actor], instead: actor === person ? undefined : person };
}
export function isActor(store, user, request) {
    return actorsOf(store, request).people.includes(user);
}
