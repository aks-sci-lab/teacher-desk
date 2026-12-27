// 평가 브리핑 결시 확인: 목록에서 이름을 누르면 창이 목록 자리에 뜨고, 처리하면 목록이 다시 열려 이어서 처리 (점검 2026-12-24 의 46)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDom, Node } from './fake_dom.mjs';

const names = ['김가온', '이하늘', '박나래'];
const status = {};
const dom = installDom((method, path, body) => {
    if (path === '/api/evaldash/absence') { status[body.who] = body.status; return {}; }
    if (path === '/api/evaldash') {
        return { year: 2026, term: 2, now: [2026, 2], counts: {}, todo: [], others: [], terms: {}, trash: [], loose: [], cards: [{ kind: 'perf', area_id: 7, ws: 'w', subject_id: 1, subject: '통합과학1', title: '탐구 보고서', head: '',
            rows: [{ cls: '1-1', state: 'done', label: '채점함', lost: [], absent: names.map((name, i) => ({ who: `w${i}`, no: i + 1, name, status: status[`w${i}`] || '', retake: '' })) }] }] };
    }
    return {};
});
globalThis.Option ??= class {};
// 진짜처럼: 화면에서 떨어진 단추는 자리가 0
Object.defineProperty(Node.prototype, 'isConnected', { get() { for (let n = this; n; n = n.parentElement) if (n === dom.doc.body) return true; return false; } });
Node.prototype.getBoundingClientRect = function () { return this.isConnected ? { left: 300, right: 340, top: 200, bottom: 220, width: 40, height: 20 } : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; };
// 진짜처럼: style 에 글을 넣어도 자리 값을 이어 적을 수 있음
const make = dom.doc.createElement;
dom.doc.createElement = tag => { const n = make(tag), s = n.style; Object.defineProperty(n, 'style', { get: () => s, set() {} }); return n; };
const { createDash } = await import('../web/js/views/evaldash.js');
const { closePopover } = await import('../web/js/popover.js');
const settle = () => new Promise(r => setTimeout(r, 20));
const pop = () => dom.doc.body.querySelectorAll('.pop-card')[0];
const press = async (root, sel, text) => {
    const b = root.querySelectorAll(sel).find(x => x.textContent.includes(text));
    assert.ok(b, `'${text}' 단추가 있어야 함`);
    b.dispatchEvent({ type: 'click', currentTarget: b, preventDefault() {}, stopPropagation() {} });
    await settle();
};
// el() 이 style 글을 어떻게 넣든 place() 가 적은 값은 style.top/left 에 있음
const spot = () => [pop().style.left, pop().style.top];

test('위쪽 결시 확인: 창이 구석이 아니라 목록 자리에, 처리마다 목록으로, 끝나면 닫힘', async () => {
    const d = createDash({ openEval() {}, openWs() {}, openPlan() {} });
    dom.doc.body.append(d.node);
    await d.refresh();
    await settle();
    await press(d.node, '.eb-tile', '결시 확인');
    assert.match(pop().textContent, /결시 확인 3명/);
    const at = spot();
    assert.deepEqual(at, ['300px', '226px']);
    await press(pop(), '.ed-abs', '김가온');
    assert.match(pop().textContent, /1번 김가온 결시/);
    assert.deepEqual(spot(), at);
    await press(pop(), 'button', '목록으로');
    assert.match(pop().textContent, /결시 확인 3명/);
    for (const [name, left] of [['김가온', 2], ['이하늘', 1]]) {
        await press(pop(), '.ed-abs', name);
        await press(pop(), 'button', '인정 결시');
        assert.match(pop().textContent, new RegExp(`결시 확인 ${left}명`));
        assert.deepEqual(spot(), at);
    }
    await press(pop(), '.ed-abs', '박나래');
    await press(pop(), 'button', '미인정');
    assert.equal(pop(), undefined);
    assert.deepEqual(status, { w0: '인정', w1: '인정', w2: '미인정' });
});

test("반 칸 '+N' 목록: 처리한 학생도 남아 있고, 다른 화면으로 가면 다시 안 열림", async () => {
    closePopover();
    for (const k of Object.keys(status)) delete status[k];
    const d = createDash({ openEval() {}, openWs() {}, openPlan() {} });
    dom.doc.body.replaceChildren(d.node);
    await d.refresh();
    await settle();
    await press(d.node, '.ed-abs', '+2');
    await press(pop(), '.ed-abs', '이하늘');
    await press(pop(), 'button', '인정 결시');
    assert.match(pop().textContent, /1-1 결시 3명.*이하늘인정/);
    await press(pop(), '.ed-abs', '박나래');
    const b = pop().querySelectorAll('button').find(x => x.textContent === '미인정');
    b.click();
    d.node.remove();
    await settle();
    assert.equal(pop(), undefined);
});

test('반 칸을 누르면 그 반을 함께 넘기고, 평가 제목 쪽을 누르면 반 없이 엶(12-28 점검 48)', async () => {
    const got = [];
    const d = createDash({ openEval() {}, openWs: (...a) => got.push(a), openPlan() {} });
    dom.doc.body.append(d.node);
    await d.refresh();
    await settle();
    const card = d.node.querySelectorAll('.eb-ev')[0], tile = d.node.querySelectorAll('.eb-cls')[0];
    for (const n of [tile, card]) n.dispatchEvent({ type: 'click', currentTarget: n, preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(got.map(a => [a[0], a[1]]), [['w', '1-1'], ['w', undefined]]);
});
