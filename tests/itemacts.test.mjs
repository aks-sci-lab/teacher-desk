// 쪽지·공문 창 단추 줄 (web/js/views/itemacts.js, 12-25 선생님 '[할 일로] 단추 하나'): 맨 앞 [할 일로], 두 번 안 들어가게, 되돌리기
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];
installDom(async (method, path, body) => {
    if (path.startsWith('/api/todos')) { calls.push([method, path, body]); return { id: 9, text: body?.text, date: '2027-01-13' }; }
    return {};
});
const { itemActs } = await import('../web/js/views/itemacts.js');
const names = it => itemActs(it, { reload: async () => {} }).filter(Boolean).map(b => b.textContent);
const memo = { id: 7, source: 'cool', status: 'read', title: '협의록 제출', todos: [] };

test('쪽지와 공문의 단추 차례가 같고 [할 일로]가 맨 앞', () => {
    const want = ['할 일로', '📝 문서 만들기', '✓ 끝냄', '⋯'];
    assert.deepEqual(names(memo), want);
    assert.deepEqual(names({ ...memo, source: 'edufine' }), want);
    assert.deepEqual(names({ ...memo, status: 'done' }), ['📝 문서 만들기', '↺ 끝냄 풀기', '⋯']);
});

test('안 끝난 할 일이 있으면 흐리게, 끝난 할 일만 있으면 다시 넣을 수 있음', () => {
    const first = todos => itemActs({ ...memo, todos }, { reload: async () => {} })[0];
    assert.ok(first([{ id: 1, done: 0 }]).disabled);
    assert.equal(first([{ id: 1, done: 0 }]).textContent, '할 일에 있음');
    assert.ok(!first([{ id: 1, done: 1 }]).disabled);
});

test('누르면 그 자료의 할 일로 넣고 창을 다시 그림', async () => {
    let drawn = 0;
    itemActs(memo, { reload: async () => { drawn++; } })[0].click();
    for (let i = 0; i < 50 && !drawn; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(drawn, 1);
    assert.deepEqual(calls, [['POST', '/api/todos', { text: '협의록 제출', item_id: 7, origin: 'item' }]]);
});
