// 12-15 전체 점검 고-1: 문서가 열려 있어도 문서와 상관없는 '해 줘' 카드는 먼저
import test from 'node:test';
import assert from 'node:assert/strict';
import { fitsOpenDoc, DOC_SAFE_ACTS } from '../web/js/aidock-docact.js';

const plan = kind => ({ match: true, plan: { kind } });

test('일정·할 일·쪽지·증·결석계는 문서가 열려 있어도 카드', () => {
    for (const k of ['event', 'todo', 'cool', 'pass', 'absence']) assert.equal(fitsOpenDoc(plan(k)), true, k);
    assert.equal(DOC_SAFE_ACTS.size, 5);
});

test('문서를 두고 하는 말일 수 있는 것은 문서와 함께 AI 로', () => {
    for (const k of ['fileorg', 'doc', 'open', 'tidyrules']) assert.equal(fitsOpenDoc(plan(k)), false, k);
});

test('기억해 줘·바로 답은 그대로, 못 알아들으면 AI 로', () => {
    assert.equal(fitsOpenDoc({ match: true, memory: { kind: 'remember' } }), true);
    assert.equal(fitsOpenDoc({ match: true, answer: '오늘 일정 …' }), true);
    assert.equal(fitsOpenDoc({ match: false }), false);
    assert.equal(fitsOpenDoc(null), false);
});
