import { monthLabel, today } from '../clock.mjs';
import { config } from '../config.mjs';
import { actorsOf } from './actors.mjs';
import { sendMail } from './mail.mjs';
import { takesDeputy } from './people.mjs';

const owner = (store, request) => [store.ownerOf(request)];
const actors = (store, request) => actorsOf(store, request).people;
const approvers = (store, request) => request.approvals.map(({ who }) => store.person(who));

/** 일이 생기면 누구에게 무엇을 알리는지. optional은 받는 사람이 끌 수 있다. */
const RULES = {
    asked: { to: [actors], text: '결재할 신청이 왔습니다' },
    finished: { to: [owner], text: '승인이 끝났습니다', optional: true },
    rejected: { to: [owner, approvers], text: '반려되었습니다' },
    supplement: { to: [owner], text: '보완 요청을 받았습니다' },
    paid: { to: [owner], text: '지급되었습니다', optional: true },
    payCanceled: { to: [owner], text: '지급이 취소되었습니다' },
};
export const OPTIONAL = Object.entries(RULES)
    .filter(([, { optional }]) => optional)
    .map(([name, { text }]) => ({ name, text }));

function send(store, person, notice) {
    if (person.muted.includes(notice.name)) return;
    store.notices.push({ id: store.next(), to: person.id, on: today, read: false, ...notice });
    if (config.features.mail) sendMail(person, notice.text);
}
function tell(store, name, { request, user }) {
    const { to, text } = RULES[name];
    const people = new Set(to.flatMap((find) => find(store, request)));
    const urgent = name === 'asked' && request.urgent ? '[급함] ' : '';
    for (const person of people)
        if (person !== user)
            send(store, person, {
                name,
                request: request.id,
                text: `${urgent}${text}: ${request.title}`,
            });
}
export function watchForNotices(store) {
    for (const name of Object.keys(RULES))
        store.events.on(name, (detail) => tell(store, name, detail));
    // 거둔 신청을 결재하러 들어가지 않게 아직 읽지 않은 요청을 치운다.
    store.events.on('withdrawn', ({ request }) => {
        store.notices = store.notices.filter(
            (one) => one.read || one.name !== 'asked' || one.request !== request.id
        );
    });
    store.events.on('closed', ({ month }) => {
        for (const person of store.people.filter(takesDeputy))
            send(store, person, { name: 'closed', text: `${monthLabel(month)}을 마감했습니다` });
    });
}
export function noticesOf(store, user) {
    return store.notices.filter(({ to }) => to === user.id).toReversed();
}
export function unreadOf(store, user) {
    return noticesOf(store, user).filter(({ read }) => !read).length;
}
export function readNotice(store, user, id) {
    const notice = noticesOf(store, user).find((one) => String(one.id) === id);
    if (notice) notice.read = true;
    return notice;
}
export function readAll(store, user) {
    for (const notice of noticesOf(store, user)) notice.read = true;
}
export function chooseNotices(user, wanted) {
    user.muted = OPTIONAL.map(({ name }) => name).filter((name) => !wanted.includes(name));
}
