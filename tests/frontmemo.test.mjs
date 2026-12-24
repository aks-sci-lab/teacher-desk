// 12-24 검증 A17: 쪽지 창을 열어 두고 AI 채팅에 물으면 그 쪽지가 '지금 화면'으로 가고, 답장 카드도 그 쪽지를 앎 (web/js/aidock-screen.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const memo = { id: 56, source: 'cool', status: 'read', title: '공기청정기 필터 교체', received_at: '2026-12-10 08:42:00', who: { name: '서마루' }, body: '12월 16일(수)까지 알려 주세요.\n\n(보낸 사람: 서마루(교무부))' };
const { doc } = installDom(async (method, path) => {
    if (path === '/api/messenger/people') return { people: [{ label: '(서마루)1', dept: '교무부', name: '서마루' }], recent: [] };
    if (path === '/api/items/56') return memo;
    if (path.startsWith('/api/items')) return [memo];
    return {};
});
Object.defineProperty(doc.body.constructor.prototype, 'clientWidth', { value: 300, configurable: true });
const { openMemoNote } = await import('../web/js/views/messenger.js');
const { frontMemo } = await import('../web/js/aidock-screen.js');
doc.getElementById = id => doc.body.all().find(n => n.id === id) || null;   // 가짜 화면은 없는 칸도 만들어 줌 → 진짜로 붙은 칸만
const wait = async ok => { for (let i = 0; i < 100 && !ok(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(ok()); };

test('앞에 열린 쪽지의 번호와 글을 알고, 문서 창 뒤로 가거나 닫으면 모른다', async () => {
    assert.equal(frontMemo(), null);
    await openMemoNote(memo);
    await wait(() => frontMemo()?.box.aiText);
    assert.equal(frontMemo().id, 56);
    const text = frontMemo().box.aiText();
    for (const word of ['서마루', '공기청정기 필터 교체', '12월 16일(수)까지']) assert.ok(text.includes(word), text);
    const pop = doc.getElementById('mpop');
    pop.classList.add('behind');
    assert.equal(frontMemo(), null);
    pop.classList.remove('behind');
    pop.hidden = true;
    assert.equal(frontMemo(), null);
});
