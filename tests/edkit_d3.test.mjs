// D3(2026-12-15) 두 편집기 공통 틀 시험: 색 판 하나(web/js/edkit/colors.js) · 찾기 창 껍데기(findbar.js). D4: 아래 상태 줄(status.js) 글자 수.
// 가짜 화면(최소한)으로 Node 에서 돌림 — 모양은 회귀 그물(.claude/skills/td-ui-check/editors.cjs)이 사진으로 봄.
import test from 'node:test';
import assert from 'node:assert/strict';

class FNode {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.dataset = {}; this.listeners = {}; this.style = {}; this.parentElement = null;
        const s = this.cls = new Set();
        this.classList = { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, on) => ((on ?? !s.has(c)) ? (s.add(c), true) : (s.delete(c), false)) };
    }
    set textContent(t) { this.children = t === '' ? [] : [String(t)]; }
    get textContent() { return this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    removeEventListener(k, fn) { this.listeners[k] = (this.listeners[k] || []).filter(f => f !== fn); }
    fire(k, ev = {}) { for (const f of this.listeners[k] || []) f({ preventDefault() {}, stopPropagation() {}, currentTarget: this, target: this, ...ev }); }
    append(...ns) { for (const n of ns) { if (n && typeof n === 'object') n.parentElement = this; this.children.push(n); } }
    remove() { this.removed = true; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(c => c !== this); }
    get isConnected() { return !this.removed; }
    focus() { globalThis.document.activeElement = this; }
    select() {}
    click() { this.fire('click'); }
    all(pred, out = []) { for (const c of this.children) if (typeof c === 'object') { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
    querySelectorAll(sel) { const c = sel.replace(/^\./, ''); return sel === 'button' ? this.all(n => n.tagName === 'BUTTON') : this.all(n => n.cls.has(c.split(':')[0])); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}
FNode.prototype.title = '';
FNode.prototype.type = '';
FNode.prototype.value = '';
FNode.prototype.checked = false;
const store = new Map();
const storage = () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) });
globalThis.Node = FNode;
globalThis.Element = FNode;
globalThis.document = { createElement: t => new FNode(t), createElementNS: (_, t) => new FNode(t), createTextNode: t => String(t), querySelector: () => null, addEventListener() {}, removeEventListener() {}, body: new FNode('body'), hidden: false, activeElement: null };
globalThis.location = { search: '', hash: '', href: 'http://127.0.0.1:8770/', origin: 'http://127.0.0.1:8770', protocol: 'http:', host: '127.0.0.1:8770', hostname: '127.0.0.1', port: '8770', pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.window = globalThis;
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();

const realInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;   // ui.js → uselog.js 시계를 불러오는 동안만 막음
const COL = await import('../web/js/edkit/colors.js');
const { findBar } = await import('../web/js/edkit/findbar.js');
const TX = await import('../web/js/hwp/textops.js');
const ST = await import('../web/js/edkit/status.js');   // D4 아래 상태 줄
globalThis.setInterval = realInterval;

test('색 판 하나: 글자 색 5 · 바탕 5(+없음) · 형광펜 5(+지우기), 형광펜은 한글 엔진 쪽 색과 같음', () => {
    assert.equal(COL.TEXT.length, 5);
    assert.equal(COL.FILL.length, 5);
    assert.deepEqual(COL.MARK, TX.MARKS);
    for (const [v] of [...COL.TEXT, ...COL.FILL, ...COL.MARK]) assert.match(v, /^#[0-9a-f]{6}$/);
});

test('같은 색 비교: 대·소문자 무시, 아주 가까운 색(엑셀 옛 연파랑 #DCE6F7)도 같은 색, 색 없음끼리 같음', () => {
    assert.ok(COL.sameColor('#DDEBF7', '#ddebf7'));
    assert.ok(COL.sameColor('#DCE6F7', '#ddebf7'));   // 엑셀 편집기 옛 채우기 색
    assert.ok(COL.sameColor('#F2F2F2', '#ededed'));
    assert.ok(COL.sameColor('#E2F0D9', '#e2efda'));
    assert.ok(!COL.sameColor('#C00000', '#c0392b'));   // 옛 한글 빨강과 새 빨강은 다른 색
    assert.ok(!COL.sameColor('#fff2cc', null));
    assert.ok(COL.sameColor('', null));
});

test('색 줄: 지금 색에 표시, 누르면 그 값 · 없음은 null, 옛 엑셀 색이 든 칸도 켜져 보임', () => {
    const picks = [];
    const row = COL.swatchRow(COL.FILL, { current: '#DCE6F7', none: '색 없음', onPick: v => picks.push(v) });
    const btns = row.querySelectorAll('button');
    assert.equal(btns.length, 6);
    assert.deepEqual(btns.filter(b => b.cls.has('on')).map(b => b.title), ['연파랑']);
    btns[0].click();
    btns[5].click();
    assert.deepEqual(picks, ['#fff2cc', null]);
    assert.deepEqual(btns.filter(b => b.cls.has('on')).map(b => b.title), ['색 없음']);
    const none = COL.swatchRow(COL.MARK, { current: null, none: '형광펜 지우기' });
    assert.ok(none.querySelectorAll('button').at(-1).cls.has('on'));
});

test('찾기 창 껍데기: Enter 다음 · Shift+Enter 앞 · 바꿀 말 칸 Enter 바꾸기 · Esc 닫기, 고르기 칸 값', async () => {
    const host = new FNode('div');
    const log = [];
    const f = findBar(host, { title: '찾기 · 바꾸기', hint: 'Ctrl+F', value: '김가온', opts: [{ key: 'whole', label: '칸 전체가 같을 때만' }],
        next: fw => log.push(fw ? 'next' : 'prev'), one: () => log.push('one'), all: () => log.push('all'), onClose: () => log.push('close') });
    assert.equal(host.children[0], f.box);
    assert.equal(f.q.value, '김가온');
    assert.ok(!f.isRep());
    const key = (target, k, more = {}) => f.box.fire('keydown', { key: k, target, ...more });
    key(f.q, 'Enter');
    key(f.q, 'Enter', { shiftKey: true });
    key(f.r, 'Enter');
    key(f.q, 'Enter', { isComposing: true });   // 한글 조합 중 Enter 는 찾지 않음
    await new Promise(r => setTimeout(r, 0));
    assert.deepEqual(log, ['next', 'prev', 'one']);
    assert.equal(f.on('whole'), false);
    f.box.all(n => n.tagName === 'INPUT' && n.type === 'checkbox')[0].checked = true;
    assert.equal(f.on('whole'), true);
    f.setRep(true);
    assert.ok(f.isRep());
    key(f.q, 'Escape');
    assert.deepEqual(log, ['next', 'prev', 'one', 'close']);
    assert.equal(host.children.length, 0);
});

test('D4 글자 수: 빈칸 포함·빼고(줄 바꿈은 안 셈), 나이스 바이트(한글 3·영문·숫자·빈칸 1·줄 바꿈 2)', () => {
    assert.deepEqual(ST.countText(''), { all: 0, noSpace: 0, bytes: 0 });
    assert.deepEqual(ST.countText('김가온 학생'), { all: 6, noSpace: 5, bytes: 16 });
    assert.deepEqual(ST.countText('A1 가\n나'), { all: 5, noSpace: 4, bytes: 1 + 1 + 1 + 3 + 2 + 3 });
    assert.equal(ST.neisBytes('가\r\n나'), 8, '이미 CR LF 여도 2바이트');
    assert.equal(ST.countLine('고른 글', ST.countText('김가온 학생')), '고른 글 6자 · 빈칸 빼고 5자 · 나이스 16바이트');
    assert.match(ST.countLine('문서', { all: 12345, noSpace: 10000, bytes: 30000 }), /12,345자 .* 10,000자 .* 30,000바이트/);
    const st = ST.statusBar('hwp-status');
    assert.ok(st.bar.classList.contains('ed-status') && st.bar.classList.contains('hwp-status'));
    assert.deepEqual(st.bar.children, [st.where, st.sum, st.tail]);
    let z = 0;
    const box = ST.zoomBox({ fitPage() {}, fitWidth() {}, step: d => { z += d; }, reset() { z = 1; }, value: 1.5 });
    assert.equal(box.querySelector('.pct').textContent, '150%');
    box.querySelectorAll('button').find(b => b.attrs['aria-label'] === '크게').click();
    assert.equal(z, 0.1);
});
