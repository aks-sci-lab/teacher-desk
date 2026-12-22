// B3 부품 바꿔 끼우기(web/js/ui.js): 짧은 askConfirm(글, 고르기)·날짜 글 한 규칙 whenLabel·출처 칩 한 모양
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const WEB = path.join(__dirname, '..', 'web', 'js');
const uiSource = (fs.readFileSync(path.join(WEB, 'winsize.js'), 'utf8') + fs.readFileSync(path.join(WEB, 'ui.js'), 'utf8'))   // ui.js 가 winsize.js(팝업 크기 바꾸기)를 씀
   .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');

function makeEl(tag) {
    const cls = new Set();
    const el = {
        tagName: tag.toUpperCase(), style: {}, dataset: {}, children: [], hidden: false,
        get className() { return [...cls].join(' '); },
        set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(x => cls.add(x)); },
        get textContent() { return el.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); },
        classList: { add: (...a) => a.forEach(x => cls.add(x)), remove: (...a) => a.forEach(x => cls.delete(x)), contains: x => cls.has(x), toggle() {} },
        addEventListener() {}, removeEventListener() {}, setAttribute(k, v) { el[k] = v; }, focus() {}, remove() {}, closest() { return null; },
        append(...k) { el.children.push(...k.filter(x => x != null && x !== false)); },
        getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; },
    };
    return el;
}

function loadUi(now) {
    const RealDate = Date;
    class FakeDate extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return new RealDate(now).getTime(); } }
    const body = makeEl('body');
    const documentObj = { body, activeElement: null, createElement: makeEl, getElementById: () => makeEl('div'), addEventListener() {}, removeEventListener() {} };
    const windowObj = { innerWidth: 1280, innerHeight: 640, addEventListener() {}, removeEventListener() {}, confirm: () => { throw new Error('브라우저 confirm 을 쓰면 안 됨'); } };
    const ctx = vm.createContext({ window: windowObj, document: documentObj, Node: Object, logUse: () => {}, setTimeout, clearTimeout, Date: FakeDate });
    vm.runInContext(uiSource, ctx);
    return ctx;
}

test('B3 whenLabel: 오늘·어제·내일은 그 말, 올해는 12/4(금) 09:12, 다른 해는 2025. 12. 4.', () => {
    const ctx = loadUi('2026-12-04T10:55:00');
    const w = s => vm.runInContext(`whenLabel(${JSON.stringify(s)})`, ctx);
    assert.equal(w('2026-12-04 09:12:33'), '오늘 09:12');
    assert.equal(w('2026-12-03 15:20'), '어제 15:20');
    assert.equal(w('2026-12-05'), '내일');
    assert.equal(w('2026-12-01T08:41:00+09:00'), '12/1(화) 08:41');
    assert.equal(w('2026-11-20'), '11/20(금)');
    assert.equal(w('2025-12-04 09:12'), '2025. 12. 4.');
    assert.equal(w(''), '');
    assert.equal(w(null), '');
    assert.equal(w('지금'), '지금');
});

test('B3 askConfirm 은 글 하나 + 고르기로도 부름 (예전 confirm 자리)', async () => {
    const ctx = loadUi('2026-12-04T10:55:00');
    vm.runInContext(`globalThis.__p = askConfirm('이 메모를 지울까요?', { title: '메모 지우기', ok: '지우기', danger: true })`, ctx);
    const back = ctx.document.body.children.at(-1);
    const flat = n => (typeof n === 'object' && n ? [n, ...n.children.flatMap(flat)] : []);
    const all = flat(back);
    assert.ok(all.some(n => n.textContent === '메모 지우기'));
    assert.ok(all.some(n => n.tagName === 'P' && n.textContent === '이 메모를 지울까요?'));
    const ok = all.find(n => n.tagName === 'BUTTON' && n.textContent === '지우기');
    assert.ok(ok.classList.contains('danger-fill'));
});

test('B3 출처 칩: 쿨메신저·공문·직접·텔레그램 이름, 한 모양(.src-chip)', () => {
    const ctx = loadUi('2026-12-04T10:55:00');
    const chip = s => vm.runInContext(`srcBadge(${JSON.stringify(s)})`, ctx);
    assert.deepEqual(['cool', 'edufine', 'paste', 'telegram'].map(s => chip(s).textContent), ['쿨메신저', '공문', '직접', '텔레그램']);
    assert.equal(chip('edufine').className, 'src-chip src-edufine');
});

test('B3 화면 파일은 브라우저 확인 상자 대신 앱 확인 창 (평가 작업대 evalwb* 만 남음)', () => {
    const left = [];
    const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) return walk(p);
        if (!p.endsWith('.js') || /evalwb/.test(e.name)) return;
        if (/(?<![\w.])confirm\(|window\.confirm\(/.test(fs.readFileSync(p, 'utf8'))) left.push(path.relative(WEB, p));
    });
    walk(WEB);
    assert.deepEqual(left, []);
});

test('같은 알림은 쌓이지 않고 하나만, 다른 알림·단추 있는 알림은 그대로 (12-22)', () => {
    const ctx = loadUi('2026-12-22T13:00:00');
    const box = makeEl('div');
    box.append = k => { box.children.push(k); k.remove = () => { box.children = box.children.filter(x => x !== k); }; };
    ctx.document.getElementById = () => box;
    ctx.setTimeout = () => 0;
    const n = src => { vm.runInContext(src, ctx); return box.children.length; };
    assert.equal(n("toast('못 읽음', 'error'); toast('못 읽음', 'error'); toast('못 읽음', 'error')"), 1);
    assert.equal(n("toast('다른 알림')"), 2);
    assert.equal(n("toast('지움', 'info', 1, { action: { label: '되돌리기' } }); toast('지움', 'info', 1, { action: { label: '되돌리기' } })"), 4);
});
