// 학급 팝업 다시 그리기(web/js/views/classredraw.js): 손이 바쁘면 기다렸다가, 다 그린 뒤 한 번에 바꿈 (12-25 점검 24·28)
import test from 'node:test';
import assert from 'node:assert/strict';

const fakeNode = () => ({
    dataset: {}, childNodes: [], loading: false,
    querySelectorAll: () => [], contains: () => false, closest: () => null,
    querySelector(sel) { return sel === '.cl-loading' && this.loading ? {} : null; },
    replaceChildren(...kids) { this.childNodes = kids; this.swaps = (this.swaps || 0) + 1; },
});
const listeners = {};
globalThis.document = { createElement: fakeNode, addEventListener(name, fn) { listeners[name] = fn; }, activeElement: null };
const { createRedraw, handsFree, inOrder } = await import('../web/js/views/classredraw.js');
const later = ms => new Promise(done => setTimeout(done, ms));

function popup(render) {
    const tab = { pane: fakeNode(), spec: {} };
    tab.pane.childNodes = ['처음'];
    tab.spec.render = render || (async fresh => { fresh.childNodes = ['새로']; });
    return tab;
}

test('저장은 부른 차례대로 끝나고, 하나가 실패해도 다음 것은 이어짐', async () => {
    const seen = [];
    const a = inOrder(async () => { await later(20); seen.push('앞'); });
    const bad = inOrder(async () => { throw new Error('저장 실패'); });
    const b = inOrder(async () => { seen.push('뒤'); return 7; });
    await a;
    await assert.rejects(bad, /저장 실패/);
    assert.equal(await b, 7);
    assert.deepEqual(seen, ['앞', '뒤']);
});

test('글을 쓰거나 단추를 누르는 동안은 화면을 바꾸지 않고, 끝나면 한 번만 바꿈', async () => {
    const tab = popup();
    let hands = true;
    const { redraw } = createRedraw(() => tab, { busy: () => hands });
    redraw(); redraw(); redraw();
    await later(100);
    assert.deepEqual(tab.pane.childNodes, ['처음']);
    hands = false;
    await later(100);
    assert.deepEqual(tab.pane.childNodes, ['새로']);
    assert.equal(tab.pane.swaps, 1);
});

test('자료를 못 불러와 덜 그려진 화면으로는 바꾸지 않음', async () => {
    const tab = popup(async fresh => { fresh.loading = true; fresh.childNodes = ['불러오는 중…']; });
    createRedraw(() => tab, { busy: () => false }).redraw();
    await later(30);
    assert.deepEqual(tab.pane.childNodes, ['처음']);
});

test('기다리는 사이 다른 학생·항목으로 옮겨 가면 옛 다시 그리기는 버림', async () => {
    const tab = popup(async fresh => { await later(30); fresh.childNodes = ['옛 화면']; });
    const { redraw, drawn } = createRedraw(() => tab, { busy: () => false });
    redraw();
    await later(5);
    tab.pane.childNodes = ['옮겨 간 화면'];
    drawn(tab.pane);
    await later(80);
    assert.deepEqual(tab.pane.childNodes, ['옮겨 간 화면']);
});

test('이달 출석부 옆 칸: 메모를 쓰는 동안은 기다리고, 저장하면 바로 이어 감', async () => {
    const memo = { value: '', matches: sel => sel !== ':open' };
    const pane = { contains: n => n === memo };
    document.activeElement = memo;
    listeners.focusin({ target: memo });
    await handsFree(() => pane);              // 칸에 들어오기만 했으면 안 기다림
    memo.value = '보건실';
    let free = false;
    const wait = handsFree(() => pane).then(() => { free = true; });
    await later(100);
    assert.equal(free, false);
    listeners.change({ target: memo });       // 칸을 벗어나 저장됨
    await wait;
    assert.equal(free, true);
    await handsFree(() => null);              // 옆 칸이 없으면 안 기다림
    document.activeElement = null;
});
