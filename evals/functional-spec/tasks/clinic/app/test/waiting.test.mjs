import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contact, open } from './helper.mjs';

test('WAITING-01 찬 시간을 고르면 기다린다', () => {
    const { booking, waiting, person, pick } = open();
    const jun = person('jun');
    assert.equal(
        booking.book(jun, pick('jun', 'lee', 'again', '2026-11-11', '10:00'), contact),
        undefined
    );
    assert.equal(waiting.position(waiting.waitsOf(['jun'])[0]), 2);
});
test('WAITING-02 자리가 나면 먼저 기다린 사람이 예약된다', () => {
    const { booking, person, visitOf } = open();
    booking.cancel(person('sora'), visitOf('sora', '2026-11-11').id);
    assert.equal(visitOf('doyun', '2026-11-11').status, 'booked');
});
test('CHANGE-03 날짜와 시간을 옮긴다', () => {
    const { booking, person, pick, visitOf } = open();
    const visit = visitOf('sora', '2026-11-11');
    booking.move(person('sora'), visit.id, pick('sora', 'lee', 'again', '2026-11-12', '15:00'));
    assert.equal(visitOf('sora', '2026-11-12'), visit);
});
test('옮기기는 두 번까지 할 수 있다', () => {
    const { booking, person, pick, visitOf } = open();
    const { id } = visitOf('sora', '2026-11-11');
    const move = (day) =>
        booking.move(person('sora'), id, pick('sora', 'lee', 'again', day, '15:00'));
    move('2026-11-12');
    move('2026-11-16');
    assert.throws(() => move('2026-11-17'));
});
