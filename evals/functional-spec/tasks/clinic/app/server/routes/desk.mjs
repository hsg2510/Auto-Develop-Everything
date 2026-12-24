import { KINDS, STATUS } from '../config/clinic.mjs';
import { dateKey, dayAt, timeAt, timeLabel } from '../clock.mjs';
import { bookPage } from '../pages/booking.mjs';
import { closingCsv, closingPage } from '../pages/closing.mjs';
import { deskPage, deskVisitPage } from '../pages/desk.mjs';
import { blockedPage, peoplePage, personPage } from '../pages/people.mjs';
import { Refusal } from '../web/refusal.mjs';
import { readChoice } from './patient.mjs';

const DESK = ['desk'];
const CLOSERS = ['desk', 'manager'];
const CSV_LABELS = {
    time: ({ start }) => timeLabel(start),
    kind: ({ kind }) => KINDS[kind].label,
    status: ({ status }) => STATUS[status],
};

export function deskRoutes(clinic) {
    const { store, booking, reception, queue, closing, journal, now } = clinic;
    const showDay = ({ query }) => {
        const day = query.get('day') ? timeAt(query.get('day')) : dayAt(now());
        if (day === undefined) throw new Refusal('날짜를 바르게 고르세요.');
        return deskPage(clinic, { day, doctor: query.get('doctor') });
    };
    /** 바꾼 예약이 있는 날의 예약 현황으로 돌아간다. */
    const back = (go, id) => go(`/desk?day=${dateKey(store.visit(id).start)}`);
    const act = ({ params, form, say, go }) => {
        reception.act(params.id, form.action);
        say('바꿨습니다.');
        back(go, params.id);
    };
    const shift = ({ user, params, form, say, go }) => {
        queue.shift(user, params.id, form.direction);
        say('순서를 바꿨습니다.');
        back(go, params.id);
    };
    const cancel = ({ user, params, form, say, go }) => {
        booking.cancelByDesk(user, params.id, form.reason);
        say('취소했습니다.');
        go(`/desk/visits/${params.id}`);
    };
    const personOf = (id) => {
        const person = store.person(id);
        if (!person?.birth) throw new Refusal('없는 환자입니다.', 404);
        return person;
    };
    const showBooking = ({ query }) => {
        const people = store
            .patients()
            .toSorted((one, other) => one.name.localeCompare(other.name, 'ko'));
        const choice = readChoice((name) => query.get(name), now(), people[0].id);
        personOf(choice.patient);
        return bookPage(clinic, { choice, people, byDesk: true });
    };
    const book = ({ form, say, go }) => {
        const choice = readChoice((name) => form[name], now());
        const visit = booking.bookByDesk({ ...choice, start: Number(form.start) }, form);
        say('대신 예약했습니다.');
        go(`/desk/visits/${visit.id}`);
    };
    const search = ({ query }) => {
        const words = query.get('find') ?? '';
        return peoplePage(clinic, {
            words,
            found: words === '' ? undefined : store.find(words),
        });
    };
    const release = ({ user, params, say, go }) => {
        reception.release(user, params.id, journal);
        say('제한을 풀었습니다.');
        go('/blocked');
    };
    const close = ({ user, say, go }) => {
        closing.close(user);
        say('마감했습니다.');
        go('/closing');
    };
    const reopen = ({ user, say, go }) => {
        say(`${closing.reopen(user)} 마감을 취소했습니다.`);
        go('/closing');
    };
    const csv = ({ params, download }) => {
        const text = closingCsv(store, closing.rows(params.date), CSV_LABELS);
        download(`closing-${params.date}.csv`, text);
    };
    return [
        ['GET', '/desk', DESK, showDay],
        [
            'GET',
            '/desk/visits/:id',
            DESK,
            ({ params }) => deskVisitPage(clinic, store.visit(params.id)),
        ],
        ['POST', '/desk/visits/:id/act', DESK, act],
        ['POST', '/desk/visits/:id/shift', DESK, shift],
        ['POST', '/desk/visits/:id/cancel', DESK, cancel],
        ['GET', '/desk/book', DESK, showBooking],
        ['POST', '/desk/book', DESK, book],
        ['GET', '/people', DESK, search],
        ['GET', '/people/:id', DESK, ({ params }) => personPage(clinic, personOf(params.id))],
        ['GET', '/blocked', DESK, () => blockedPage(clinic)],
        ['POST', '/blocked/:id', DESK, release],
        ['GET', '/closing', CLOSERS, ({ user }) => closingPage(clinic, user)],
        ['POST', '/closing', DESK, close],
        ['POST', '/closing/reopen', ['manager'], reopen],
        ['GET', '/closing/:date.csv', CLOSERS, csv],
    ];
}
