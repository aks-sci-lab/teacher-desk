// AI 채팅 기록 지우기·기억 알림 (12-24 기능 검증): 하나는 바로 지우고 [되돌리기], 모두 지우기는 먼저 물음
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];
let convs = [];
const dom = installDom((method, pathname, body, search) => {
    const path = pathname + search;
    calls.push([method, path, body]);
    if (method === 'DELETE') return { ok: true, undo: path.includes('conv=') ? 'tok1' : null };
    if (path.startsWith('/api/ai/chat/log')) return { convs: [...convs], turns: [], save: true };
    if (path === '/api/ai/memory') return { items: [], auto: true };
    return { ok: true };
});
const { createDocScope } = await import('../web/js/aidock-docs.js');
const { createMemory } = await import('../web/js/aidock-memo.js');
const wait = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()); };
const buttons = (root, re) => root.querySelectorAll('button').filter(b => re.test(b.textContent));
const page = () => dom.doc.body, toasts = () => dom.byId('toasts');
const deletes = () => calls.filter(c => c[0] === 'DELETE').map(c => c[1]);
const cleared = [];

async function opened() {
    convs = [{ conv: 'c1', title: '편제표 질문', at: '2026-12-24 10:00:00', n: 2, menu: '' }];
    calls.length = cleared.length = 0;
    const scope = createDocScope({ onCleared: (...a) => cleared.push(a), onStatus: () => {} });
    scope.toggleHistory();
    await wait(() => buttons(scope.historyBox, /^🗑$/).length);
    return scope;
}

test('대화 하나의 휴지통은 바로 지우고, [되돌리기] 를 누르면 그 표로 되살린다', async () => {
    const scope = await opened();
    buttons(scope.historyBox, /^🗑$/)[0].click();
    await wait(() => buttons(toasts(), /^되돌리기$/).length);
    assert.deepEqual(deletes(), ['/api/ai/chat/log?conv=c1']);
    assert.deepEqual(cleared, [['c1']]);
    buttons(toasts(), /^되돌리기$/).at(-1).click();
    await wait(() => calls.some(c => c[1] === '/api/undo'));
    assert.deepEqual(calls.find(c => c[1] === '/api/undo')[2], { undo: 'tok1' });
    await wait(() => buttons(scope.historyBox, /^🗑$/).length === 1);
});

test('모두 지우기는 먼저 묻고, 취소하면 아무것도 지우지 않는다', async () => {
    const scope = await opened();
    buttons(scope.historyBox, /대화 지우기$/)[0].click();
    await wait(() => buttons(page(), /^취소$/).length);
    assert.deepEqual(deletes(), []);
    buttons(page(), /^취소$/).at(-1).click();
    await new Promise(r => setTimeout(r, 30));
    assert.deepEqual(deletes(), []);
    buttons(scope.historyBox, /대화 지우기$/)[0].click();
    await wait(() => buttons(page(), /^모두 지우기$/).length);
    buttons(page(), /^모두 지우기$/).at(-1).click();
    await wait(() => deletes().length);
    assert.deepEqual(deletes(), ['/api/ai/chat/log?menu=general']);
    assert.deepEqual(cleared, [[null, true]]);
});

test('이미 있던 기억을 또 말하면 [되돌리기] 를 달지 않는다 (전부터 있던 것이 지워지지 않게)', () => {
    const memory = createMemory({ menuOf: () => '' });
    const said = merged => ({ action: 'remember', merged, item: { id: 1, text: '종례는 4시 20분' } });
    assert.match(memory.saidText(said(true)), /이미 기억하고 있어요/);
    assert.equal(buttons(memory.saidNote(said(true)), /^되돌리기$/).length, 0);
    assert.equal(buttons(memory.saidNote(said(false)), /^되돌리기$/).length, 1);
});
