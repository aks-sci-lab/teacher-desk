// 학생 수행평가 쪽(pass/eval) 시험: 블록 JSON 읽기·진행률·임시 저장·사진 줄이기·그리기 계산·블록 그리기(가짜 화면).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSheet, progress, cleanAnswers, blankAnswer, statusOf, countChars, allItems, safeImage } from '../pass/eval/js/sheet.js';
import { createStore, draftKey, normCode } from '../pass/eval/js/store.js';
import { fitSize } from '../pass/eval/js/image.js';
import { addPoint, newStroke, toUnit, UNIT } from '../pass/eval/js/drawing.js';
import { placeCard } from '../pass/eval/js/blocks/sort.js';
import { DEMO_SHEET } from '../pass/eval/js/demo.js';

// ---------------------------------------------------------------- 가짜 화면(최소한)
class FNode {
    constructor(tag) {
        this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.listeners = {};
        this.parentNode = null; this._text = ''; this.className = ''; this.value = ''; this.disabled = false;
        const self = this;
        this.classList = {
            add: (...c) => { const s = new Set(self.className.split(/\s+/).filter(Boolean)); c.forEach((x) => s.add(x)); self.className = [...s].join(' '); },
            remove: (...c) => { self.className = self.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(' '); },
            toggle: (c, on) => { (on === undefined ? !self.hasClass(c) : on) ? self.classList.add(c) : self.classList.remove(c); },
            contains: (c) => self.hasClass(c),
        };
    }
    hasClass(c) { return this.className.split(/\s+/).includes(c); }
    get firstChild() { return this.children[0] || null; }
    get lastChild() { return this.children[this.children.length - 1] || null; }
    appendChild(n) { if (n.parentNode) n.parentNode.removeChild(n); n.parentNode = this; this.children.push(n); return n; }
    append(...ns) { ns.forEach((n) => this.appendChild(typeof n === 'string' ? Object.assign(new FNode('#text'), { _text: n }) : n)); }
    removeChild(n) { this.children = this.children.filter((c) => c !== n); n.parentNode = null; return n; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
    fire(t, ev = {}) { const e = { target: this, type: t, preventDefault() {}, stopPropagation() {}, ...ev }; for (let n = this; n; n = n.parentNode) { (n.listeners[t] || []).forEach((f) => f(e)); } }
    get textContent() { return this.tagName === '#text' ? this._text : this._text + this.children.map((c) => c.textContent).join(''); }
    set textContent(v) { this.children.forEach((c) => { c.parentNode = null; }); this.children = []; this._text = String(v); }
    match(sel) {
        return sel.split(',').some((s) => {
            s = s.trim();
            let m;
            if ((m = s.match(/^\[([\w-]+)="([^"]*)"\]$/))) return this.attrs[m[1]] === m[2];
            if ((m = s.match(/^\.([\w-]+(\.[\w-]+)*)$/))) return m[1].split('.').every((c) => this.hasClass(c));
            return this.tagName.toLowerCase() === s;
        });
    }
    closest(sel) { for (let n = this; n; n = n.parentNode) if (n.match && n.tagName !== '#text' && n.match(sel)) return n; return null; }
    contains(o) { for (let n = o; n; n = n.parentNode) if (n === this) return true; return false; }
    // 자손 선택자(`A B`)까지만 지원
    matchPath(parts) {
        if (!this.match(parts[parts.length - 1])) return false;
        let i = parts.length - 2;
        for (let n = this.parentNode; n && i >= 0; n = n.parentNode) if (n.tagName !== '#text' && n.match && n.match(parts[i])) i--;
        return i < 0;
    }
    all(sel, out = []) { const parts = sel.trim().split(/\s+/); for (const c of this.children) { if (c.tagName !== '#text' && c.matchPath(parts)) out.push(c); c.all(sel, out); } return out; }
    querySelector(sel) { return this.all(sel)[0] || null; }
    querySelectorAll(sel) { return this.all(sel); }
    setPointerCapture() {} releasePointerCapture() {} focus() {}
    cloneNode() { const n = new FNode(this.tagName); n.className = this.className; return n; }
    scrollIntoView() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 30 }; }
}
function installDom() {
    const body = new FNode('body');
    globalThis.document = {
        body, createElement: (t) => new FNode(t), createTextNode: (s) => Object.assign(new FNode('#text'), { _text: String(s) }),
        addEventListener() {}, removeEventListener() {}, elementFromPoint: () => null, activeElement: null,
    };
    globalThis.requestAnimationFrame = () => 0;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.window = { scrollBy() {}, innerHeight: 1000, devicePixelRatio: 1 };
    return body;
}

// ---------------------------------------------------------------- 쪽 JSON
test('옛 EvalAI 종류(box)는 그리기로, 모르는 종류는 안내로, 제출은 끝에 자동으로 붙는다', () => {
    const s = normalizeSheet({
        v: 1, title: 'T',
        pages: [{ acts: [{ t: 'a', items: [{ kind: 'lines', ask: 'q', el: [1, 2] }, { kind: 'box', ask: 'b' }, { kind: 'wat' }] }] }],
    });
    const items = allItems(s);
    assert.deepEqual(items.map((i) => i.kind), ['lines', 'draw', 'info', 'submit']);
    assert.deepEqual(items[0].el, [1, 2]); // 채점 요소 연결은 그대로
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
    assert.ok(items[2].unknown);
});

test('판이 다르거나 문항이 없으면 알아듣게 거절한다', () => {
    assert.throws(() => normalizeSheet({ v: 2, pages: [] }), /새로고침/);
    assert.throws(() => normalizeSheet({ v: 1, pages: [] }), /문항이 없어요/);
    assert.throws(() => normalizeSheet(null), /읽을 수 없어요/);
});

test('그림 주소는 data:image 만 받는다(외부 주소·스크립트 거절)', () => {
    assert.equal(safeImage('https://x.test/a.png'), '');
    assert.equal(safeImage('javascript:alert(1)'), '');
    assert.equal(safeImage('data:image/svg+xml;base64,AAAA'), '');
    assert.equal(safeImage('data:image/jpeg;base64,/9j/4AAQ'), 'data:image/jpeg;base64,/9j/4AAQ');
});

test('가짜 평가(DEMO)가 블록 9종을 모두 담는다', () => {
    const kinds = new Set(allItems(normalizeSheet(DEMO_SHEET)).map((i) => i.kind));
    for (const k of ['info', 'lines', 'choice', 'table', 'sort', 'photo', 'draw', 'ai', 'submit']) assert.ok(kinds.has(k), k);
});

test('진행률: 문항별 비어 있음·쓰는 중·완료와 빠진 목록', () => {
    const s = normalizeSheet(DEMO_SHEET);
    const ans = {};
    for (const it of allItems(s)) { const b = blankAnswer(it); if (b !== null) ans[it.id] = b; }
    let p = progress(s, ans);
    assert.equal(p.done, 0);
    assert.equal(p.total, 7);
    ans.a2 = '가'.repeat(10);               // 최소 60자 미달 → 쓰는 중
    assert.equal(progress(s, ans).missing.find((m) => m.id === 'a2').status, 'partial');
    ans.a2 = '가'.repeat(60);
    ans.b1 = [0];
    ans.a3 = [0, 1, 2, 0, 1, 2];            // 카드 6장 모두 놓음
    p = progress(s, ans);
    assert.equal(p.done, 3);
    assert.ok(!p.missing.some((m) => ['a2', 'b1', 'a3'].includes(m.id)));
    assert.match(p.missing[0].label, /^\d번/);
});

test('글자 수는 공백을 줄여 세고 한글 한 글자를 한 자로 센다', () => {
    assert.equal(countChars('  가  나\n다 '), 5);
    assert.equal(countChars(''), 0);
});

test('저장·제출용 답 정리: 범위 밖 번호·글자 넘침·가짜 사진 버림', () => {
    const s = normalizeSheet(DEMO_SHEET);
    const c = cleanAnswers(s, {
        a2: 'x'.repeat(5000), b1: [0, 9, 'a'], b2: [2, 2, 0], a3: [0, 5, -1, 1, 1, 0], b5: [{ data: 'http://evil/x.png' }, { w: 1, h: 1, data: 'data:image/jpeg;base64,/9j/AA==' }],
        b4: { strokes: [{ p: [1, 1, 2, 2] }, { p: [] }, null] }, zz: 'nope',
    });
    assert.equal(c.a2.length, 1200);
    assert.deepEqual(c.b1, [0]);
    assert.deepEqual(c.b2, [0, 2]);
    assert.deepEqual(c.a3, [0, -1, -1, 1, 1, 0]);
    assert.equal(c.b5.length, 1);
    assert.equal(c.b4.strokes.length, 1);
    assert.equal('zz' in c, false);
});

// ---------------------------------------------------------------- 임시 저장
function fakeStorage(limit = Infinity) {
    const m = new Map();
    return {
        m,
        getItem: (k) => (m.has(k) ? m.get(k) : null),
        setItem(k, v) { if ([...m.values()].join('').length + v.length > limit) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } m.set(k, v); },
        removeItem: (k) => m.delete(k),
    };
}

test('임시 저장 열쇠는 평가·코드마다 다르고 코드는 대소문자·띄어쓰기를 가리지 않는다', () => {
    assert.equal(normCode(' k3m-2q9 '), 'K3M2Q9');
    assert.notEqual(draftKey('e1', 'AAAA'), draftKey('e2', 'AAAA'));
    assert.notEqual(draftKey('e1', 'AAAA'), draftKey('e1', 'BBBB'));
    assert.equal(draftKey('e1', 'k3m2q9'), draftKey('e1', 'K3M 2Q9'));
});

test('임시 저장: 저장 → 불러오기 → 지우기, 다른 코드와 섞이지 않는다', () => {
    const st = fakeStorage();
    const a = createStore('e1', 'AAAA', st), b = createStore('e1', 'BBBB', st);
    assert.equal(a.load(), null);
    assert.ok(a.save({ q1: '안녕' }, { submittedAt: 123 }).ok);
    assert.deepEqual(a.load().answers, { q1: '안녕' });
    assert.equal(a.load().submittedAt, 123);
    assert.equal(b.load(), null);
    a.clear();
    assert.equal(a.load(), null);
});

test('임시 저장: 깨진 글·다른 판·꽉 찬 저장 공간·저장소 없음을 견딘다', () => {
    const st = fakeStorage(50);
    const s = createStore('e1', 'AAAA', st);
    st.m.set(s.key, '{깨짐');
    assert.equal(s.load(), null);
    st.m.set(s.key, JSON.stringify({ v: 99, answers: {} }));
    assert.equal(s.load(), null);
    assert.deepEqual(s.save({ q: 'x'.repeat(500) }), { ok: false, reason: 'full' });
    assert.deepEqual(createStore('e1', 'AAAA', null).save({}), { ok: false, reason: 'nostorage' });
    assert.equal(createStore('e1', 'AAAA', null).load(), null);
});

// ---------------------------------------------------------------- 사진·그리기·끌어 놓기 계산
test('사진은 긴 변이 1600px 을 넘을 때만 비율을 지켜 줄인다', () => {
    assert.deepEqual(fitSize(4000, 3000), { w: 1600, h: 1200, scaled: true });
    assert.deepEqual(fitSize(3000, 4000), { w: 1200, h: 1600, scaled: true });
    assert.deepEqual(fitSize(1600, 900), { w: 1600, h: 900, scaled: false });
    assert.deepEqual(fitSize(800, 600), { w: 800, h: 600, scaled: false });
    assert.deepEqual(fitSize(16000, 10), { w: 1600, h: 1, scaled: true });
});

test('그리기: 좌표는 너비 1000 기준 정수, 가까운 점은 건너뛴다', () => {
    assert.deepEqual(toUnit(150, 60, { left: 50, top: 10, width: 500, height: 300 }), [200, 100]);
    assert.deepEqual(toUnit(9999, 9999, { left: 0, top: 0, width: 500, height: 250 }), [UNIT, 500]);
    const s = newStroke('pen', '#111827', 3, 10, 10);
    assert.equal(addPoint(s, 10, 11), false);
    assert.equal(addPoint(s, 20, 30), true);
    assert.deepEqual(s.p, [10, 10, 20, 30]);
    assert.equal(newStroke('eraser', '#f00', 3, 0, 0).t, 'e');
});

test('분류 끌어 놓기: 카드 하나만 칸을 옮기고 원래 답은 그대로', () => {
    const a = [-1, -1, 1];
    const b = placeCard(a, 0, 2);
    assert.deepEqual(b, [2, -1, 1]);
    assert.deepEqual(a, [-1, -1, 1]);
    assert.deepEqual(placeCard(b, 0, -1), [-1, -1, 1]);
    assert.deepEqual(placeCard(a, 9, 0), a);
});

// ---------------------------------------------------------------- 블록 그리기(가짜 화면)
test('블록을 그리고 눌러서 답이 쌓이며 진행률·제출 안내가 맞다', async () => {
    const body = installDom();
    const { mountSheet, wideAct } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({
        v: 1, title: '시험 평가', id: 'e1',
        pages: [{ acts: [
            { t: '글', items: [{ id: 'q1', kind: 'lines', ask: '쓰기', min: 5 }] },
            { t: '고르기', items: [{ id: 'q2', kind: 'choice', ask: '하나', opts: ['가', '나'] }, { id: 'q3', kind: 'choice', ask: '여럿', multi: true, opts: ['A', 'B', 'C'] }] },
            { t: '나누기', items: [{ id: 'q4', kind: 'sort', ask: '분류', cards: ['x', 'y'], bins: ['왼', '오'] }] },
            { t: '표', items: [{ id: 'q5', kind: 'table', cols: ['값'], rows: ['r1', 'r2'], given: [['고정']] }] },
            { t: 'AI', items: [{ id: 'q6', kind: 'ai', limit: 2 }] },
        ] }],
    });
    const changes = [];
    const root = new FNode('div');
    body.appendChild(root);
    const view = mountSheet(root, sheet, { onChange: (a) => changes.push(JSON.parse(JSON.stringify(a))), askAI: async (id, q) => `답:${q}` });
    assert.match(root.querySelector('.prog').textContent, /0\/5 문항/);
    assert.equal(root.querySelectorAll('.blk').length, 7); // 문항 6 + 제출
    assert.equal(root.querySelector('.blk-no').textContent, '1');

    // 서술: 글자 수·쓰는 중 → 완료
    const ta = root.querySelector('.lines-ta');
    ta.value = '가나'; ta.fire('input');
    assert.equal(root.querySelector('[data-id="q1"] .blk-state').textContent, '쓰는 중');
    ta.value = '가나다라마'; ta.fire('input');
    assert.equal(root.querySelector('[data-id="q1"] .blk-state').textContent, '✓ 완료');
    assert.match(root.querySelector('.lines-cnt').textContent, /^5자/);

    // 선택형: 하나 고르기는 바꿔 고르고, 여럿은 쌓인다
    const q2 = root.querySelectorAll('[data-id="q2"] .choice-opt');
    q2[0].fire('click'); q2[1].fire('click');
    assert.deepEqual(view.getAnswers().q2, [1]);
    const q3 = root.querySelectorAll('[data-id="q3"] .choice-opt');
    q3[2].fire('click'); q3[0].fire('click');
    assert.deepEqual(view.getAnswers().q3, [0, 2]);
    assert.equal(q3[0].getAttribute('aria-pressed'), 'true');
    q3[0].fire('click');
    assert.deepEqual(view.getAnswers().q3, [2]);

    // 분류: 카드를 눌러 고른 뒤 칸을 누르면 옮겨진다(손가락으로 끌기와 같은 길 = placeCard)
    const card = () => root.querySelectorAll('[data-id="q4"] .sort-card')[0];
    card().fire('pointerdown', { pointerId: 1, clientX: 5, clientY: 5, pointerType: 'touch', button: 0 });
    card().fire('pointerup', { pointerId: 1, clientX: 5, clientY: 5, pointerType: 'touch' });
    assert.ok(card().hasClass('sel'));
    const bin1 = root.querySelectorAll('[data-id="q4"] .sort-bin')[1];
    bin1.fire('click', { target: bin1 });
    assert.deepEqual(view.getAnswers().q4, [1, -1]);
    assert.equal(bin1.querySelectorAll('.sort-card').length, 1);

    // 표: 정해 둔 칸은 입력 칸이 아니다
    const cells = root.querySelectorAll('[data-id="q5"] .cell');
    assert.equal(cells.length, 1);
    cells[0].value = '7'; cells[0].fire('input');
    assert.deepEqual(view.getAnswers().q5, [[''], ['7']]);

    // AI 칸: 질문 횟수 한도
    const ask = async (q) => { root.querySelector('.ai-ta').value = q; root.querySelector('.ai .btn.primary').fire('click'); await new Promise((r) => setTimeout(r, 5)); };
    await ask('첫째'); await ask('둘째'); await ask('셋째');
    const log = view.getAnswers().q6;
    assert.equal(log.used, 2);
    assert.deepEqual(log.log.map((m) => m.t), ['첫째', '답:첫째', '둘째', '답:둘째']);
    assert.match(root.querySelector('.ai-left').textContent, /0번/);

    assert.match(root.querySelector('.prog').textContent, /4\/5 문항/); // 표만 덜 함
    assert.ok(changes.length > 8);

    // 넓은 카드 사이 홀수 줄의 마지막 카드는 한 줄로
    const A = [{ items: [{}] }, { items: [{}] }, { items: [{ wide: true }] }, { items: [{}] }];
    assert.deepEqual(A.map((_, i) => wideAct(A, i)), [false, false, true, true]);
    const B = [{ items: [{}] }, { items: [{}] }, { items: [{}] }];
    assert.deepEqual(B.map((_, i) => wideAct(B, i)), [false, false, true]);
});

test('저장해 둔 답을 불러와 이어 쓴다', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ items: [{ id: 'q1', kind: 'lines' }, { id: 'q2', kind: 'choice', opts: ['a', 'b'] }] }] }] });
    const root = new FNode('div');
    body.appendChild(root);
    mountSheet(root, sheet, { answers: { q1: '저장한 글', q2: [1] }, submittedAt: 1700000000000 });
    assert.equal(root.querySelector('.lines-ta').value, '저장한 글');
    assert.ok(root.querySelectorAll('.choice-opt')[1].hasClass('on'));
    assert.match(root.querySelector('.submit-note').textContent, /제출했어요/);
});

test('학생 글이 코드로 읽히지 않는다(HTML 글자 그대로 보임)', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({ v: 1, title: '<img src=x onerror=alert(1)>', pages: [{ acts: [{ t: '<b>t</b>', items: [{ id: 'q', kind: 'info', text: '<script>1</script>' }] }] }] });
    const root = new FNode('div');
    body.appendChild(root);
    mountSheet(root, sheet);
    assert.ok(root.textContent.includes('<script>1</script>'));
    assert.equal(root.all('script').length, 0);
    assert.equal(root.all('img').length, 0);
});
