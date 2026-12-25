// 12-24 이름이 같은 분이 둘이면 [✉ 새 쪽지]가 첫 번째 분께 가던 고장 (web/js/views/messenger.js memoMore, 12-25 부터 ⋯ 안)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const P = (name, dept) => ({ label: `(${name})1`, dept, name });
const memo = (id, detail) => ({ id, source: 'cool', title: `안내 ${id}`, body: '확인 부탁드립니다', status: 'read', received_at: '2026-12-10 09:00:00', who: { role: 'from', name: '박노을', detail } });
const memos = [memo(1, '행정실'), memo(2, '')];
const { doc } = installDom(async (method, path) => {
    if (path === '/api/messenger/people') return { people: [P('박노을', '과학과'), P('박노을', '행정실')] };
    if (path === '/api/items') return memos;
    const id = path.match(/^\/api\/items\/(\d+)$/);
    return id ? memos[id[1] - 1] : path === '/api/messenger/thread' ? { name: '', messages: [], more: false } : {};
});
Object.defineProperty(doc.body.constructor.prototype, 'clientWidth', { value: 300, configurable: true });
const m = await import('../web/js/views/messenger.js');
const wait = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()); };
const btn = () => doc.body.querySelectorAll('button').find(b => b.textContent === '⋯' && b.closest?.('.md-actions'));
const items = () => doc.body.querySelectorAll('.ctx-item').filter(x => x.textContent.startsWith('✉ 새 쪽지'));
const chips = () => doc.body.querySelectorAll('.mc').at(-1)?.querySelectorAll('.mc-chip').map(x => x.textContent.replace(/×$/, '')) || [];

test('쪽지에 부서가 적혀 있으면 그 부서 분께, 모르면 고르게 한다', async () => {
    await m.showMemo(memos[0]);
    await wait(btn);
    btn().click();
    await wait(() => items().length === 1);
    items()[0].click();
    await wait(() => chips().length === 1);
    assert.deepEqual(chips(), ['박노을행정실']);
    await m.showMemo(memos[1]);
    await wait(btn);
    btn().click();
    await wait(() => items().length === 2);
    assert.deepEqual(items().map(x => x.textContent), ['✉ 새 쪽지 — 박노을 · 과학과', '✉ 새 쪽지 — 박노을 · 행정실']);
});
