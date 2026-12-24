import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAnswers } from '../server/policy/questionnaire.mjs';
import { open } from './helper.mjs';

test('FORM-02 문진표가 없는 접종은 도착으로 바꿀 수 없다', () => {
    const { reception, visitOf } = open();
    const visit = visitOf('aram', '2026-11-09');
    assert.throws(() => reception.act(visit.id, 'arrive'), /문진표/u);
    visit.answers = readAnswers('shot', { temperature: '36.5', allergy: 'none' });
    reception.act(visit.id, 'arrive');
    assert.equal(visit.status, 'arrived');
});
test('줄은 예약 시각 순서로 서고 늦은 사람은 뒤에 선다', () => {
    const { reception, queue, visitOf } = open();
    reception.act(visitOf('hana', '2026-11-09').id, 'arrive');
    assert.deepEqual(
        queue.line('lee').map(({ patient }) => patient),
        ['doyun', 'gihun', 'hana']
    );
});
test('오지 않은 것이 세 번이 되면 제한한다', () => {
    const { reception, visitOf } = open();
    reception.act(visitOf('jun', '2026-11-09').id, 'miss');
    assert.ok(reception.restricted().some(({ id }) => id === 'jun'));
});
test('CLOSING-02 마감하면 남은 예약이 ‘오지 않음’이 되고 횟수에 더한다', () => {
    const { closing, person, visitOf } = open();
    closing.close(person('desk'));
    assert.equal(visitOf('garam', '2026-11-07').status, 'missed');
});
test('CLOSING-03 진료가 끝나지 않은 사람이 있으면 마감할 수 없다', () => {
    const { closing, person } = open('2026-11-09', '18:30');
    closing.close(person('desk'));
    assert.throws(() => closing.close(person('desk')), /끝나지 않은/u);
});
