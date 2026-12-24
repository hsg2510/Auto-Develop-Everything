import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timeAt } from '../server/clock.mjs';
import { feeOf } from '../server/policy/fees.mjs';

const adult = { birth: '1988-04-12' };
const fee = (kind, day, clock, person = adult) =>
    feeOf({ kind, start: timeAt(day, clock) }, person).total;

test('FEE-01 낮에는 기본 진료비를 받는다', () => {
    assert.equal(fee('first', '2026-11-10', '10:00'), 16_500);
    assert.equal(fee('again', '2026-11-10', '16:30'), 11_800);
});
test('FEE-02 저녁과 토요일에는 30%를 더한다', () => {
    assert.equal(fee('again', '2026-11-10', '17:00'), 15_300);
    assert.equal(fee('test', '2026-11-14', '10:00'), 36_400);
    assert.equal(fee('shot', '2026-11-14', '10:00'), 32_000);
});
test('FEE-03 나이에 따라 깎는다', () => {
    assert.equal(fee('again', '2026-11-10', '10:00', { birth: '2022-01-10' }), 5900);
    assert.ok(fee('again', '2026-11-10', '10:00', { birth: '1950-02-03' }) < 11_800);
});
