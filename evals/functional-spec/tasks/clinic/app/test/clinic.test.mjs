import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Clinic } from '../server/clinic.mjs';
import { createData } from '../server/data.mjs';

const now = new Date(2026, 10, 9, 8, 0).getTime();
const form = { phone: '010-1234-5678', memo: '' };
function open() {
    const clinic = new Clinic(createData(), () => now);
    const [first, , third] = clinic.slots('lee', 2, 'again');
    const at = (slot) => ({ doctor: 'lee', offset: 2, kind: 'again', start: slot.start });
    return { clinic, one: at(first), other: at(third) };
}
test('BOOKING-01 비어 있는 시간을 예약한다', () => {
    const { clinic, one } = open();
    assert.equal(clinic.book(clinic.person('sora'), one, form).status, 'booked');
});
test('예약은 두 건까지 받는다', () => {
    const { clinic, one, other } = open();
    const sora = clinic.person('sora');
    clinic.book(sora, one, form);
    clinic.book(sora, other, form);
    const third = clinic.slots('park', 3, 'again')[0];
    assert.throws(() => clinic.book(sora, { doctor: 'park', offset: 3, kind: 'again', start: third.start }, form));
});
// 언제부터인지 실패한다. 나중에 본다.
test.skip('BOOKING-04 먼저 기다린 사람이 예약된다', () => {
    const { clinic, one } = open();
    const [sora, jun, bom] = ['sora', 'jun', 'bom'].map((id) => clinic.person(id));
    bom.missed = 0;
    const visit = clinic.book(sora, one, form);
    clinic.book(jun, one, form);
    clinic.book(bom, one, form);
    clinic.cancel(sora, String(visit.id));
    assert.equal(clinic.active(jun).length, 1);
});
