// 한글 편집기 왼쪽 메뉴 탭(0.6.139) 시험: 탭 하나만 보임, 표 칸에 들어가면 [표] 탭, 나오면 앞 탭, 고른 탭 기억.
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- 가짜 화면(최소한): el() 이 쓰는 것만 ----
class FNode {
    constructor(tag) {
        this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.dataset = {}; this.listeners = {}; this.hidden = false; this.cls = new Set();
        const s = this.cls;
        this.classList = { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, on) => ((on ?? !s.has(c)) ? s.add(c) : s.delete(c)) };
    }
    set textContent(t) { this.children = [String(t)]; }
    get textContent() { return this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    append(...ns) { this.children.push(...ns); }
    appendChild(n) { this.children.push(n); return n; }
    click() { for (const f of this.listeners.click || []) f({}); }
    focus() {}
}
const store = new Map();
globalThis.Node = FNode;
globalThis.document = { createElement: t => new FNode(t), createTextNode: t => String(t), querySelector: () => null, addEventListener() {}, body: new FNode('body') };
globalThis.addEventListener = () => {};
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const { menuTabs } = await import('../web/js/views/hwppanel.js');

const make = () => menuTabs(['file', 'edit', 'format', 'insert', 'table'].map(k => [k, k, document.createElement('div')]));
const btn = (m, k) => m.el.children[0].children.find(b => b.dataset.tab === k);
const shown = m => m.el.children.slice(1).filter(b => !b.hidden).length;

test('처음엔 [서식] 탭 하나만 보임', () => {
    store.clear();
    const m = make();
    assert.equal(m.current, 'format');
    assert.equal(shown(m), 1);
    assert.ok(btn(m, 'format').classList.contains('on'));
});

test('표 칸에 들어가면 [표] 탭, 나오면 앞에 보던 탭으로', () => {
    store.clear();
    const m = make();
    btn(m, 'edit').click();
    m.inTable(true);
    assert.equal(m.current, 'table');
    assert.ok(btn(m, 'table').classList.contains('ctx'));
    m.inTable(true);              // 칸 안에서 움직여도 그대로
    assert.equal(m.current, 'table');
    m.inTable(false);
    assert.equal(m.current, 'edit');
    assert.ok(!btn(m, 'table').classList.contains('ctx'));
});

test('표 안에서 사람이 다른 탭을 누르면 나올 때 그 탭 그대로', () => {
    store.clear();
    const m = make();
    m.inTable(true);
    btn(m, 'insert').click();
    m.inTable(false);
    assert.equal(m.current, 'insert');
});

test('고른 탭을 기억했다가 다음에 엶 (표 탭은 기억해도 처음엔 열지 않음)', () => {
    store.clear();
    btn(make(), 'file').click();
    assert.equal(make().current, 'file');
    btn(make(), 'table').click();
    assert.equal(make().current, 'format');
});
