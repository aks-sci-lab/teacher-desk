// 12-28 점검: 쓰던 쪽지 저장·되살리기(msgkeep.js M3), 공문 일정 고치는 대로 저장(evcedit.js G15)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const calls = [];
let kept = {}, fail = false;
installDom(async (method, path, body) => {
    calls.push({ method, path, body });
    if (fail) throw new Error('안 됨');
    return path === '/api/messenger/drafts' && method === 'GET' ? { drafts: kept } : { ok: true };
});
const { keepDrafts } = await import('../web/js/views/msgkeep.js');
const { newDraft, waitingOf } = await import('../web/js/views/msgdraft.js');
const { eventEditor, whyNot } = await import('../web/js/views/evcedit.js');
const P = { label: '(김가온)1', dept: '교무부', name: '김가온' };
const make = (writing = false) => {
    const drafts = new Map();
    const draftFor = k => { if (!drafts.has(k)) drafts.set(k, newDraft()); return drafts.get(k); };
    return { drafts, draftFor, keep: keepDrafts({ drafts, draftFor, writing: () => writing, resume() {} }) };
};
const posts = () => calls.filter(c => c.method === 'POST').map(c => c.body);

test('쓰던 쪽지는 바뀔 때만 저장하고, 받는 사람만 고른 것은 저장하지 않고, 보내면 지운다', async () => {
    const { draftFor, keep } = make();
    const d = draftFor('new');
    d.body = '되살리기 전';
    await keep.flush();
    assert.equal(posts().length, 0, '되살리기 전에는 저장해 둔 것을 덮지 않음');
    d.body = '';
    d.to.push(P);
    await keep.restore();
    await keep.flush();
    assert.equal(posts().length, 0);
    d.body = '내일 3시';
    await keep.flush();
    await keep.flush();
    assert.equal(posts().length, 1);
    assert.equal(posts()[0].draft.body, '내일 3시');
    Object.assign(d, newDraft());
    await keep.flush();
    assert.deepEqual(posts()[1], { key: 'new', draft: null, waiting: [] });
});

test('다시 열면 빈 쪽지에는 그대로, 이미 쓰는 중이면 남긴 줄로 되살린다', async () => {
    kept = { new: { draft: { ...newDraft(), to: [P], body: '쓰던 글' }, waiting: [], lost: [] } };
    const a = make();
    await a.keep.restore();
    assert.equal(a.draftFor('new').body, '쓰던 글');
    assert.deepEqual(a.draftFor('new').to, [P]);
    const b = make(true);
    b.draftFor('new').body = '방금 쓴 글';
    await b.keep.restore();
    assert.equal(b.draftFor('new').body, '방금 쓴 글');
    assert.deepEqual(waitingOf(b.draftFor('new')).map(m => [m.body, m.kind]), [['쓰던 글', 'writing']]);
});

test('공문 일정은 고치는 대로 저장하고, 틀린 값은 저장하지 않고, 되돌리기는 처음 값으로', async () => {
    const e = { id: 5, date: '2026-12-30', end_date: null, time: null, kind: 'event', category: '기타', text: '협의회' };
    let ended = 0;
    calls.length = 0;
    const node = eventEditor(e, { onEnd: () => { ended++; } });
    const text = node.querySelectorAll('input').at(-1);
    const patches = () => calls.filter(c => c.method === 'PATCH').map(c => c.body);
    text.value = '교과 협의회';
    text.dispatchEvent({ type: 'input' });
    await new Promise(r => setTimeout(r, 750));   // [완료]를 안 눌러도
    assert.deepEqual(patches(), [{ text: '교과 협의회', from: { date: '2026-12-30', text: '협의회' } }]);
    assert.equal(e.text, '교과 협의회');
    text.value = ' ';
    node.querySelectorAll('button')[0].click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(patches().length, 1);
    assert.equal(ended, 0);
    node.querySelectorAll('button')[1].click();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(patches().at(-1).text, '협의회');
    assert.equal(ended, 1);
    assert.match(whyNot({ date: '2026-12-30', end_date: '2026-12-29', text: 'x' }), /빨라요/);
});
