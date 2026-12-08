// 12-08 사용성 점검 ⑤ 마우스 뒤로 단추·Alt+←: 지나온 메뉴 기록 (web/js/backtrail.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeTrail } from '../web/js/backtrail.js';

test('바로 전 메뉴로 차례로 돌아가고, 처음 메뉴에서는 더 없음', () => {
    const t = makeTrail();
    ['today', 'attendance', 'timetable'].forEach(id => t.push(id));
    assert.equal(t.back(), 'attendance');
    assert.equal(t.back(), 'today');
    assert.equal(t.back(), null);
    assert.equal(t.size, 1);
});

test('같은 메뉴가 잇달아 오면 한 번만 · 돌아간 메뉴가 다시 알려져도 겹치지 않음', () => {
    const t = makeTrail();
    ['today', 'today', 'calendar'].forEach(id => t.push(id));
    assert.equal(t.size, 2);
    const prev = t.back();
    t.push(prev);                 // showView(prev) 가 'view' 를 다시 알림
    assert.equal(t.size, 1);
    t.push(null);
    assert.equal(t.size, 1);
});

test('가장 오래된 것부터 버려 max 개까지만', () => {
    const t = makeTrail(3);
    ['a', 'b', 'c', 'd'].forEach(id => t.push(id));
    assert.equal(t.size, 3);
    assert.equal(t.back(), 'c');
    assert.equal(t.back(), 'b');
    assert.equal(t.back(), null);
});
