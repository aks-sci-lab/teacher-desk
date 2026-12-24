// B2 공통 부품(web/js/ui.js): 팝업 아래 단추 줄·앱 확인 창·메뉴 바꿀 때 닫기·맨 위 팝업만 Esc·빈 화면·날짜 이동·되돌리기 알림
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
    let text = '';
    const el = {
        tagName: tag.toUpperCase(), nodeType: 1, style: {}, dataset: {}, title: '', children: [], parentElement: null, hidden: false,
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(x => cls.add(x)); },
        get textContent() { return text + el.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); },
        set textContent(v) { text = String(v); el.children = []; },
        classList: { add: (...a) => a.forEach(x => cls.add(x)), remove: (...a) => a.forEach(x => cls.delete(x)), contains: x => cls.has(x) },
        addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
        removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
        dispatch(type, ev = {}) { for (const fn of [...(listeners.get(type) || [])]) fn(ev); },
        click() { el.dispatch('click', { target: el }); },
        append(...kids) { for (const k of kids) { if (k && typeof k === 'object') k.parentElement = el; el.children.push(k); } },
        remove() { el._removed = true; },
        focus() { el._focused = true; },
        setAttribute(k, v) { el[k] = v; },
        closest() { return null; },
        getBoundingClientRect() { return { left: 200, top: 100, width: 500, height: 320 }; },
        find(pred) {
            for (const c of el.children) {
                if (typeof c !== 'object') continue;
                if (pred(c)) return c;
                const r = c.find(pred);
                if (r) return r;
            }
            return null;
        },
    };
    return el;
}

function loadUi() {
    const docListeners = new Map();
    const body = makeEl('body');
    const toasts = makeEl('div');
    const documentObj = {
        body, activeElement: null,
        createElement: tag => makeEl(tag),
        getElementById: id => (id === 'toasts' ? toasts : null),
        addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
        removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
        key(k) { for (const fn of [...(docListeners.get('keydown') || [])]) fn({ key: k, stopPropagation() {} }); },
    };
    const windowObj = { innerWidth: 1280, innerHeight: 640, addEventListener() {}, removeEventListener() {}, confirm: () => { throw new Error('브라우저 confirm 을 쓰면 안 됨'); } };
    const ctx = vm.createContext({ window: windowObj, document: documentObj, Node: Object, logUse: () => {}, setTimeout, clearTimeout });
    vm.runInContext(uiSource, ctx);
    return { ctx, documentObj, toasts };
}
const byText = (root, t) => root.find(c => c.tagName === 'BUTTON' && c.textContent === t);
const live = (ctx) => vm.runInContext('modalCount()', ctx);

test('B2 modal({ foot }) 은 아래 단추 줄을 몸통 밖에 두고, setFoot 으로 바꾸고 비우면 숨김', () => {
    const { ctx } = loadUi();
    const m = vm.runInContext(`modal({ title: '조퇴증', body: el('p', '내용'), foot: [el('button.btn', '발급만'), el('button.btn.primary', '발급하고 인쇄')] })`, ctx);
    const [head, bodyEl, foot] = m.box.children;
    assert.ok(head.classList.contains('modal-head'));
    assert.ok(bodyEl.classList.contains('modal-body'));
    assert.ok(foot.classList.contains('modal-foot'));
    assert.equal(foot.hidden, false);
    assert.deepEqual(foot.children.map(b => b.textContent), ['발급만', '발급하고 인쇄']);
    m.setFoot();
    assert.equal(foot.hidden, true);
    m.close();
    assert.equal(live(ctx), 0);
});

test('B2 askConfirm: 하는 일 이름 단추를 누르면 true, 취소·Esc 는 false, 위험이면 빨간 단추', async () => {
    const { ctx, documentObj } = loadUi();
    let p = vm.runInContext(`askConfirm({ title: '결석계 지우기', message: '지울까요?\\n되돌릴 수 없어요.', ok: '지우기', danger: true })`, ctx);
    let box = documentObj.body.children.at(-1).children[0];
    assert.ok(box.classList.contains('small'));
    const okBtn = byText(box, '지우기');
    assert.ok(okBtn.classList.contains('danger-fill'));
    assert.ok(!okBtn._focused);                        // 위험한 일은 무심코 친 Enter 로 되지 않게
    assert.equal(byText(box, '취소')._focused, true);
    okBtn.click();
    assert.equal(await p, true);
    assert.equal(live(ctx), 0);

    p = vm.runInContext(`askConfirm({ message: '할까요?' })`, ctx);
    box = documentObj.body.children.at(-1).children[0];
    assert.equal(byText(box, '확인')._focused, true);   // 보통 확인은 Enter = 하는 일
    byText(box, '취소').click();
    assert.equal(await p, false);

    p = vm.runInContext(`askConfirm({ message: '할까요?' })`, ctx);
    documentObj.key('Escape');
    assert.equal(await p, false);
    assert.equal(live(ctx), 0);
});

test('B2 팝업이 겹치면 맨 위 것만 Esc 로 닫힘', () => {
    const { ctx, documentObj } = loadUi();
    vm.runInContext(`globalThis.a = modal({ title: 'A', body: null }); globalThis.b = modal({ title: 'B', body: null });`, ctx);
    assert.equal(live(ctx), 2);
    documentObj.key('Escape');
    assert.equal(live(ctx), 1);
    assert.equal(vm.runInContext('b.box.parentElement._removed', ctx), true);
    assert.notEqual(vm.runInContext('a.box.parentElement._removed', ctx), true);
});

test('B2 closeModals(): 메뉴를 바꾸면 팝업을 닫되 입력 중인 것·keep 은 남김', () => {
    const { ctx } = loadUi();
    vm.runInContext(`
        globalThis.plain = modal({ title: '보기', body: null });
        globalThis.kept = modal({ title: '새로 바뀐 것', body: null, keep: true });
        globalThis.typed = modal({ title: '조퇴증', body: el('input') });
    `, ctx);
    const typed = vm.runInContext('typed', ctx);
    const input = typed.box.children[1].children[0];
    typed.box.dispatch('input', { isTrusted: true, target: input });
    vm.runInContext('closeModals()', ctx);
    assert.equal(live(ctx), 2);
    assert.equal(vm.runInContext('plain.box.parentElement._removed', ctx), true);
});

test('B2 입력한 팝업을 Esc 로 닫으면 앱 확인 창이 묻고, [계속 쓰기]면 그대로', async () => {
    const { ctx, documentObj } = loadUi();
    const m = vm.runInContext(`modal({ title: '결석계', body: el('textarea') })`, ctx);
    m.box.dispatch('input', { isTrusted: true, target: m.box.children[1].children[0] });
    documentObj.key('Escape');
    assert.equal(live(ctx), 2);                        // 확인 창이 위에 뜸
    const ask = documentObj.body.children.at(-1).children[0];
    byText(ask, '계속 쓰기').click();
    await new Promise(r => setImmediate(r));
    assert.equal(live(ctx), 1);                        // 양식은 그대로
    documentObj.key('Escape');
    byText(documentObj.body.children.at(-1).children[0], '저장 안 하고 닫기').click();
    await new Promise(r => setImmediate(r));
    assert.equal(live(ctx), 0);
});

test('B2 빈 화면·오류·날짜 이동·되돌리기 알림', () => {
    const { ctx, toasts } = loadUi();
    let clicked = 0;
    ctx.hit = () => { clicked++; };
    const empty = vm.runInContext(`emptyState('아직 조퇴증이 없어요', { label: '+ 조퇴증', onClick: hit })`, ctx);
    assert.ok(empty.classList.contains('empty-state'));
    byText(empty, '+ 조퇴증').click();
    const err = vm.runInContext(`errorState('한글 엔진을 받지 못했습니다', hit)`, ctx);
    assert.ok(err.classList.contains('err'));
    assert.match(err.textContent, /^! 한글 엔진/);       // 색만으로 알리지 않기
    byText(err, '다시 시도').click();
    assert.equal(clicked, 2);
    assert.equal(vm.runInContext(`errorState('x').children.length`, ctx), 1);   // 할 일 없으면 단추 없음

    ctx.steps = [];
    const nav = vm.runInContext(`stepNav({ label: '2026년 12월', onStep: d => steps.push(d), atToday: false, onToday: () => steps.push(0), todayLabel: '이번 달' })`, ctx);
    nav.children[0].click(); nav.children[2].click(); byText(nav, '이번 달').click();
    assert.deepEqual([...ctx.steps], [-1, 1, 0]);
    assert.equal(nav.children[1].textContent, '2026년 12월');
    assert.equal(vm.runInContext(`stepNav({ label: 'x', onStep() {}, onToday() {} }).children.length`, ctx), 3);   // 이미 오늘이면 [오늘로] 없음

    vm.runInContext(`toast('조퇴증 발급을 취소했어요', 'info', 6000, { action: { label: '되돌리기', onClick: hit } })`, ctx);
    const t = toasts.children.at(-1);
    assert.ok(t.classList.contains('has-action'));
    byText(t, '되돌리기').click();
    assert.equal(clicked, 3);
    assert.equal(t._removed, true);
});

test('oneAtATime: 앞 일이 끝나기 전에 또 누르면 한 번만 하고, 끝난 뒤·실패한 뒤에는 다시 됨 (저장 단추 두 번 = 두 장 막기)', async () => {
    const { ctx } = loadUi();
    ctx.calls = [];
    let release;
    ctx.gate = () => new Promise(resolve => { release = resolve; });
    const save = vm.runInContext(`oneAtATime(async tag => { calls.push(tag); await gate(); if (tag === '실패') throw new Error('저장 실패'); return tag; })`, ctx);

    const first = save('저장');
    const second = save('저장하고 인쇄');          // 첫 저장이 아직 안 끝남 → 아무 일도 하지 않음
    assert.equal(await second, undefined);
    assert.deepEqual([...ctx.calls], ['저장']);
    release();
    assert.equal(await first, '저장');

    const failed = save('실패');                   // 실패해도 잠긴 채로 남지 않음
    release();
    await assert.rejects(failed, /저장 실패/);
    const again = save('다시');
    release();
    assert.equal(await again, '다시');
    assert.deepEqual([...ctx.calls], ['저장', '실패', '다시']);
});

test('D3 modal({ guard: false, focusBack }): 편집기 설정 창은 입력해도 Esc 로 바로 닫히고(한컴처럼), 초점은 문서 입력 칸으로', () => {
    const { ctx, documentObj } = loadUi();
    const ime = makeEl('textarea');
    ime.isConnected = true;
    ctx.ime = ime;
    const m = vm.runInContext(`modal({ title: '글자 모양', body: el('input'), guard: false, focusBack: () => ime })`, ctx);
    m.box.dispatch('input', { isTrusted: true, target: m.box.children[1].children[0] });
    documentObj.key('Escape');
    assert.equal(live(ctx), 0);                        // 확인 창 없이 닫힘
    assert.equal(ime._focused, true);
    // 기본(guard 켬)은 그대로 묻기
    const typed = vm.runInContext(`modal({ title: '결석계', body: el('textarea') })`, ctx);
    typed.box.dispatch('input', { isTrusted: true, target: typed.box.children[1].children[0] });
    documentObj.key('Escape');
    assert.equal(live(ctx), 2);
});
