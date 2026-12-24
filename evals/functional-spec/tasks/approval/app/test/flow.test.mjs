import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approve, askMore, hold, reject } from '../server/domain/decision.mjs';
import { createDraft, editRequest } from '../server/domain/draft.mjs';
import { submit } from '../server/domain/flow.mjs';
import { openStore, versionOf } from './helpers.mjs';

const lunch = {
    title: '점심 회의',
    vendor: '느티나무집',
    usedOn: '2026-11-17',
    amount: '120,000',
    category: '식비',
    receipt: 'R-77',
};

test('팀장이 승인하면 지급을 기다린다', () => {
    const store = openStore();
    const request = store.request(1);
    approve(store, store.person('seojun'), request, versionOf(request));
    assert.equal(request.status, 'approved');
});
test('이유 없이 반려할 수 없다', () => {
    const store = openStore();
    const request = store.request(1);
    assert.throws(() => reject(store, store.person('seojun'), request, versionOf(request)));
    assert.equal(request.status, 'review');
});
test('보류하면 신청한 사람에게 까닭과 함께 알린다', () => {
    const store = openStore();
    const request = store.request(1);
    hold(store, store.person('seojun'), request, {
        ...versionOf(request),
        reason: '영수증 확인 중',
    });
    assert.equal(request.status, 'held');
    assert.equal(request.log.at(-1).why, '영수증 확인 중');
});
test('보완해서 제출하면 요청한 단계로 돌아간다', () => {
    const store = openStore();
    const owner = store.person('haneul');
    const request = createDraft(store, owner, 'expense', lunch);
    submit(store, owner, request);
    askMore(store, store.person('seojun'), request, {
        ...versionOf(request),
        reason: '참석한 사람을 적으세요',
    });
    editRequest(owner, request, { ...lunch, memo: '디자인팀 네 명' });
    submit(store, owner, request);
    assert.equal(request.status, 'review');
    assert.deepEqual(request.line, ['lead']);
});
