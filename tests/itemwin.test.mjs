// 공문 창 (web/js/views/itemwin.js·floatstack.js, 12-25): 누른 목록을 안 가리는 자리, 다음 공문은 같은 창에, 쪽지 창과 앞뒤·Esc
import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './fake_dom.mjs';

const { doc } = installDom(async () => ({}));
doc.getElementById = id => doc.body.all().find(n => n.id === id) || null;
const { besideX, openItemWin } = await import('../web/js/views/itemwin.js');
const { joinStack } = await import('../web/js/floatstack.js');

test('처음 자리: 누른 칸의 오른쪽 → 왼쪽 → 반대쪽 끝', () => {
    const area = { left: 80, right: 1880 };
    assert.equal(besideX(area, 700, { rect: { left: 90, right: 700 }, x: 300 }), 710);
    assert.equal(besideX(area, 700, { rect: { left: 1200, right: 1870 }, x: 1500 }), 490);
    assert.equal(besideX({ left: 80, right: 1270 }, 700, { rect: { left: 90, right: 1260 }, x: 300 }), 570);
    assert.equal(besideX({ left: 80, right: 1270 }, 700, { rect: { left: 90, right: 1260 }, x: 1100 }), 80);
    assert.equal(besideX(area, 700, null), 1180);
});

test('다음 공문은 같은 창에서 내용만, 닫힌 공문의 새로 그리기는 아무것도 안 함', async () => {
    const box = doc.getElementById('ipop');
    let drawn = [];
    const open = id => openItemWin({ id: `item-${id}`, itemId: id, render: async pane => { drawn.push(id); pane.append(`글 ${id}`); } });
    const a = open(1);
    const b = open(2);
    assert.equal(box.hidden, false);
    assert.equal(box.dataset.item, '2');   // 채팅의 '이 공문으로 …써 줘' 가 이 번호를 씀 (aidock-screen.js frontItemId)
    assert.ok(!a.pane.parentElement?.closest?.('#ipop') || a.pane.parentElement !== b.pane.parentElement);
    drawn = [];
    await a.rerender();
    a.close();
    assert.deepEqual(drawn, []);
    assert.equal(box.hidden, false);

    // 다른 자료 창이 앞이면 이 창은 뒤로, 그 창을 닫으면 다시 앞
    const memo = doc.createElement('div');
    doc.body.append(memo);
    const s = joinStack(memo, () => { memo.hidden = true; s.closed(); });
    s.front();
    assert.ok(box.classList.contains('under') && !memo.classList.contains('under'));
    memo.hidden = true;
    s.closed();
    assert.ok(!box.classList.contains('under'));
    b.close();
    assert.equal(box.hidden, true);
});
