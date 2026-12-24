import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAmount, readForm } from '../server/domain/form.mjs';
import { toCsv } from '../server/domain/report.mjs';

test('금액은 쉼표와 원을 떼고 읽는다', () => {
    assert.equal(parseAmount('1,200,000원'), 1_200_000);
    assert.ok(Number.isNaN(parseAmount('백만 원')));
});
test('출장 금액에 일비를 더한다', () => {
    const trip = readForm('trip', {
        title: '대전 출장',
        place: 'domestic',
        startOn: '2026-11-24',
        endOn: '2026-11-25',
        base: '100000',
    });
    assert.equal(trip.amount, 160_000);
});
test('CSV의 글이 수식으로 읽히지 않는다', () => {
    assert.match(toCsv([['=1+1', 3]]), /'=1\+1,3/u);
});
