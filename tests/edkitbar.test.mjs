// 한글·엑셀 편집기 막대 틀(web/js/edkit/bar.js, D2 2026-12-14) 시험: 작은 단추·묶음 이름·접기 기억·단축키 목록.
// 가짜 화면(최소한)으로 Node 에서 돌림 — 막대 모양은 회귀 그물(.claude/skills/td-ui-check/editors.cjs)이 사진으로 봄.
import test from 'node:test';
import assert from 'node:assert/strict';

class FNode {
    constructor(tag) {
        this.tagName = String(tag).toUpperCase(); this.children = []; this.attrs = {}; this.dataset = {}; this.listeners = {}; this.style = {};
        const s = this.cls = new Set();
        this.classList = { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c), toggle: (c, on) => ((on ?? !s.has(c)) ? (s.add(c), true) : (s.delete(c), false)) };
    }
    set textContent(t) { this.children = t === '' ? [] : [String(t)]; }
    get textContent() { return this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); }
    set innerHTML(t) { this.children = [String(t)]; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    addEventListener(k, fn) { (this.listeners[k] ||= []).push(fn); }
    append(...ns) { this.children.push(...ns); }
    appendChild(n) { this.children.push(n); return n; }
    click() { for (const f of this.listeners.click || []) f({ currentTarget: this }); }
}
FNode.prototype.title = '';
FNode.prototype.type = '';
const store = new Map();
const storage = () => ({ getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) });
globalThis.Node = FNode;
globalThis.document = { createElement: t => new FNode(t), createElementNS: (_, t) => new FNode(t), createTextNode: t => String(t), querySelector: () => null, addEventListener() {}, body: new FNode('body'), hidden: false };
globalThis.location = { search: '', hash: '', href: 'http://127.0.0.1:8770/', origin: 'http://127.0.0.1:8770', protocol: 'http:', host: '127.0.0.1:8770', hostname: '127.0.0.1', port: '8770', pathname: '/' };
globalThis.history = { replaceState() {} };
globalThis.addEventListener = () => {};
globalThis.window = globalThis;
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();

// ui.js → uselog.js 가 15초마다 사용 기록을 보내는 시계를 켬 → 시험이 안 끝나므로 불러오는 동안만 막음
const realInterval = globalThis.setInterval;
globalThis.setInterval = () => 0;
const B = await import('../web/js/edkit/bar.js');
globalThis.setInterval = realInterval;
const kids = n => n.children.filter(c => typeof c !== 'string');
const find = (n, pred) => { if (typeof n === 'string') return null; if (pred(n)) return n; for (const c of n.children) { const f = find(c, pred); if (f) return f; } return null; };

test('작은 단추: 그림만, 이름·단축키는 풍선(title·data-tip), 빠른 줄 단추만 이름 글', () => {
    const sm = B.barBtn('save', '저장', 'Ctrl+S', () => {});
    assert.ok(sm.cls.has('hwp-tool') && sm.cls.has('sm'));
    assert.equal(sm.title, '저장 (Ctrl+S)');
    assert.equal(sm.attrs['aria-label'], '저장');
    assert.equal(find(sm, n => n.tagName === 'SMALL'), null);
    const big = B.barBtn('save', '저장', 'Ctrl+S', () => {}, { kind: 'big', cls: '.main' });
    assert.ok(!big.cls.has('sm') && big.cls.has('main'));
    assert.equal(find(big, n => n.tagName === 'SMALL').textContent, '저장');
    const q = B.barBtn('left', '왼쪽 정렬', '', () => {}, { kind: 'q', tip: '글을 왼쪽에' });
    assert.ok(q.cls.has('hwp-q'));
    assert.equal(q.title, '글을 왼쪽에');
});

test('묶음: 이름 줄(.head)과 단추 줄, 표 칸 안 표시(.ctx)', () => {
    const g = B.group('표', null, B.row(B.barBtn('rowAdd', '줄 추가', '', () => {}), null), null);
    assert.ok(g.cls.has('hwp-grp'));
    assert.equal(g.head.textContent, '표');
    assert.equal(kids(kids(g)[1]).length, 1);   // null 은 빠짐
    g.head.classList.toggle('ctx', true);
    assert.ok(g.head.cls.has('ctx'));
});

test('접기: 두 편집기가 같은 기억, 펴면 풀림', () => {
    store.clear();
    assert.equal(B.barFolded(), false);
    const wrap = new FNode('div');
    const head = B.fileHead(new FNode('span'), ['이름'], () => B.setFold(wrap, true));
    const p = B.panel('', () => B.setFold(wrap, false), head);
    find(head, n => n.cls.has('hwp-fold')).click();
    assert.ok(wrap.cls.has('fold'));
    assert.equal(B.barFolded(), true);
    find(p, n => n.cls.has('hwp-unfold')).click();
    assert.ok(!wrap.cls.has('fold'));
    assert.equal(B.barFolded(), false);
});

test('단축키 목록: 묶음 이름과 글쇠·하는 일', () => {
    const d = B.keysList('⌨ 엑셀 단축키', [['서식', [['Ctrl+1', '셀 서식 창']]]]);
    assert.equal(d.tagName, 'DETAILS');
    assert.ok(d.textContent.includes('Ctrl+1') && d.textContent.includes('셀 서식 창') && d.textContent.includes('서식'));
});

// 12-15 선생님 "파일도 제일 위로 올려줘"·"메뉴 파편화": 두 편집기 모두 파일 묶음이 파일 이름 바로 아래,
// 표 칸 블록 위에 따로 뜨던 작은 막대는 없음(표 일은 왼쪽 [표] 묶음·오른쪽 클릭)
test('파일 묶음은 맨 위, 칸 블록 작은 막대 없음', async () => {
    const fs = await import('node:fs');
    const src = f => fs.readFileSync(new URL(`../web/js/views/${f}`, import.meta.url), 'utf8');
    assert.match(src('hwpbar.js'), /panel\('', [^\n]*ed\.fileHead, fileGrp, quick, tableGrp/);
    assert.match(src('xlsxtools.js'), /panel\('\.xlsx-panel', [^\n]*head, fileGrp, quick, \.\.\.groups/);
    assert.doesNotMatch(src('hwpblock.js'), /hwp-cblock-bar/);
    assert.match(src('hwpbar.js'), /ed\.blockCount = el\('span\.hwp-bcount'\)/);
});
