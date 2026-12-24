import { readFileSync } from 'node:fs';
import { KINDS } from '../config/clinic.mjs';
import { dayAt, timeAt } from '../clock.mjs';
import { bookPage, movePage } from '../pages/booking.mjs';
import { familyPage } from '../pages/family.mjs';
import { feesPage, loginPage, noticesPage } from '../pages/info.mjs';
import { questionnairePage } from '../pages/questionnaire.mjs';
import { visitPage, visitsPage } from '../pages/visits.mjs';
import { readAnswers } from '../policy/questionnaire.mjs';
import { homeOf } from '../web/layout.mjs';
import { Refusal } from '../web/refusal.mjs';

const PATIENT = ['patient'];
const formScript = readFileSync(new URL('../web/form.js', import.meta.url), 'utf8');

/** 주소나 양식에서 고른 것을 읽는다. 고르지 않은 것은 처음 값으로 채운다. */
export function readChoice(read, now, patient) {
    const day = read('day') ? timeAt(read('day')) : dayAt(now);
    if (day === undefined) throw new Refusal('날짜를 바르게 고르세요.');
    return {
        patient: read('patient') ?? patient,
        doctor: read('doctor') ?? 'lee',
        day,
        kind: read('kind') ?? 'first',
    };
}

export function patientRoutes(clinic) {
    const { store, booking, waiting, notices, family, now } = clinic;
    const enter = ({ form, session, go }) => {
        const user = store.person(form.id);
        if (!user?.role) throw new Refusal('들어올 수 없는 사람입니다.');
        session.user = user.id;
        go(homeOf(user));
    };
    const leave = ({ session, go }) => {
        delete session.user;
        go('/login');
    };
    const showBooking = ({ user, query }) => {
        const choice = readChoice((name) => query.get(name), now(), user.id);
        const people = booking.peopleOf(user);
        if (!people.some(({ id }) => id === choice.patient))
            throw new Refusal('등록한 가족만 대신 예약할 수 있습니다.', 403);
        return bookPage(clinic, { choice, people, byDesk: false });
    };
    const book = ({ user, form, say, go }) => {
        const choice = readChoice((name) => form[name], now(), user.id);
        const visit = booking.book(user, { ...choice, start: Number(form.start) }, form);
        if (visit) {
            say(
                KINDS[visit.kind].needsForm ? '예약했습니다. 문진표도 내 주세요.' : '예약했습니다.'
            );
        } else {
            say('자리가 나면 자동으로 예약됩니다.');
        }
        go('/visits');
    };
    const cancel = ({ user, params, say, go }) => {
        booking.cancel(user, params.id);
        say('취소했습니다.');
        go('/visits');
    };
    const showMove = ({ user, params, query }) => {
        const visit = booking.ownVisit(user, params.id);
        return movePage(clinic, visit, timeAt(query.get('day')) ?? dayAt(visit.start));
    };
    const move = ({ user, params, form, say, go }) => {
        booking.move(user, params.id, { day: timeAt(form.day), start: Number(form.start) });
        say('예약을 옮겼습니다.');
        go(`/visits/${params.id}`);
    };
    /** 문진표는 환자가 쓰거나, 종이로 받은 것을 접수대가 옮겨 적는다. */
    const formVisit = (user, id) => {
        const visit = user.role === 'desk' ? store.visit(id) : booking.ownVisit(user, id);
        if (!KINDS[visit.kind].needsForm) throw new Refusal('문진표가 필요 없는 예약입니다.');
        if (visit.status !== 'booked')
            throw new Refusal('도착한 뒤에는 문진표를 고칠 수 없습니다.');
        return visit;
    };
    const submitForm = ({ user, params, form, say, go }) => {
        const visit = formVisit(user, params.id);
        visit.answers = readAnswers(visit.kind, form);
        say('문진표를 냈습니다.');
        go(user.role === 'desk' ? `/desk/visits/${visit.id}` : `/visits/${visit.id}`);
    };
    const leaveWait = ({ user, params, say, go }) => {
        waiting.leave(
            booking.peopleOf(user).map(({ id }) => id),
            params.id
        );
        say('그만 기다립니다.');
        go('/visits');
    };
    const addFamily = ({ user, form, say, go }) => {
        family.add(user, form);
        say('가족을 등록했습니다.');
        go('/family');
    };
    const removeFamily = ({ user, params, say, go }) => {
        family.remove(user, params.id);
        say('목록에서 뺐습니다.');
        go('/family');
    };
    return [
        ['GET', '/login', undefined, () => loginPage(store.people)],
        ['POST', '/login', undefined, enter],
        ['POST', '/logout', undefined, leave],
        [
            'GET',
            '/form.js',
            undefined,
            ({ download }) => download('', formScript, 'text/javascript'),
        ],
        ['GET', '/', PATIENT, showBooking],
        ['GET', '/visits', PATIENT, ({ user }) => visitsPage(clinic, user)],
        ['POST', '/visits', PATIENT, book],
        [
            'GET',
            '/visits/:id',
            PATIENT,
            ({ user, params }) => visitPage(clinic, booking.ownVisit(user, params.id)),
        ],
        ['POST', '/visits/:id/cancel', PATIENT, cancel],
        ['GET', '/visits/:id/move', PATIENT, showMove],
        ['POST', '/visits/:id/move', PATIENT, move],
        [
            'GET',
            '/visits/:id/form',
            ['patient', 'desk'],
            ({ user, params }) => questionnairePage(store, formVisit(user, params.id)),
        ],
        ['POST', '/visits/:id/form', ['patient', 'desk'], submitForm],
        ['POST', '/waits/:id/leave', PATIENT, leaveWait],
        ['GET', '/family', PATIENT, ({ user }) => familyPage(clinic, user)],
        ['POST', '/family', PATIENT, addFamily],
        ['POST', '/family/:id/remove', PATIENT, removeFamily],
        ['GET', '/fees', PATIENT, () => feesPage()],
        ['GET', '/notices', PATIENT, ({ user }) => noticesPage(notices.open(user))],
    ];
}
