// 학생 수행평가 쪽(pass/eval) 시험: 블록 JSON 읽기·진행률·임시 저장·사진 줄이기·그리기 계산·블록 그리기(가짜 화면).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSheet, progress, cleanAnswers, blankAnswer, statusOf, countChars, allItems, safeImage, cleanTrace, blankTrace, BIG_INPUT } from '../pass/eval/js/sheet.js';
import { guardPaste } from '../pass/eval/js/guard.js';
import { createStore, draftKey, normCode, pickDraft } from '../pass/eval/js/store.js';
import { fitSize } from '../pass/eval/js/image.js';
import { addPoint, newStroke, toUnit, UNIT } from '../pass/eval/js/drawing.js';
import { placeCard, tapTarget } from '../pass/eval/js/blocks/sort.js';
import { DEMO_SHEET, DEMO_BLOCKS } from '../pass/eval/js/demo.js';

// ---------------------------------------------------------------- 가짜 화면(최소한)
class FNode {
    constructor(tag) {
        this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = { setProperty(k, v) { this[k] = v; } }; this.listeners = {};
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
        listeners: {}, visibilityState: 'visible',
        addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
        removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
        fire(t) { (this.listeners[t] || []).forEach((f) => f({ type: t })); },
        elementFromPoint: () => null, activeElement: null,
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

test('블록 9종 보기(DEMO_BLOCKS)가 블록 9종을 모두 담는다', () => {
    const kinds = new Set(allItems(normalizeSheet(DEMO_BLOCKS)).map((i) => i.kind));
    for (const k of ['info', 'lines', 'choice', 'table', 'sort', 'photo', 'draw', 'ai', 'submit']) assert.ok(kinds.has(k), k);
});

test('진행률: 문항별 비어 있음·쓰는 중·완료와 빠진 목록', () => {
    const s = normalizeSheet(DEMO_BLOCKS);
    const ans = {};
    for (const it of allItems(s)) { const b = blankAnswer(it); if (b !== null) ans[it.id] = b; }
    let p = progress(s, ans);
    assert.equal(p.done, 0);
    assert.equal(p.total, 8); // AI 대화 과제도 셈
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
    const s = normalizeSheet(DEMO_BLOCKS);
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

test('다시 들어왔을 때 이어 쓸 글: 기기 시계가 틀려도 이 기기에 더 쓴 글을 지우지 않는다', () => {
    const T = 1_800_000_000_000, MIN = 60_000;
    const cloud = (o = {}) => ({ answers: { q: '전달한 글' }, savedAt: T, claim: 7, ...o });
    const local = (o = {}) => ({ answers: { q: '전달한 글 + 더 쓴 글' }, savedAt: T, claim: 7, cloudAt: T, old: false, ...o });
    assert.equal(pickDraft(null, null), '');
    assert.equal(pickDraft(null, { answers: {}, savedAt: 0 }), '');
    assert.equal(pickDraft(null, cloud()), 'cloud');
    assert.equal(pickDraft(local(), { answers: {}, savedAt: 0 }), 'local');
    assert.equal(pickDraft(local({ savedAt: T - 10 * MIN }), cloud()), 'local');          // 10분 느린 태블릿
    assert.equal(pickDraft(local({ cloudAt: T - 5 * MIN }), cloud()), 'local');           // 전달은 됐는데 답장을 못 받고 닫힘·선생님이 제출을 다시 엶
    assert.equal(pickDraft(local({ cloudAt: T - 5 * MIN }), cloud({ claim: 8 })), 'cloud'); // 다른 기기에서 이어 쓰고 돌아옴
    assert.equal(pickDraft(local(), cloud({ claim: 8 })), 'local');                       // 자리만 비웠다가 같은 기기로 다시
    assert.equal(pickDraft(local({ old: true, cloudAt: T - MIN }), cloud()), 'cloud');    // 공간이 차서 임시 저장이 옛 글
    assert.equal(pickDraft(local({ old: true }), cloud()), 'local');
    // 예전 판이 남긴 임시 저장(claim 없음): 시계 차이를 고쳐 견줌
    const v0 = { answers: { q: '더 쓴 글' }, savedAt: T - 9 * MIN, claim: 0, cloudAt: 0, old: false };
    assert.equal(pickDraft(v0, cloud(), 10 * MIN), 'local');
    assert.equal(pickDraft({ ...v0, savedAt: T + 5 * MIN }, cloud(), -10 * MIN), 'cloud'); // 빠른 태블릿의 옛 글
});

test('임시 저장: 예전 모양도 읽고, 저장이 실패하면 남은 글이 옛 글이라고 표시한다', () => {
    const st = fakeStorage(400);
    const s = createStore('e1', 'AAAA', st);
    st.m.set(s.key, JSON.stringify({ v: 1, answers: { q: '옛 판 글' }, savedAt: 5, submittedAt: 0, trace: null }));
    assert.deepEqual(s.load(), { answers: { q: '옛 판 글' }, submittedAt: 0, savedAt: 5, trace: null, claim: 0, cloudAt: 0, old: false });
    s.save({ q: '글' }, { claim: 7, cloudAt: 9 });
    assert.deepEqual([s.load().claim, s.load().cloudAt, s.load().old], [7, 9, false]);
    assert.equal(s.save({ q: 'x'.repeat(500) }).reason, 'full');
    assert.deepEqual([s.load().answers.q, s.load().old], ['글', true]);
    s.save({ q: '줄인 글' });
    assert.equal(s.load().old, false);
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
    // 고른 채 다른 칸에 놓인 카드 위를 눌러도 그 칸에 놓음(점검 17). 같은 칸·카드 모음의 카드는 바꿔 고르기
    assert.equal(tapTarget([-1, 2, 2], 0, 1), 2);
    assert.equal(tapTarget([2, 2, -1], 0, 1), null);
    assert.equal(tapTarget([0, -1, -1], 0, 1), null);
    assert.equal(tapTarget([-1, 2, 2], -1, 1), null);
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
            { t: 'AI', items: [{ id: 'q6', kind: 'ai', limit: 2, minAsk: 2 }] },
        ] }],
    });
    const changes = [];
    const root = new FNode('div');
    body.appendChild(root);
    const view = mountSheet(root, sheet, { onChange: (a) => changes.push(JSON.parse(JSON.stringify(a))), askAI: async (id, q) => `답:${q}` });
    assert.match(root.querySelector('.prog').textContent, /0\/6 문항/);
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

    // AI 대화 과제: 첫 질문 전 안내(고칠 수 없음) → 질문마다 기록 → 한도
    const ta6 = root.querySelector('[data-id="q6"] .ai-ta');
    const type = (q) => { ta6.value = ''; for (const ch of q) { ta6.value += ch; ta6.fire('input', { inputType: 'insertText' }); } };   // 한 글자씩(한꺼번에는 클립보드로 막힘)
    const sendBtn = () => root.querySelector('[data-id="q6"] .ai-act .btn.primary');
    type('첫째 질문');
    ta6.fire('paste');                        // 붙여넣기 시도 1번(막힘)
    sendBtn().fire('click');
    await new Promise((r) => setTimeout(r, 5));
    const modal = body.querySelector('.modal-box');
    assert.ok(modal, '첫 질문 전에 안내 팝업');
    assert.match(modal.textContent, /고칠 수 없어요/);
    modal.querySelector('.btn.primary').fire('click');
    await new Promise((r) => setTimeout(r, 10));
    const ask = async (q) => { type(q); sendBtn().fire('click'); await new Promise((r) => setTimeout(r, 10)); };
    await ask('둘째 질문');                   // 안내는 한 번만
    assert.equal(body.querySelector('.modal-box'), null);
    await ask('셋째 질문');                   // 한도(2번) 넘김 → 보내지지 않음
    const ai = view.getAnswers().q6;
    assert.equal(ai.used, 2);
    assert.equal(ai.ack, true);
    assert.deepEqual(ai.log.map((m) => m.t), ['첫째 질문', '답:첫째 질문', '둘째 질문', '답:둘째 질문']);
    assert.equal(ai.log[0].pa, 1);
    assert.equal(ai.log[2].pa, 0);
    assert.ok(ai.log[0].at > 0);
    assert.match(root.querySelector('.ai-left').textContent, /2\/2번/);
    assert.ok(root.querySelector('.ai-done').hasClass('on'));
    assert.equal(view.getTrace().pa, 1);
    // 화면을 벗어났다 돌아오면 횟수·시간이 쌓인다
    document.visibilityState = 'hidden'; document.fire('visibilitychange');
    await new Promise((r) => setTimeout(r, 8));
    document.visibilityState = 'visible'; document.fire('visibilitychange');
    assert.equal(view.getTrace().away, 1);
    assert.ok(view.getTrace().awayMs >= 5);
    view.destroy();
    assert.equal((document.listeners.visibilitychange || []).length, 0);

    assert.match(root.querySelector('.prog').textContent, /5\/6 문항/); // 표만 덜 함
    assert.ok(changes.length > 8);

    // 넓은 카드 사이 홀수 줄의 마지막 카드는 한 줄로
    const A = [{ items: [{}] }, { items: [{}] }, { items: [{ wide: true }] }, { items: [{}] }];
    assert.deepEqual(A.map((_, i) => wideAct(A, i)), [false, false, true, true]);
    const B = [{ items: [{}] }, { items: [{}] }, { items: [{}] }];
    assert.deepEqual(B.map((_, i) => wideAct(B, i)), [false, false, true]);
});

test('학생 AI 모듈: 질문 횟수는 평가 전체(AI 칸 둘이 나눠 씀), 꺼 둔 칸은 안 나옴, 늦은 답은 [답 다시 확인]', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const { usedTotal, nextNumber, AI_NOTE } = await import('../pass/eval/js/studentai/index.js');
    const sheet = normalizeSheet({
        v: 1, title: 'AI 평가', ai: { n: 3, qMin: 2, qMax: 40, guard: true },
        pages: [{ acts: [
            { t: 'AI 1', items: [{ id: 'a1', kind: 'ai', goal: '목표 하나' }] },
            { t: 'AI 2', items: [{ id: 'a2', kind: 'ai', goal: '목표 둘' }] },
            { t: '꺼 둠', items: [{ id: 'a3', kind: 'ai', off: true }] },
        ] }],
    });
    assert.deepEqual(allItems(sheet).filter((i) => i.kind === 'ai').map((i) => [i.id, i.limit, i.qMax, i.noCopy]), [['a1', 3, 40, true], ['a2', 3, 40, true]]);
    const sent = [];
    let late = true;
    const root = new FNode('div');
    body.appendChild(root);
    const view = mountSheet(root, sheet, {
        askAI: async (id, q, rec) => {
            sent.push([id, rec.n]);
            if (late && rec.n === 2) throw Object.assign(new Error('아직 답 없음'), { kind: 'noanswer', kept: true });
            return `답${rec.n}`;
        },
        checkAI: async (n) => (late ? null : { a: `늦은 답${n}` }),
    });
    assert.equal(root.querySelector('[data-id="a3"]'), null);
    assert.ok(root.textContent.includes(AI_NOTE));
    const ask = async (id, q) => {
        const ta = root.querySelector(`[data-id="${id}"] .ai-ta`);
        ta.value = ''; for (const ch of q) { ta.value += ch; ta.fire('input', { inputType: 'insertText' }); }   // 한 글자씩
        root.querySelector(`[data-id="${id}"] .ai-act .btn.primary`).fire('click');
        await new Promise((r) => setTimeout(r, 8));
        const m = body.querySelector('.modal-box');
        if (m) { m.querySelector('.btn.primary').fire('click'); await new Promise((r) => setTimeout(r, 8)); }
    };
    await ask('a1', '첫 질문');
    await ask('a2', '둘째 질문');
    await ask('a1', '셋째 질문');
    await ask('a2', '넷째 질문');            // 평가 전체 3번을 다 써서 안 보내짐
    assert.deepEqual(sent, [['a1', 1], ['a2', 2], ['a1', 3]]);
    const ans = view.getAnswers();
    assert.equal(usedTotal(sheet, ans), 3);
    assert.equal(nextNumber(sheet, ans), 4);
    assert.match(root.querySelector('[data-id="a2"] .ai-left').textContent, /3\/3번/); // 다른 칸 숫자도 같이
    assert.deepEqual(ans.a2.log.map((m) => [m.r, m.n, !!m.wait]), [['me', 2, false], ['ai', 2, true]]);
    // [답 다시 확인]: 아직이면 그대로, 오면 답으로 바뀜
    const again = () => root.querySelector('[data-id="a2"] .ai-recheck');
    again().fire('click');
    await new Promise((r) => setTimeout(r, 5));
    assert.ok(view.getAnswers().a2.log[1].wait);
    late = false;
    again().fire('click');
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(view.getAnswers().a2.log[1], { r: 'ai', t: '늦은 답2', n: 2 });
    assert.equal(again(), null);
    view.destroy();
});

test('질문 더 받기(D4): 자리 aiExtra 만큼 한도가 늘고, [🔄 질문 더 받았으면] 을 누르면 모든 AI 칸 한도가 같이 는다', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const raw = { v: 1, title: 'AI 평가', ai: { n: 2 }, pages: [{ acts: [{ items: [{ id: 'a1', kind: 'ai' }, { id: 'a2', kind: 'ai' }] }] }] };
    assert.equal(allItems(normalizeSheet({ ...raw, aiExtra: 3 }))[0].limit, 5);
    assert.equal(allItems(normalizeSheet({ ...raw, aiExtra: 'x' }))[0].limit, 2);
    const sheet = normalizeSheet(normalizeSheet(raw)); // 두 번 정리해도 같음(main.js 가 한 번 더 정리함)
    let limit = { n: 2, extra: 0 };
    const root = new FNode('div');
    body.appendChild(root);
    const view = mountSheet(root, sheet, { askAI: async (id, q, rec) => `답${rec.n}`, checkAI: async () => null, aiLimit: async () => limit });
    const ask = async (id, q) => {
        const ta = root.querySelector(`[data-id="${id}"] .ai-ta`);
        ta.value = ''; for (const ch of q) { ta.value += ch; ta.fire('input', { inputType: 'insertText' }); }   // 한 글자씩
        root.querySelector(`[data-id="${id}"] .ai-act .btn.primary`).fire('click');
        await new Promise((r) => setTimeout(r, 8));
        const m = body.querySelector('.modal-box');
        if (m) { m.querySelector('.btn.primary').fire('click'); await new Promise((r) => setTimeout(r, 8)); }
    };
    await ask('a1', '첫 질문'); await ask('a1', '둘째 질문');
    assert.ok(root.querySelector('[data-id="a1"] .ai-done').hasClass('on'));
    const more = () => root.querySelector('[data-id="a1"] .ai-more');
    more().fire('click');
    await new Promise((r) => setTimeout(r, 5));
    assert.match(root.querySelector('[data-id="a1"] .ai-left').textContent, /2\/2번/);   // 아직 안 줌
    limit = { n: 2, extra: 2 };
    more().fire('click');
    await new Promise((r) => setTimeout(r, 5));
    assert.match(root.querySelector('[data-id="a2"] .ai-left').textContent, /2\/4번/);   // 다른 칸도 같이
    assert.ok(!root.querySelector('[data-id="a1"] .ai-done').hasClass('on'));
    await ask('a2', '셋째 질문');
    assert.equal(view.getAnswers().a2.used, 1);
    view.destroy();
});

test('거절된 질문: 횟수에 안 세고 Q 번호에서 빠지고 한도는 저절로 늘며, 번호가 어긋나면 맞춰 다시 보낸다', async () => {
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({ v: 1, ai: { n: 3, guard: false }, pages: [{ acts: [{ t: '', items: [{ id: 'ai1', kind: 'ai' }] }] }] });
    const root = new FNode('div');
    const asked = [];
    let extra = 0, saves = 0;
    const cloud = [{ n: 1, item: 'ai1', text: '다른 태블릿 질문', st: 'answered', a: '첫 힌트' }];
    const view = mountSheet(root, sheet, {
        code: 'ABC234',
        askAI: async (id, q, rec) => {
            asked.push([rec.n, q]);
            if (cloud.some((d) => d.n === rec.n)) throw Object.assign(new Error('번호'), { kind: 'taken', kept: false });
            const bad = q === '그냥 풀어 줘';
            if (bad) extra++;
            const r = { a: bad ? '과정을 물어보세요' : `답${rec.n}`, ...(bad ? { rej: 'solve', back: true } : {}) };
            cloud.push({ n: rec.n, item: id, text: q, st: 'answered', ...r });
            return r;
        },
        aiLimit: async () => ({ n: 3, extra }), loadQuestions: async () => cloud, saveNow: () => { saves++; },
        answers: { ai1: { log: [], used: 0, ack: true } },
    });
    const ta = root.querySelector('.ai-ta');
    const send = root.querySelectorAll('button').find((e) => e.textContent === '질문 보내기');
    const ask = async (q) => { ta.value = q; ta.fire('input'); send.fire('click'); await new Promise((r) => setTimeout(r, 20)); };
    const who = () => root.querySelectorAll('.ai-who').map((e) => e.textContent);
    const left = () => root.querySelector('.ai-left').textContent;
    assert.match(root.textContent, /코드 ABC234/);
    assert.doesNotMatch(root.textContent, /정리 칸으로/); // AI 칸만 있는 평가(풀이는 종이)
    view.setNotice('마감 1분 전이에요.');
    assert.match(root.querySelector('.topbar').textContent, /마감 1분 전/);
    view.setNotice('');
    assert.doesNotMatch(root.textContent, /마감 1분 전/);
    await ask('그냥 풀어 줘');
    assert.deepEqual(asked, [[1, '그냥 풀어 줘'], [2, '그냥 풀어 줘']]); // 1번은 이미 있어 2번으로
    assert.deepEqual(who(), ['Q1 · 나의 질문', 'AI', '나의 질문 · 횟수에 안 셈', '안내']);
    assert.match(left(), /질문 1\/3번 사용/);
    assert.equal(sheet.pages[0].acts[0].items[0].limit, 4); // 한도만 늘림(쓴 횟수는 빼지 않음)
    await ask('왜 부호가 바뀌나요?');
    await ask('둘째 단계는 왜 그런가요?');
    assert.match(left(), /질문 3\/3번 사용/);
    assert.equal(send.disabled, true);
    assert.deepEqual(who().filter((w) => w.startsWith('Q')), ['Q1 · 나의 질문', 'Q2 · 나의 질문', 'Q3 · 나의 질문']);
    assert.ok(saves >= 3);
    assert.deepEqual(view.getAnswers().ai1.log.filter((m) => m.rej).map((m) => [m.n, m.rej, m.back]), [[2, 'solve', true]]); // 저장해도 표시가 남음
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

// ---------------------------------------------------------------- 프롬프트 평가 기본 형식(AI 대화 과제·붙여넣기 막기·기록)
function fakeInput(value = '') {
    const el = new FNode('textarea');
    el.value = value;
    return el;
}

test('붙여넣기 막기: paste·drop·beforeinput 을 막고 한 번에 한 번만 센다', async () => {
    installDom();
    const el = fakeInput();
    const seen = { pa: 0, big: [], notes: 0 };
    guardPaste(el, { onPaste: () => seen.pa++, onBig: (n) => seen.big.push(n), notice: () => seen.notes++ });
    let blocked = 0;
    const ev = (extra = {}) => ({ preventDefault() { blocked++; }, ...extra });
    el.fire('paste', ev());
    el.fire('beforeinput', ev({ inputType: 'insertFromPaste' })); // 같은 순간 → 한 번으로
    assert.equal(seen.pa, 1);
    assert.equal(blocked, 2);
    await new Promise((r) => setTimeout(r, 5));
    el.fire('drop', ev());
    el.fire('beforeinput', ev({ inputType: 'insertText' }));       // 일반 글자는 안 막음
    assert.equal(seen.pa, 2);
    assert.equal(blocked, 3);
    assert.ok(seen.notes >= 2);
});

test('긴 입력: 한글 조합이 아닌데 한 번에 20자 넘게 들어오면 막고 되돌린다', async () => {
    installDom();
    const el = fakeInput();
    const seen = [];
    guardPaste(el, { onBig: (n) => seen.push(n) });
    el.value = '가'; el.fire('input', { inputType: 'insertCompositionText' });
    el.value = '가나'; el.fire('input', { inputType: 'insertText' });
    assert.deepEqual(seen, []);
    el.value = '가나' + 'ㅁ'.repeat(BIG_INPUT); el.fire('input', { inputType: 'insertText' }); // 정확히 20자 → 아직 아님
    assert.deepEqual(seen, []);
    const keep = el.value;
    el.value += 'x'.repeat(BIG_INPUT + 1); el.fire('input', { inputType: 'insertText' });
    assert.deepEqual(seen, [BIG_INPUT + 1]);
    assert.equal(el.value, keep, '되돌림');
    await new Promise((r) => setTimeout(r, 5));
    el.fire('compositionstart'); el.value += 'y'.repeat(50); el.fire('input', { inputType: 'insertCompositionText' }); // 조합 중 한 단어는 안 막음
    assert.equal(seen.length, 1);
});

test('키보드 클립보드: paste 없이 단어 2개 이상이 한 번에 들어오면 막는다, 자판·한글 조합·자동 완성 한 단어는 그대로', async () => {
    installDom();
    const el = fakeInput('');
    const seen = { pa: 0, notes: 0 };
    guardPaste(el, { onPaste: () => seen.pa++, notice: () => seen.notes++ });
    const typeIn = (v, inputType = 'insertText') => { el.value = v; el.fire('input', { inputType }); };
    typeIn('ㄴ', 'insertCompositionText'); typeIn('나', 'insertCompositionText'); typeIn('나는', 'insertCompositionText');
    typeIn('나는 ');                                   // 띄어쓰기
    typeIn('나는 학교에 ', 'insertReplacementText');    // 자동 완성 한 단어 + 띄어쓰기
    assert.equal(el.value, '나는 학교에 ');
    assert.equal(seen.pa, 0);
    typeIn('나는 학교에 간다 그리고 집에 왔다', 'insertText');   // 클립보드 칩(삼성 키보드·Gboard)
    assert.equal(el.value, '나는 학교에 ', '되돌림');
    assert.equal(seen.pa, 1);
    await new Promise((r) => setTimeout(r, 5));
    typeIn('나는 학교에 간다 그리고', 'insertCompositionText');   // 조합으로 들어와도 두 단어면 막음
    assert.equal(el.value, '나는 학교에 ');
    assert.equal(seen.pa, 2);
    // 글이 함께 오는 beforeinput 은 미리 막음
    await new Promise((r) => setTimeout(r, 5));
    let blocked = 0;
    el.fire('beforeinput', { inputType: 'insertText', data: '두 단어', isComposing: false, preventDefault() { blocked++; } });
    el.fire('beforeinput', { inputType: 'insertText', data: '가', isComposing: false, preventDefault() { blocked++; } });
    assert.equal(blocked, 1);
    assert.equal(seen.pa, 3);
    // 화면이 저장된 답을 채운 뒤(프로그램이 값을 바꿈) 한 글자 치는 것은 막지 않음
    el.value = '저장된 답 여러 단어';
    el.fire('beforeinput', { inputType: 'insertText', data: '!', isComposing: false, preventDefault() { blocked++; } });
    typeIn('저장된 답 여러 단어!');
    assert.equal(el.value, '저장된 답 여러 단어!');
    assert.equal(seen.pa, 3);
    typeIn('저장된 답 여러', 'historyUndo');          // 되돌리기는 그대로
    typeIn('저장된 답 여러 단어!', 'historyRedo');
    assert.equal(el.value, '저장된 답 여러 단어!');
});

test('AI 대화 과제: 기본값·평가 전체 규칙·칸별 덮어쓰기', () => {
    const s = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ items: [
        { id: 'a', kind: 'ai', goal: '목표', role: '역할', limit: 4, minAsk: 9, qMin: 500, qMax: 100 },
        { id: 'l', kind: 'lines' }, { id: 'l2', kind: 'lines', noPaste: false },
    ] }] }] });
    const [a, l, l2] = allItems(s);
    assert.equal(a.qMax, 100);
    assert.equal(a.qMin, 100);            // 최소가 최대를 못 넘음
    assert.equal(a.minAsk, 4);            // 최소 질문 수는 한도를 못 넘음
    assert.equal(a.noPaste && a.noCopy && l.noPaste, true); // 기본 켬
    assert.equal(l2.noPaste, false);
    const off = normalizeSheet({ v: 1, title: 'T', rules: { noPaste: false, noCopy: false }, pages: [{ acts: [{ items: [{ id: 'l', kind: 'lines' }, { id: 'a', kind: 'ai' }] }] }] });
    assert.deepEqual(allItems(off).map((i) => !!(i.noPaste || i.noCopy)), [false, false, false]);
    assert.equal(allItems(normalizeSheet({ v: 1, pages: [{ acts: [{ items: [{ kind: 'ai' }] }] }] }))[0].qMax, 300);
});

test('AI 대화 과제: 진행률에 세고 최소 질문 수를 채워야 완료', () => {
    const s = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ items: [{ id: 'a', kind: 'ai', limit: 5, minAsk: 2 }] }] }] });
    const it = allItems(s)[0];
    const mk = (n) => ({ log: Array.from({ length: n }, () => ({ r: 'me', t: 'q' })), used: n });
    assert.equal(statusOf(it, mk(0)), 'empty');
    assert.equal(statusOf(it, mk(1)), 'partial');
    assert.equal(statusOf(it, mk(2)), 'done');
    assert.equal(progress(s, { a: mk(1) }).missing[0].status, 'partial');
    assert.equal(progress(s, { a: mk(2) }).done, 1);
});

test('질문 기록(시각·걸린 시간·붙여넣기·긴 입력)과 ack 는 정리해도 남고 글자 수 한도는 지킨다', () => {
    const s = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ items: [{ id: 'a', kind: 'ai', qMax: 20 }] }] }] });
    const c = cleanAnswers(s, { a: { ack: true, used: 1, log: [
        { r: 'me', t: 'x'.repeat(50), at: 1700000000000, ms: 4200, pa: 2, big: 1, 숨은칸: 'no' },
        { r: 'ai', t: '힌트', pa: 9 }, { r: 'zz', t: 'bad' },
    ] } });
    assert.deepEqual(c.a.log[0], { r: 'me', t: 'x'.repeat(20), at: 1700000000000, ms: 4200, pa: 2, big: 1 });
    assert.deepEqual(c.a.log[1], { r: 'ai', t: '힌트' });
    assert.equal(c.a.log.length, 2);
    assert.equal(c.a.ack, true);
});

test('쪽 전체 기록: 정리·저장·불러오기', () => {
    assert.deepEqual(cleanTrace({ away: 2.4, awayMs: -5, pa: '7', big: 'x', 더: 1 }), { away: 2, awayMs: 0, pa: 7, big: 0 });
    assert.deepEqual(cleanTrace(null), blankTrace());
    const st = fakeStorage();
    const store = createStore('e1', 'AAAA', st);
    store.save({ q: '글' }, { trace: { away: 3, awayMs: 9000, pa: 2, big: 1 } });
    assert.deepEqual(store.load().trace, { away: 3, awayMs: 9000, pa: 2, big: 1 });
});

test('기본 틀(#demo)은 AI 대화 과제 → 자기 말로 정리 → 돌아보기 순서이고 붙여넣기가 막혀 있다', () => {
    const items = allItems(normalizeSheet(DEMO_SHEET));
    assert.deepEqual(items.map((i) => i.kind), ['ai', 'lines', 'lines', 'submit']);
    assert.ok(items[0].goal && items[0].minAsk >= 1);
    assert.ok(items.slice(0, 3).every((i) => i.noPaste));
    assert.ok(items[0].noCopy);
});

// ---------------------------------------------------------------- 척도 블록(학생 자기 평가서, 0.6.167)
test('척도: 기본 단계 4개·줄마다 하나 고르기·진행률·정리', () => {
    const s = normalizeSheet({ v: 1, title: '자기 평가', pages: [{ acts: [{ items: [{ id: 's1', kind: 'scale', rows: ['목표를 이해했다', '참여했다'] }, { id: 's2', kind: 'scale', rows: [], lv: ['예'] }] }] }] });
    const [a, b] = allItems(s);
    assert.deepEqual(a.lv, ['아주 그렇다', '그렇다', '아니다', '전혀 아니다']);
    assert.equal(b.rows.length, 1);                 // 빈 문장 → 한 줄
    assert.equal(b.lv.length, 4);                   // 단계가 2개보다 적으면 기본값
    assert.deepEqual(blankAnswer(a), [-1, -1]);
    assert.equal(statusOf(a, [-1, -1]), 'empty');
    assert.equal(statusOf(a, [0, -1]), 'partial');
    assert.equal(statusOf(a, [0, 3]), 'done');
    assert.deepEqual(cleanAnswers(s, { s1: [1, 9, 2] }).s1, [1, -1]);   // 모르는 단계·넘친 줄은 버림
    assert.equal(progress(s, { s1: [0, 1] }).done, 1);
});

test('척도 블록: 눌러서 고르고 다시 누르면 풀린다', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ items: [{ id: 's1', kind: 'scale', rows: ['가', '나'] }] }] }] });
    const root = new FNode('div');
    body.appendChild(root);
    const changes = [];
    mountSheet(root, sheet, { answers: { s1: [-1, 2] }, onChange: (x) => changes.push(JSON.parse(JSON.stringify(x))) });
    const opts = root.querySelectorAll('.scale-opt');
    assert.equal(opts.length, 8);
    assert.equal(root.querySelectorAll('.scale-opts')[0].style['--n'], '4');   // 칸 수는 코드로 넣어야 함(보안 설정이 style 글을 막음, 점검 16)
    assert.ok(opts[6].hasClass('on'));              // 저장한 답(둘째 줄 '아니다')
    opts[0].fire('click');
    assert.deepEqual(changes.at(-1).s1, [0, 2]);
    assert.ok(opts[0].hasClass('on'));
    opts[0].fire('click');
    assert.deepEqual(changes.at(-1).s1, [-1, 2]);
});

test('한 화면씩 넘길 때 마지막 화면은 [다음 →] 자리가 [제출하기]가 된다', async () => {
    const body = installDom();
    const { mountSheet } = await import('../pass/eval/js/render.js');
    const sheet = normalizeSheet({ v: 1, title: 'T', pages: [{ acts: [{ t: '가', items: [{ id: 'q1', kind: 'lines' }] }, { t: '나', items: [{ id: 'q2', kind: 'lines' }] }] }] });
    const root = new FNode('div');
    body.appendChild(root);
    const view = mountSheet(root, sheet);
    const next = root.querySelector('.step-next');
    assert.equal(next.textContent, '다음 →');
    assert.ok(!next.hidden);
    let sent = 0;
    view.ctx.doSubmit = () => { sent++; };
    next.fire('click');                               // 1 → 2(마지막)
    assert.equal(root.querySelector('.step-count').textContent, '2 / 2');
    assert.match(next.textContent, /제출하기/);
    assert.ok(!next.hidden && !next.disabled && next.hasClass('is-submit'));
    next.fire('click');                               // 마지막 화면에서 누르면 넘기지 않고 제출
    assert.equal(sent, 1);
    view.setSubmitted(1700000000000);                 // 제출한 뒤엔 글자도 같이 바뀜
    assert.match(next.textContent, /다시 제출/);
    root.querySelector('.step-prev').fire('click');   // 앞 화면으로 가면 다시 [다음 →]
    assert.equal(next.textContent, '다음 →');
    assert.ok(!next.hasClass('is-submit'));
});
