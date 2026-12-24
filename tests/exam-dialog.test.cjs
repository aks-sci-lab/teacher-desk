// 채점 앱 앱 팝업(web/exam/js/00-dialog.js): 브라우저 기본 창(alert·confirm·prompt) 대신 — 실제 브라우저 없이 작은 가짜 화면으로
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'web', 'exam', 'js', '00-dialog.js'), 'utf8');

function fakePage() {
    const doc = { activeElement: null, body: null };
    class El {
        constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.parent = null; this.L = {}; this.style = {}; this.attrs = {}; this.open = false; this.value = ''; this.textContent = ''; }
        setAttribute(k, v) { this.attrs[k] = v; }
        append(...c) { for (const x of c) { x.parent = this; this.children.push(x); } }
        prepend(x) { x.parent = this; this.children.unshift(x); }
        remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); this.parent = null; }
        get isConnected() { let p = this; while (p.parent) p = p.parent; return p === doc.body; }
        addEventListener(t, f) { (this.L[t] = this.L[t] || []).push(f); }
        fire(t, o = {}) { const e = { type: t, target: o.target || this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...o };
            for (const f of this.L[t] || []) f(e); return e; }
        focus() { doc.activeElement = this; }
        select() {}
        showModal() { this.open = true; }
        close() { if (!this.open) return; this.open = false; this.fire('close'); }
        all(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
    }
    doc.createElement = t => new El(t);
    doc.body = new El('body');
    const ctx = { document: doc, Promise, String };
    vm.createContext(ctx);
    vm.runInContext(SRC + '\nthis.appAlert=appAlert;this.appConfirm=appConfirm;this.appPrompt=appPrompt;', ctx);
    const dialogs = () => doc.body.all(e => e.tagName === 'DIALOG');
    const btns = d => d.all(e => e.tagName === 'BUTTON');
    const key = (d, k, o = {}) => d.fire('keydown', { key: k, target: doc.activeElement, ...o });
    const tick = () => new Promise(r => setImmediate(r));
    return { ctx, doc, dialogs, btns, key, tick, El };
}

test('confirm: Enter = 확인(true), Esc = 취소(false), 초점은 전에 있던 자리로', async () => {
    const P = fakePage();
    const before = P.doc.createElement('button'); P.doc.body.append(before); before.focus();
    let r = P.ctx.appConfirm('이 학급을 지울까요?');
    await P.tick();
    let [d] = P.dialogs();
    assert.ok(d.open);
    assert.equal(d.attrs.role, 'alertdialog');
    const [cancel, ok] = P.btns(d);
    assert.equal(P.doc.activeElement, cancel);              // 위험한 물음은 [취소]에 초점 → 무심코 친 Enter 로 안 지워짐
    assert.match(ok.className, /\bred\b/);                  // 지우기를 묻는 글이면 빨간 단추
    assert.equal(cancel.textContent, '취소');
    ok.focus();
    const ev = P.key(d, 'Enter');
    assert.ok(ev.defaultPrevented && ev.stopped);           // 뒤 화면 단축키로 번지지 않음
    assert.equal(await r, true);
    assert.equal(P.dialogs().length, 0);                    // 창은 치움
    assert.equal(P.doc.activeElement, before);

    r = P.ctx.appConfirm('계속할까요?');
    await P.tick();
    [d] = P.dialogs();
    assert.doesNotMatch(P.btns(d)[1].className, /\bred\b/);
    assert.ok(d.fire('cancel').defaultPrevented);          // Esc
    assert.equal(await r, false);
});

test('Tab 은 창 안에서만 돌고, 취소 단추에서 Enter 는 취소', async () => {
    const P = fakePage();
    const r = P.ctx.appConfirm('계속할까요?');
    await P.tick();
    const [d] = P.dialogs(), [cancel, ok] = P.btns(d);
    assert.ok(P.key(d, 'Tab').defaultPrevented);           // 마지막(확인) → 처음(취소)
    assert.equal(P.doc.activeElement, cancel);
    assert.ok(P.key(d, 'Tab', { shiftKey: true }).defaultPrevented);   // 처음 → 마지막
    assert.equal(P.doc.activeElement, ok);
    cancel.focus();
    P.key(d, 'Enter');
    assert.equal(await r, false);
});

test('prompt: 처음 값, 적은 글을 돌려주고 취소하면 null, 암호 칸', async () => {
    const P = fakePage();
    let r = P.ctx.appPrompt('학급 이름', '1반');
    await P.tick();
    let [d] = P.dialogs();
    let [input] = d.all(e => e.tagName === 'INPUT');
    assert.equal(input.value, '1반');
    assert.equal(P.doc.activeElement, input);
    input.value = '2반';
    P.key(d, 'Enter', { isComposing: true });              // 한글 조합 중 Enter 는 넘김
    assert.ok(d.open);
    P.key(d, 'Enter');
    assert.equal(await r, '2반');

    r = P.ctx.appPrompt('이름');
    await P.tick();
    [d] = P.dialogs();
    P.btns(d)[0].fire('click', { detail: 1 });             // [취소] 마우스로
    assert.equal(await r, null);

    r = P.ctx.appPrompt('암호', '', { type: 'password' });
    await P.tick();
    [d] = P.dialogs();
    [input] = d.all(e => e.tagName === 'INPUT');
    assert.equal(input.type, 'password');
    d.close();                                             // 다른 길로 닫혀도 취소로
    assert.equal(await r, null);
});

test('기본 창처럼 하나씩 차례로 뜨고, 연 직후 남은 키보드 누름은 무시', async () => {
    const P = fakePage();
    const seen = [];
    const a = P.ctx.appAlert('첫째').then(v => seen.push(['첫째', v]));
    const b = P.ctx.appAlert('둘째').then(() => seen.push(['둘째']));
    await P.tick();
    assert.equal(P.dialogs().length, 1);
    let [d] = P.dialogs();
    assert.equal(d.children[0].textContent, '첫째');
    assert.equal(P.btns(d).length, 1);                      // 알림은 [확인] 하나
    P.btns(d)[0].fire('click', { detail: 0 });             // 창을 연 Enter 가 남아 눌린 것(창 안에서 키를 누르기 전) → 무시
    assert.ok(d.open);
    P.btns(d)[0].fire('click', { detail: 1 });
    await a;
    await P.tick();
    [d] = P.dialogs();
    assert.equal(d.children[0].textContent, '둘째');
    P.key(d, 'Escape'); d.fire('cancel');
    await b;
    assert.deepEqual(seen, [['첫째', undefined], ['둘째']]);
});

test('위험한 물음에서 바로 친 Enter 는 취소, 보통 물음은 확인', async () => {
    const P = fakePage();
    for (const [q, want] of [['"1반" 평가를 지울까요?', false], ['옮기면 전사·점수도 지워집니다. 옮길까요?', false],
        ['저장하지 않은 변경이 있습니다. 저장하지 않고 닫을까요?', false], ['다시 채점할까요?', true]]) {
        const r = P.ctx.appConfirm(q);
        await P.tick();
        P.key(P.dialogs()[0], 'Enter');
        assert.equal(await r, want, q);
    }
});
