// 열어 둔 쪽지 대화에 그사이 오간 쪽지가 더해지는지 (2026-12-29 "첨부파일 추가해서 답장 보낸게 메신져에 표시 안되")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const msg = (id, mine, when, text, files = []) => ({ id, mine, when, title: '', text, attach_names: files, group: 1 });
const tick = () => new Promise(r => setTimeout(r, 20));

test('보낸 답장이 열린 대화에 더해지고, 지금 쪽지 칸은 그대로', async () => {
    let messages = [msg(1, false, '2026-12-29 10:32:00', '명단 보내 주세요')];
    installDom(async (_, path) => (path.endsWith('/thread') ? { name: '이하늘', messages, more: false } : {}));
    const { memoView, catchUp } = await import('../web/js/views/msgchat.js');
    const { el } = await import('../web/js/ui.js');
    const it = { id: 1, source: 'cool', received_at: '2026-12-29 10:32:00', body: '명단 보내 주세요' };
    const box = el('div', memoView(it, { title: '명단', ai: null, body: it.body, rest: [] }, { onPick() {} }));
    await tick();
    const cur = box.querySelector('.md-body') || box.querySelector('.cur').children[0];
    messages = [...messages, msg(2, true, '2026-12-29 10:51:00', '보냅니다', ['명단.xlsx'])];
    await catchUp(box);
    await catchUp(box);   // 두 번 불러도 한 번만
    const rows = box.querySelectorAll('.md-bub-row');
    assert.equal(rows.length, 2);
    assert.match(rows[1].textContent, /보냅니다.*명단\.xlsx/);
    assert.ok(cur.isConnected && rows[0].contains(cur));   // 단추·첨부가 든 지금 쪽지는 새로 만들지 않음
});
