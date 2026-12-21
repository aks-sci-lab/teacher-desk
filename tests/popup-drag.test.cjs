const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const uiSource = (fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'winsize.js'), 'utf8')   // ui.js 가 winsize.js(팝업 크기 바꾸기)를 씀
    + fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'ui.js'), 'utf8'))
    .replace(/^import .*;\n/gm, '')
    .replace(/^export /gm, '');

function makeEl(tag) {
    const listeners = new Map();
    const cls = new Set();
    const el = {
        tagName: tag.toUpperCase(),
        nodeType: 1,
        style: {},
        dataset: {},
        title: '',
        textContent: '',
        children: [],
        parentElement: null,
        classList: {
            add: (...a) => a.forEach(x => cls.add(x)),
            remove: (...a) => a.forEach(x => cls.delete(x)),
            contains: x => cls.has(x),
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
        dispatch(type, ev = {}) {
            for (const fn of [...(listeners.get(type) || [])]) fn(ev);
        },
        append(...kids) {
            for (const k of kids) {
                if (k && typeof k === 'object') { k.parentElement = el; el.children.push(k); }
            }
        },
        remove() { el._removed = true; },
        focus() { el._focused = true; },
        setAttribute(k, v) { el[k] = v; },
        closest(sel) {
            const tags = sel.split(',').map(s => s.trim().toUpperCase());
            return tags.includes(el.tagName) ? el : null;
        },
        getBoundingClientRect() { return el._rect || { left: 200, top: 100, width: 500, height: 320 }; },
    };
    return el;
}

function loadUi() {
    const winListeners = new Map();
    const docListeners = new Map();
    const body = makeEl('body');
    const windowObj = {
        innerWidth: 1280,
        innerHeight: 800,
        confirm: () => true,
        addEventListener(type, fn) {
            if (!winListeners.has(type)) winListeners.set(type, new Set());
            winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
        dispatch(type, ev = {}) {
            for (const fn of [...(winListeners.get(type) || [])]) fn(ev);
        },
    };
    const documentObj = {
        body,
        activeElement: null,
        createElement: tag => makeEl(tag),
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, new Set());
            docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    };
    const ctx = vm.createContext({
        window: windowObj,
        document: documentObj,
        Node: Object,
        logUse: () => {},
        setTimeout,
        clearTimeout,
    });
    vm.runInContext(uiSource, ctx);
    return { ctx, windowObj, documentObj };
}

test('0.6.95 makeDraggable 은 머리줄 끌기로 팝업을 옮기고 화면 경계 제한 · 버튼 클릭 무시 · 더블클릭 제자리 복원', () => {
    const { ctx, windowObj } = loadUi();
    const box = makeEl('div');
    const head = makeEl('header');
    const btn = makeEl('button');
    ctx._box = box;
    ctx._head = head;
    vm.runInContext('globalThis._drag = makeDraggable(_box, _head);', ctx);

    assert.equal(head.classList.contains('drag-handle'), true);

    // 1) 머리줄 안의 버튼 클릭은 드래그 시작 안 함
    head.dispatch('pointerdown', { button: 0, clientX: 250, clientY: 120, target: btn });
    assert.equal(box.classList.contains('dragging'), false);

    // 2) 머리줄 끌어 옮기기
    head.dispatch('pointerdown', { button: 0, clientX: 250, clientY: 120, target: head });
    assert.equal(box.classList.contains('dragging'), true);
    windowObj.dispatch('pointermove', { clientX: 350, clientY: 180 });
    assert.equal(box.style.transform, 'translate3d(100px, 60px, 0)');

    // 3) 화면 위쪽 경계 밖으로 나가지 않게 제한 (top 100 → 최소 dy = -96)
    windowObj.dispatch('pointermove', { clientX: 250, clientY: -500 });
    assert.equal(box.style.transform, 'translate3d(0px, -96px, 0)');
    windowObj.dispatch('pointerup', {});
    assert.equal(box.classList.contains('dragging'), false);

    // 4) 머리줄 두 번 누르면 제자리 복원
    head.dispatch('dblclick', { target: head });
    assert.equal(box.style.transform, '');
});

test('0.6.95 modal() 팝업은 자동으로 머리줄 끌기 이동이 붙고, 위쪽 찾기는 인라인 입력 + 팝업 구조', () => {
    const { ctx } = loadUi();
    const m = vm.runInContext(`modal({ title: '시험 팝업', body: el('p', '내용') })`, ctx);
    const head = m.box.children[0];
    assert.equal(head.classList.contains('modal-head'), true);
    assert.equal(head.classList.contains('drag-handle'), true);
    m.close();

    const html = fs.readFileSync(path.join(__dirname, '..', 'web', 'index.html'), 'utf8');
    assert.match(html, /<label id="find"[^>]*>.*<input id="find-input" type="search"/);
    const mainJs = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'main.js'), 'utf8');
    assert.match(mainJs, /initQuickSearch\(\)/);
    assert.match(mainJs, /focusQuickSearch\(\)/);
});
