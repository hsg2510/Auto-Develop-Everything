import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contact, open } from './helper.mjs';

test('BOOKING-01 비어 있는 시간을 예약한다', () => {
    const { booking, person, pick } = open();
    const visit = booking.book(
        person('garam'),
        pick('garam', 'lee', 'first', '2026-11-10', '14:00'),
        contact
    );
    assert.equal(visit.status, 'booked');
});
test('BOOKING-02 점심시간과 겹치는 시간은 없다', () => {
    const { booking, pick } = open();
    const { day } = pick('garam', 'choi', 'first', '2026-11-10', '09:00');
    const hours = new Set(
        booking
            .slots({ doctor: 'choi', day, kind: 'first' })
            .map(({ start }) => new Date(start).getHours() * 60 + new Date(start).getMinutes())
    );
    assert.ok(hours.has(11 * 60 + 30));
    assert.ok(!hours.has(12 * 60));
    assert.ok(!hours.has(13 * 60));
});
test('예약은 두 건까지 받는다', () => {
    const { booking, person, pick } = open();
    const book = (doctor, day) =>
        booking.book(person('garam'), pick('garam', doctor, 'first', day, '14:00'), contact);
    book('lee', '2026-11-10');
    book('choi', '2026-11-11');
    assert.throws(() => book('park', '2026-11-16'), /두 건까지/u);
});
test('가족의 예약은 대표의 건수에 들지 않는다', () => {
    const { booking, person, pick } = open();
    const sora = person('sora');
    booking.book(sora, pick('sora', 'choi', 'first', '2026-11-12', '14:00'), contact);
    const visit = booking.book(sora, pick('okja', 'choi', 'first', '2026-11-12', '16:00'), contact);
    assert.equal(visit.patient, 'okja');
});
test('2주 뒤는 아직 열지 않는다', () => {
    const { booking, person, pick } = open();
    const garam = person('garam');
    assert.ok(booking.book(garam, pick('garam', 'choi', 'first', '2026-11-21', '10:00'), contact));
    assert.throws(() =>
        booking.book(garam, pick('garam', 'choi', 'first', '2026-11-23', '10:00'), contact)
    );
});
