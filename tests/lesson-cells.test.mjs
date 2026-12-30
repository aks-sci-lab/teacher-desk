// 시간표 칸의 '어디까지 했나' 셈 (web/js/lesson-cells.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { cellNote } from '../web/js/lesson-cells.js';

const l = { p: 2, subj: '통합과학', cls: '2-3' };
const wk = {
    logs: [{ day: '2026-12-28', p: 2, subj: '통합과학', cls: '2-3', text: '전자의 이동까지' }, { day: '2026-12-28', p: 3, subj: '고급물리학', cls: '', text: '토크' }],
    plan: { '2026-12-29|통합과학|2-3': '3차시 산화' },
    last: { '통합과학|2-3': { day: '2026-12-29', p: null, text: '3차시 산화' } },
};

test('적은 수업은 그 글, 아직 안 한 수업은 지난 수업', () => {
    assert.equal(cellNote(wk, { day: '2026-12-28', p: 2, l, past: true }).text, '전자의 이동까지');
    const next = cellNote(wk, { day: '2026-12-31', p: 2, l, past: false });
    assert.deepEqual([next.text, next.last.text], ['', '3차시 산화']);
    const missed = cellNote(wk, { day: '2026-12-30', p: 2, l, past: true });   // 수업을 못 한 날은 비움
    assert.deepEqual([missed.text, missed.last], ['', null]);
});

test('진도표 ✓ 는 같은 반이 하루 두 번이면 마지막 칸에만', () => {
    const mine = [l, { ...l, p: 5 }];
    assert.equal(cellNote(wk, { day: '2026-12-29', p: 2, l, past: true, mine }).text, '');
    assert.equal(cellNote(wk, { day: '2026-12-29', p: 5, l: mine[1], past: true, mine }).text, '3차시 산화');
});

test('시간표에 없는 수업·바뀐 수업의 기록도 보임', () => {
    assert.equal(cellNote(wk, { day: '2026-12-28', p: 3, l: null }).extra[0].text, '토크');
    const n = cellNote(wk, { day: '2026-12-28', p: 2, l: { ...l, cls: '2-1' }, past: true });
    assert.deepEqual([n.text, n.extra.length], ['', 1]);
    assert.deepEqual(cellNote(null, { day: '2026-12-28', p: 2, l, past: false }), { text: '', last: null, extra: [] });
});
