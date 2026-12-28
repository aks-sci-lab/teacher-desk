// 브리핑 할 일의 날짜 바로 고치기 (12-24): 빠른 단추의 날짜와 고칠 대상
import test from 'node:test';
import assert from 'node:assert/strict';
import { quickDays, evDue } from '../web/js/views/today-merge.js';

test('오늘·내일·다음 월요일 (월요일엔 다음 주 월요일, 일요일엔 내일과 겹쳐 두 개)', () => {
    assert.deepEqual(quickDays('2026-12-24').map(x => x[1]), ['2026-12-24', '2026-12-25', '2026-12-28']);
    assert.deepEqual(quickDays('2026-12-28').map(x => x[1]), ['2026-12-28', '2026-12-29', '2027-01-04']);
    assert.deepEqual(quickDays('2026-12-27').map(x => x[0]), ['오늘', '내일']);
});

test('여러 날 일정은 여기서 안 고침', () => {
    assert.equal(evDue({ id: 1, date: '2026-12-24', end_date: '2026-12-26' }), null);
    assert.deepEqual(evDue({ id: 1, date: '2026-12-24', end_date: null, time: '16:00', text: '제출' }), { id: 1, date: '2026-12-24', time: '16:00', text: '제출', ev: true });
});

test('할 일을 체크해 같이 끝난 마감과 남은 마감의 날짜를 알림에 적음 (12-28 가7)', async () => {
    const { installDom } = await import('./fake_dom.mjs');
    installDom(() => ({}));
    const { todoDoneText, finishedText } = await import('../web/js/undo.js');
    assert.equal(todoDoneText({ finished: false, days: ['2026-12-29'], left: ['2027-01-07'] }), '달력의 마감 12/29(화)도 끝냈어요 — 남은 마감 1/7(목)');
    assert.equal(todoDoneText({ finished: true, title: '연수 안내', deadlines: 1, days: ['2026-12-29'] }), "할 일을 다 해서 '연수 안내'도 끝냈어요 (마감 12/29(화)도)");
    assert.equal(todoDoneText({ finished: true, title: '연수 안내', deadlines: 0, days: [] }), "할 일을 다 해서 '연수 안내'도 끝냈어요");
    assert.equal(finishedText('쪽지를', { done_todos: 1, done_deadlines: 2, done_days: ['2026-12-29', '2027-01-07'] }), '쪽지를 끝냈어요 (이어진 할 일 1개·마감 2개 12/29(화)·1/7(목)도 같이)');
});
