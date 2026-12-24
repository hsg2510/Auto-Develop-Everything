import { dateKey } from '../clock.mjs';
import { feeOf } from '../policy/fees.mjs';

function percent(part, whole) {
    return whole === 0 ? undefined : Math.round((part / whole) * 100);
}
/** 달마다 의사별로 센다. 아직 마감하지 않은 날은 숫자가 바뀔 수 있어 뺀다. */
export function monthlyStats(store, month) {
    const visits = store.visits.filter(
        ({ start }) => dateKey(start).startsWith(month) && store.isClosed(start)
    );
    return store.doctors.map(({ id, name }) => {
        const mine = visits.filter(({ doctor }) => doctor === id);
        const of = (status) => mine.filter((one) => one.status === status);
        const done = of('done');
        const missed = of('missed').length;
        const fees = done.reduce(
            (sum, one) => sum + feeOf(one, store.person(one.patient)).total,
            0
        );
        return {
            name,
            done: done.length,
            missed,
            cancelled: of('cancelled').length,
            missedRate: percent(missed, mine.length),
            fees,
        };
    });
}
