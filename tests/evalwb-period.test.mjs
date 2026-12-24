// 응답 기간 창: 어느 반이 바뀌는지 늘 보이는지 (2026-12-24 "마감 날짜가 안바껴져" → 한 반만 바뀐 것이었음)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

installDom(() => ({}));
const { periodTarget, shortPeriod, until } = await import('../web/js/views/evalwb-period.js');
const list = [1, 2, 3].map(n => ({ eval_id: `e${n}`, name: `1-${n}`, status: 'open', closes_at: '2026-12-30 15:00:00' }));

test('바뀌는 반과 그대로인 반 수를 말해 줌', () => {
    assert.deepEqual(periodTarget(list, ['e2']), { who: '1-2 반만', rest: 2 });
    assert.deepEqual(periodTarget(list, ['e1', 'e3']), { who: '고른 2개 반', rest: 1 });
    assert.deepEqual(periodTarget(list, ['e1', 'e2', 'e3']), { who: '3개 반 모두', rest: 0 });
    assert.deepEqual(periodTarget([{ eval_id: 'e1', name: '물리 A반' }, list[1]], ['e1']), { who: '물리 A 반만', rest: 1 });
    assert.deepEqual(periodTarget(list.slice(0, 1), ['e1']), { who: '', rest: 0 });   // 반이 하나면 예전처럼
});

test('0시 마감은 전날 밤 12시로', () => {
    assert.equal(until(new Date(2026, 11, 31, 0, 0).getTime()), '12/30(수) 밤 12시');
    assert.equal(until(new Date(2026, 11, 31, 0, 1).getTime()), '12/31(목) 00:01');
    assert.equal(until(new Date(2026, 11, 30, 23, 59).getTime()), '12/30(수) 23:59');
});

test('반마다 지금 마감·상태', () => {
    assert.match(shortPeriod(list[0]), /^~ 12\/3[01]\(/);
    assert.match(shortPeriod({ status: 'draft', opens_at: '2026-12-30 01:00:00' }), /^예약 12\//);
    assert.equal(shortPeriod({ status: 'closed', closes_at: '2026-12-30 15:00:00' }), '닫힘');
});
