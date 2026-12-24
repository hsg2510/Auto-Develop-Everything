import { RULES } from '../config/clinic.mjs';
import { MINUTE } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';

/** 의사마다 있는 줄. 도착한 사람이 들어오고 의사가 앞에서부터 부른다. */
export class Queue {
    constructor({ store, journal, now }) {
        Object.assign(this, { store, journal, now });
    }
    line(doctor) {
        return this.store.queues[doctor].map((id) => this.store.visit(id));
    }
    placeOf(visit) {
        return this.store.queues[visit.doctor].indexOf(visit.id) + 1;
    }
    /** 예약 시각 순서로 선다. 많이 늦은 사람은 제때 온 사람들 뒤에 선다. */
    join(visit) {
        visit.late = this.now() - visit.start > RULES.lateMinutes * MINUTE;
        const goesBefore = (one) =>
            visit.late === Boolean(one.late) ? visit.start < one.start : !visit.late;
        const at = this.line(visit.doctor).findIndex((one) => goesBefore(one));
        const ids = this.store.queues[visit.doctor];
        ids.splice(at === -1 ? ids.length : at, 0, visit.id);
    }
    remove({ doctor, id }) {
        this.store.queues[doctor] = this.store.queues[doctor].filter((one) => one !== id);
    }
    /** 접수대가 한 칸 앞이나 뒤로 옮긴다. */
    shift(actor, id, direction) {
        const visit = this.store.visit(id);
        const ids = this.store.queues[visit.doctor];
        const from = ids.indexOf(visit.id);
        const to = direction === 'up' ? from - 1 : from + 1;
        if (from === -1 || to < 0 || to >= ids.length) throw new Refusal('더 옮길 수 없습니다.');
        [ids[from], ids[to]] = [ids[to], ids[from]];
        const { name } = this.store.person(visit.patient);
        const doctor = this.store.doctor(visit.doctor).name;
        this.journal.write(
            actor,
            'order',
            `${doctor} · ${name} · ${from + 1}번째에서 ${to + 1}번째로`
        );
    }
    current(doctor) {
        return this.store.visits.find((one) => one.doctor === doctor && one.status === 'seeing');
    }
    call(doctor) {
        if (this.current(doctor)) throw new Refusal('보고 있는 환자의 진료를 먼저 끝내세요.');
        const [next] = this.line(doctor);
        if (!next) throw new Refusal('기다리는 환자가 없습니다.');
        this.remove(next);
        next.status = 'seeing';
    }
    finish(doctor, form) {
        const visit = this.current(doctor);
        if (!visit) throw new Refusal('보고 있는 환자가 없습니다.');
        const finding = (form.finding ?? '').trim();
        if (finding === '') throw new Refusal('소견을 적으세요.');
        Object.assign(visit, { status: 'done', finding, guide: (form.guide ?? '').trim() });
    }
}
