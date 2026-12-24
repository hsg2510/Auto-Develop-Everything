import { dateKey } from '../clock.mjs';
import { doctorPage } from '../pages/doctor.mjs';
import { daysOffPage, logPage, statsPage } from '../pages/manage.mjs';
import { monthlyStats } from '../services/stats.mjs';

const DOCTOR = ['doctor'];
const MANAGER = ['manager'];
const PLANNERS = ['doctor', 'manager'];

/** 이번 달부터 거꾸로 세 달. */
function recentMonths(now) {
    const today = new Date(now);
    return [0, 1, 2].map((back) => {
        const key = dateKey(new Date(today.getFullYear(), today.getMonth() - back, 1)).slice(0, 7);
        return [key, `${Number(key.slice(0, 4))}년 ${Number(key.slice(5))}월`];
    });
}

export function staffRoutes(clinic) {
    const { store, queue, daysOff, journal, now } = clinic;
    const call = ({ user, say, go }) => {
        queue.call(user.id);
        say('환자를 불렀습니다.');
        go('/doctor');
    };
    const finish = ({ user, form, say, go }) => {
        queue.finish(user.id, form);
        say('진료를 끝냈습니다.');
        go('/doctor');
    };
    const addDayOff = ({ user, form, say, go }) => {
        const count = daysOff.add(user, form);
        say(`휴진을 넣었습니다. 취소한 예약: ${count}건`);
        go('/days-off');
    };
    const removeDayOff = ({ user, params, say, go }) => {
        say(`${daysOff.remove(user, params.id)} 휴진을 지웠습니다.`);
        go('/days-off');
    };
    const stats = ({ query }) => {
        const months = recentMonths(now());
        const [[thisMonth]] = months;
        const month = months.find(([key]) => key === query.get('month'))?.[0] ?? thisMonth;
        return statsPage({ month, months, rows: monthlyStats(store, month) });
    };
    const log = ({ query }) => {
        const kind = query.get('kind') ?? '';
        return logPage(journal.entries(kind), kind);
    };
    return [
        ['GET', '/doctor', DOCTOR, ({ user }) => doctorPage(clinic, user)],
        ['POST', '/doctor/call', DOCTOR, call],
        ['POST', '/doctor/finish', DOCTOR, finish],
        ['GET', '/days-off', PLANNERS, ({ user }) => daysOffPage(clinic, user)],
        ['POST', '/days-off', PLANNERS, addDayOff],
        ['POST', '/days-off/:id/remove', PLANNERS, removeDayOff],
        ['GET', '/stats', MANAGER, stats],
        ['GET', '/log', MANAGER, log],
    ];
}
