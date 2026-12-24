import { KINDS } from '../config/clinic.mjs';
import { dayLabel, timeLabel } from '../clock.mjs';
import { won } from '../web/html.mjs';
import { feeOf } from '../policy/fees.mjs';

export function whenLabel({ start }) {
    return `${dayLabel(start)} ${timeLabel(start)}`;
}
export function describeVisit(store, one) {
    const { name } = store.person(one.patient);
    return `${whenLabel(one)} · ${name} · ${store.doctor(one.doctor).name} · ${KINDS[one.kind].label}`;
}
export function feeLabel(store, visit) {
    const { total, reasons } = feeOf(visit, store.person(visit.patient));
    return reasons.length === 0 ? won(total) : `${won(total)} (${reasons.join(', ')})`;
}
