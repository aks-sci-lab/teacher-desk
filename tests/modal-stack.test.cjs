// 겹침 층은 두 겹까지 (디자인 개편 P2, 맨 위 DESIGN.md '높낮이'): web/js/ui.js modal() 의 restack.
// 창 위에서 다른 창을 열면 아래 창은 닫지 않고 숨기고, 위 창 머리에 [‹ 아래 창 이름]. 작은 창(확인 창)은 아래 창 위에 그대로 뜸.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const uiSource = (fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'winsize.js'), 'utf8')
    + fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'ui.js'), 'utf8'))
    .replace(/^import .*;\n/gm, '')
    .replace(/^export /gm, '');

function makeEl(tag) {
    const listeners = new Map();
    const cls = new Set();
    const el = {
        tagName: tag.toUpperCase(), nodeType: 1, style: {}, dataset: {}, title: '', hidden: false,
        children: [], parentElement: null, _text: '',
        get textContent() { return this._text + this.children.map(c => c.textContent || '').join(''); },
        set textContent(v) { this._text = String(v); this.children = []; },
        classList: {
            add: (...a) => a.forEach(x => cls.add(x)),
            remove: (...a) => a.forEach(x => cls.delete(x)),
            contains: x => cls.has(x),
            toggle: (x, on) => { const want = on === undefined ? !cls.has(x) : !!on; if (want) cls.add(x); else cls.delete(x); return want; },
        },
        addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
        dispatch(type, ev = {}) { for (const fn of [...(listeners.get(type) || [])]) fn(ev); },
        append(...kids) {
            for (const k of kids) {
                if (k && typeof k === 'object') {
                    if (k.parentElement) k.parentElement.children = k.parentElement.children.filter(c => c !== k);
                    k.parentElement = el; el.children.push(k);
                } else if (k != null && k !== false) el._text += String(k);
            }
        },
        remove() { if (el.parentElement) el.parentElement.children = el.parentElement.children.filter(c => c !== el); el.parentElement = null; },
        focus() { el._focused = true; },
        setAttribute(k, v) { el[k] = v; },
        closest() { return null; },
        getBoundingClientRect() { return { left: 200, top: 100, width: 500, height: 320 }; },
    };
    Object.defineProperty(el, 'isConnected', { get: () => !!el.parentElement });
    return el;
}

function loadUi() {
    const docListeners = new Map();
    const body = makeEl('body');
    const documentObj = {
        body, activeElement: null,
        createElement: tag => makeEl(tag),
        createTextNode: t => String(t),
        addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
        removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
        key(k) { const ev = { key: k, stopPropagation() {} }; for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev); },   // 브라우저처럼 한 사건을 모두에게
    };
    const windowObj = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
    const ctx = vm.createContext({ window: windowObj, document: documentObj, Node: Object, logUse: () => {}, setTimeout, clearTimeout });
    vm.runInContext(uiSource, ctx);
    return { ctx, body, documentObj };
}

const backOf = m => m.box.parentElement;
const upOf = m => m.box.children[0].children[0];
const under = m => backOf(m).classList.contains('under');

test('창 위에 창: 아래 창은 숨기고(닫지 않음) 위 창 머리에 [‹ 아래 창 이름], 닫으면 아래 창이 다시 보임', () => {
    const { ctx, body } = loadUi();
    const tt = vm.runInContext(`modal({ title: '시간표', body: el('p', '표'), size: 'big' })`, ctx);
    assert.equal(under(tt), false);
    assert.equal(upOf(tt).hidden, true);   // 맨 아래 창은 돌아갈 곳이 없음
    const lp = vm.runInContext(`modal({ title: '수업 진도표', body: el('p', '차시') })`, ctx);
    assert.equal(under(tt), true, '아래 창(시간표)은 숨김');
    assert.equal(tt.box.parentElement.parentElement, body, '숨겨도 닫지 않음(쓰던 것 그대로)');
    assert.equal(under(lp), false);
    assert.equal(upOf(lp).hidden, false);
    assert.equal(upOf(lp).textContent, '‹ 시간표');
    assert.equal(vm.runInContext('modalCount()', ctx), 2);
    upOf(lp).dispatch('click');   // [‹ 시간표] = 이 창 닫기
    assert.equal(vm.runInContext('modalCount()', ctx), 1);
    assert.equal(under(tt), false, '돌아오면 시간표가 다시 보임');
    tt.close();
});

test('작은 창(확인 창)은 아래 창을 숨기지 않고 위에 뜸 — 보이는 것은 창 하나 + 작은 창', () => {
    const { ctx } = loadUi();
    const a = vm.runInContext(`modal({ title: '달력', body: el('p', '달'), size: 'big' })`, ctx);
    const b = vm.runInContext(`modal({ title: '일정 고치기', body: el('p', '양식') })`, ctx);
    const c = vm.runInContext(`modal({ title: '지울까요?', body: el('p', '확인'), size: 'small' })`, ctx);
    assert.deepEqual([under(a), under(b), under(c)], [true, false, false]);
    assert.equal(upOf(c).hidden, true, '작은 창에는 돌아가기 단추 없음');
    assert.equal(upOf(b).textContent, '‹ 달력');
    c.close();
    assert.deepEqual([under(a), under(b)], [true, false]);
    b.close();
    assert.equal(under(a), false);
    a.close();
});

test('Esc 는 맨 위 창만 닫고 아래 창을 다시 보이게, 이미 열린 창을 다시 부르면(front) 맨 위로', () => {
    const { ctx, documentObj } = loadUi();
    const a = vm.runInContext(`modal({ title: '시간표', body: el('p', '표'), size: 'big' })`, ctx);
    const b = vm.runInContext(`modal({ title: '수업 진도표', body: el('p', '차시') })`, ctx);
    a.front();
    assert.deepEqual([under(a), under(b)], [false, true], '다시 부른 시간표가 위, 진도표는 숨김');
    assert.equal(upOf(a).textContent, '‹ 수업 진도표');
    documentObj.key('Escape');
    assert.equal(vm.runInContext('modalCount()', ctx), 1);
    assert.equal(under(b), false);
    assert.equal(upOf(b).hidden, true);
    b.close();
    assert.equal(vm.runInContext('modalCount()', ctx), 0);
});
