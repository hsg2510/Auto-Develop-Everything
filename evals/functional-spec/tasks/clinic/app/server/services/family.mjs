import { RULES } from '../config/clinic.mjs';
import { ageOn, timeAt } from '../clock.mjs';
import { Refusal } from '../web/refusal.mjs';

export const RELATIONS = ['자녀', '부모', '배우자'];

/** 대신 예약해 줄 가족을 등록한다. */
export class Family {
    constructor({ store, booking, waiting, now }) {
        Object.assign(this, { store, booking, waiting, now });
    }
    add(user, form) {
        const name = (form.name ?? '').trim();
        const { birth, relation } = form;
        if (name === '' || !RELATIONS.includes(relation))
            throw new Refusal('이름과 관계를 적으세요.');
        const born = timeAt(birth);
        if (born === undefined || born > this.now())
            throw new Refusal('태어난 날을 바르게 적으세요.');
        const members = this.store.familyOf(user.id);
        if (members.some((one) => one.name === name && one.birth === birth))
            throw new Refusal('이미 등록한 가족입니다.');
        if (members.length >= RULES.familyMembers)
            throw new Refusal('가족은 네 명까지 등록할 수 있습니다.');
        if (ageOn(birth, this.now()) >= RULES.consentAge && form.consent !== 'yes')
            throw new Refusal('만 14세 이상은 본인의 동의를 받고 표시하세요.');
        const known = this.store.people.find(
            (one) => one.guardian === user.id && one.name === name && one.birth === birth
        );
        if (known) Object.assign(known, { removed: false, relation });
        else
            this.store.people.push({
                id: `family-${this.store.nextId()}`,
                name,
                birth,
                relation,
                guardian: user.id,
                phone: user.phone,
                misses: [],
            });
    }
    /** 진료 기록이 남아야 하므로 지우지 않고 목록에서만 뺀다. */
    remove(user, id) {
        const member = this.store.familyOf(user.id).find((one) => one.id === id);
        if (!member) throw new Refusal('등록한 가족이 아닙니다.', 404);
        if (this.booking.active(id).length > 0)
            throw new Refusal('잡아 둔 예약이 있어 지울 수 없습니다. 예약을 먼저 취소하세요.');
        for (const { id: wait } of this.waiting.waitsOf([id]))
            this.waiting.leave([id], String(wait));
        member.removed = true;
    }
}
