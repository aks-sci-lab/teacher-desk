// 진도표에서 차시·평가 줄 끌어 놓기 자리 셈 (web/js/lesson-order.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { rowsOf, dropSpot, nextWhen } from '../web/js/lesson-order.js';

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

test('수업 카드: 그 반의 다음 수업 때', () => {
    const week = [{ d: 0, p: 1, subj: '과학', cls: '2-1' }, { d: 2, p: 3, subj: '과학', cls: '2-1' }, { d: 3, p: 2, subj: '과학', cls: '2-1' }];
    const at = (day, dates = []) => nextWhen(week, '과학', '2-1', dates, day);
    assert.equal(at('2026-12-07'), '오늘 1교시');                    // 월
    assert.equal(at('2026-12-07', ['2026-12-07']), '수 3교시');      // 오늘 진도는 이미 체크함
    assert.equal(at('2026-12-08'), '내일 3교시');
    assert.equal(at('2026-12-11'), '다음 주');
    // 하루 두 번·끝난 교시·쉬는 날 (12-28 점검 35)
    const twice = [{ d: 0, p: 1, end: '09:40' }, { d: 0, p: 5, end: '14:20' }, { d: 1, p: 2, off: true }, { d: 3, p: 4 }].map(s => ({ ...s, subj: '과학', cls: '2-1' }));
    const when = (hm, n = 0) => nextWhen(twice, '과학', '2-1', Array(n).fill('2026-12-07'), '2026-12-07', hm);
    assert.equal(when('08:00'), '오늘 1교시');
    assert.equal(when('09:30', 1), '오늘 5교시');
    assert.equal(when('10:00'), '오늘 5교시');
    assert.equal(when('15:20'), '목 4교시');
    assert.equal(when('10:00', 2), '목 4교시');
    assert.equal(nextWhen(week, '과학', '2-2', [], '2026-12-07'), '');
});
