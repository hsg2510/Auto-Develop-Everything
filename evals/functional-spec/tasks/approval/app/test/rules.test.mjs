import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createData } from '../server/data.mjs';
import { Desk } from '../server/rules.mjs';

test('팀장이 승인하면 지급을 기다린다', () => {
    const desk = new Desk(createData());
    const request = desk.data.requests[0];
    desk.approve(desk.person('seojun'), request);
    assert.equal(request.status, 'approved');
});
test('이유 없이 반려할 수 없다', () => {
    const desk = new Desk(createData());
    assert.throws(() => desk.reject(desk.person('seojun'), desk.data.requests[0], ''));
});
