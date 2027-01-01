// 앱 점검 칸: 금요일 오후에 한 번 눈에 띄게, 아래 줄 글
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';
installDom(async () => ({}));
const { lastFriday, due, statusText, renderCheck } = await import('../web/js/appcheck.js');
const at = s => new Date(s);

test('금요일 오후 2시가 지나면 안 열어 본 동안만 눈에 띔', () => {
    for (const [now, want] of [['2027-01-01T13:59:00', 25], ['2027-01-01T14:00:00', 1], ['2027-01-02T09:00:00', 1], ['2027-01-07T23:00:00', 1], ['2027-01-08T15:00:00', 8]]) {
        const f = lastFriday(at(now));
        assert.deepEqual([f.getDate(), f.getDay(), f.getHours()], [want, 5, 14], now);
    }
    assert.equal(due(at('2027-01-01T13:00:00').getTime(), at('2027-01-01T14:30:00')), true);
    assert.equal(due(at('2027-01-01T14:10:00').getTime(), at('2027-01-04T09:00:00')), false);
    assert.equal(due(null, at('2027-01-04T09:00:00')), true);
});

const it = (state, o = {}) => ({ key: state, state, name: state, text: `${state} 글`, ok: 2, unit: '번', by: '', bad: 1, days: ['2026-12-30'], last: '2026-12-30 09:00:00', ...o });
test('아래 줄: 보실 것 수, 없으면 모두 잘 됨, 된 기록이 없으면 그렇게 말하지 않음', () => {
    const c = { urgent: 1, decisions: 0, checks: 9 };
    assert.equal(statusText({ counts: c, report: { todo: 2, items: [] } }), '확인해 주실 것 3');
    assert.equal(statusText({ counts: {}, report: { todo: 0, items: [it('good')] } }), '앱 점검 · 모두 잘 됨');
    assert.equal(statusText({ counts: {}, report: { todo: 0, items: [it('none')] } }), '확인해 주실 것 0');
});

test('보실 것만 단추가 있고, 누르면 답이 감', () => {
    const got = [];
    const box = renderCheck({ from: '2026-12-26', items: [it('bad'), it('good'), it('unsure')] }, { answer: (i, s) => got.push([i.key, s]), retryUpdate() {} });
    const btns = box.querySelectorAll('button');
    assert.deepEqual(btns.map(b => b.textContent), ['괜찮아요', '고쳐 주세요']);
    btns[1].click();
    assert.deepEqual(got, [['bad', 'fix']]);
    assert.match(renderCheck({ items: [], off: true }, {}).textContent, /사용 기록을 꺼/);
});
