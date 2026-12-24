// 진도표에서 차시·평가 줄 끌어 놓기 자리 셈 (web/js/lesson-order.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsOf, dropSpot } from '../web/js/lesson-order.js';

const c = { steps: [{ id: 1 }, { id: 2 }, { id: 3 }], evals: [{ area_id: 7, before: 2 }, { area_id: 8, before: 2 }, { area_id: 9, before: null }] };
const rows = rowsOf(c);   // 1 [7] [8] 2 3 [9]
const S = id => ({ kind: 'step', id }), E = id => ({ kind: 'eval', id });

test('평가 줄은 걸린 차시 앞, 자리 없는 것은 맨 끝', () => {
    assert.deepEqual(rows.map(r => r.kind[0] + r.id), ['s1', 'e7', 'e8', 's2', 's3', 'e9']);
    assert.deepEqual(rowsOf({ steps: [{ id: 1 }] }).length, 1);
});
test('평가 줄 옮기기', () => {
    assert.deepEqual(dropSpot(rows, E(9), E(8), false), { before: 2, ahead: 8 });
    assert.deepEqual(dropSpot(rows, E(9), S(2), false), { before: 2, ahead: null });
    assert.deepEqual(dropSpot(rows, E(7), S(3), true), { before: null, ahead: 9 });
    assert.deepEqual(dropSpot(rows, E(7), S(1), false), { before: 1, ahead: null });
});
test('차시 옮기기: 놓은 자리 위 평가는 옮긴 차시 앞에', () => {
    assert.deepEqual(dropSpot(rows, S(3), E(8), false), { before: 2, evals: [7] });
    assert.deepEqual(dropSpot(rows, S(3), S(2), false), { before: 2, evals: [7, 8] });
    assert.deepEqual(dropSpot(rows, S(3), S(1), true), { before: 2, evals: [] });
    assert.deepEqual(dropSpot(rows, S(1), E(9), true), { before: null, evals: [9] });
});
test('제자리에 놓으면 아무 일 없음', () => {
    assert.equal(dropSpot(rows, S(2), S(3), false), null);
    assert.equal(dropSpot(rows, S(2), E(8), true), null);
    assert.equal(dropSpot(rows, S(2), S(2), true), null);
});
