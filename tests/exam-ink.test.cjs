// 종이 스캔 채점: 답 칸에서 글씨 찾기·빈칸 판단, 이름 가림 자리 짐작, 보내기 전 확인, 가림을 고친 뒤 다시 자르기 (2026-12-24)
// 큰 칸에 짧게 쓴 답이 빈칸(0점)이 되고, 긴 한 줄의 끝이 잘려 AI 로 가고, 이름 대신 1번 표가 가려지던 고장을 막는다.
// 화면 없이 web/exam/js 의 진짜 코드 조각을 돌린다. 그림은 막대로 그린 가짜 글씨.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS = path.join(__dirname, '..', 'web', 'exam', 'js');
const PAGES = fs.readFileSync(path.join(JS, '03-pages.js'), 'utf8');
const PERF = fs.readFileSync(path.join(JS, '08-perf.js'), 'utf8');
const cut = (t, a, b) => { const i = t.indexOf(a), j = t.indexOf(b, i); assert.ok(i >= 0 && j > i, `'${a}' ~ '${b}'`); return t.slice(i, j); };

const ink = vm.createContext({});
vm.runInContext(cut(PAGES, 'function inkFind(', 'async function prep(') + '\nthis.find=inkFind;this.level=inkLevel;', ink);

/* 종이 한 장: box(x,y,w,h) 로 검은 막대를 놓음 */
function sheet(W, H, paper = 240) {
    const L = new Float32Array(W * H);
    let seed = 7;
    for (let i = 0; i < L.length; i++) { seed = (seed * 16807) % 2147483647; L[i] = paper + (seed % 9) - 4; }
    const o = { L, W, H,
        box(x, y, w, h, v = 60) { for (let b = y; b < y + h; b++) for (let a = x; a < x + w; a++) if (a >= 0 && b >= 0 && a < W && b < H) L[b * W + a] = v; return o; },
        /* 글자 하나: 받침 있는 글자 비슷하게 ㅣ·ㅡ 막대 셋 */
        ch(x, y, s) { const t = Math.max(2, s / 10 | 0); return o.box(x, y, t, s).box(x, y + s - t, s * .7 | 0, t).box(x + (s * .6 | 0), y + (s * .2 | 0), t, s * .5 | 0); },
        text(x, y, s, n) { for (let k = 0; k < n; k++) o.ch(x + k * s, y, s); return o; },
        look() { ink.level(L, W, H); return ink.find(L, W, H); } };
    return o;
}

test('큰 칸에 짧게 쓴 답은 빈칸이 아니다(답 줄이 있어도)', () => {
    for (const [W, H, s] of [[1400, 600, 40], [2200, 900, 60], [900, 260, 30], [600, 120, 24]]) {
        for (const n of [1, 3]) {
            assert.equal(sheet(W, H).text(s, s, s, n).look().blank, false, `${W}x${H} ${n}글자`);
            assert.equal(sheet(W, H).box(0, s * 2 + 4, W, 2).text(s, s, s, n).look().blank, false, `${W}x${H} 줄 위 ${n}글자`);
            assert.equal(sheet(W, H).text(s, s, s, n).box(0, 0, 0, 0).look().blank, false);
        }
    }
    const F = sheet(1400, 600).text(40, 40, 40, 3).look();
    assert.ok(F.few);                                         // 획이 아주 적음 → 선생님이 볼 수 있게 표시
    assert.equal(sheet(500, 40).box(200, 4, 4, 30).look().blank, false);   // 낮은 칸에 크게 쓴 1 을 테두리로 보지 않음
});

test('빈칸: 답 줄·테두리·먼지·흐린 종이는 글씨로 세지 않는다', () => {
    const W = 1000, H = 400;
    assert.ok(sheet(W, H).look().blank);
    assert.ok(sheet(W, H, 200).look().blank);
    assert.ok(sheet(W, H).box(0, 100, W, 3).box(0, 200, W, 3).box(0, 300, W, 3).look().blank);
    assert.ok(sheet(W, H).box(2, 0, 3, H).box(W - 5, 0, 3, H).box(0, 1, W, 3).look().blank);
    const d = sheet(W, H);
    for (let k = 0; k < 20; k++) d.box(37 * k + 11, (91 * k) % 390, 2, 2);
    assert.ok(d.look().blank);
    const tilt = sheet(W, H);                                 // 조금 기운 답 줄
    for (let x = 0; x < W; x++) tilt.box(x, 200 + (x * .012 | 0), 1, 3);
    assert.ok(tilt.look().blank);
});

test('긴 한두 줄: 맨 끝 글자까지 담는다', () => {
    for (const [W, H, s] of [[1400, 600, 40], [2200, 900, 60], [600, 120, 24]]) {
        const n = (W * .9 / s | 0) - 1;
        for (const rows of [1, 2]) {
            const p = sheet(W, H);
            for (let r = 0; r < rows; r++) p.text(s, s + r * s * 1.5 | 0, s, n);
            const F = p.look();
            assert.ok(F.x2 >= s * n + s * .6 && F.x1 <= s + 2, `${W}x${H} ${rows}줄 끝 ${F.x2}`);
        }
        const one = sheet(W, H).text(s, s, s, 3).ch(W - s * 2, s, s).look();   // 멀리 떨어진 마지막 글자
        assert.ok(one.x2 >= W - s * 2 + s * .5);
    }
});

/* ---- 전사: 짧은 답은 AI 가 읽고, 못 읽으면 0점이 아니라 '빈칸 후보' */
function ocr(prep, answer) {
    const ctx = vm.createContext({ prep: async () => prep, asked: 0, chk: () => true, typeOf: () => 'text', isRub: () => false, img: u => u, XO: { run: async () => {} }, OCRLIT: '', ocrRule: '', ocrMath: '', ocrFig: '' });
    ctx.llm = async () => { ctx.asked++; return { text: answer }; };
    const src = PAGES.slice(PAGES.indexOf('async function doOcr('));
    vm.runInContext('let ocrN=0;' + src.slice(0, src.indexOf('\n', src.indexOf('function ocrEmpty('))) + '\nthis.doOcr=doOcr;', ctx);
    const r = {};
    return ctx.doOcr(r, { id: '1', text: '' }).then(() => ({ r, asked: ctx.asked }));
}
test('짧은 답은 AI 가 읽고, 빈 글이 오면 선생님이 확인할 빈칸 후보', async () => {
    let o = await ocr({ url: 'u', blank: false, few: true, parts: 6 }, '제산제');
    assert.deepEqual([o.asked, o.r.text, o.r.blank, o.r.odd], [1, '제산제', false, undefined]);
    for (const none of ['', '(빈칸)', '[내용 없음]']) {
        o = await ocr({ url: 'u', blank: false, few: true, parts: 2 }, none);
        assert.deepEqual([o.r.text, o.r.blank, o.r.autoBlank, o.r.tok], ['', true, true, false]);
    }
    o = await ocr({ url: 'u', blank: false, few: true, parts: 2 }, '이산화탄소가 생기기 때문입니다');
    assert.equal(o.r.odd, true);                              // 얼룩 둘에서 긴 문장 = 지어낸 것일 수 있음
    o = await ocr({ url: 'u', blank: true, few: false, parts: 0 }, '');
    assert.deepEqual([o.asked, o.r.blank], [0, true]);        // 획이 하나도 없으면 AI 를 부르지 않음
});

/* ---- 이름 가림 자리 */
const pf = vm.createContext({});
vm.runInContext('this.PF={' + cut(PERF, ' nameBand(dk,W,H){', ' /* 스캔에서 짐작한 가림은') + '};', pf);
function form(draw) {
    const W = 600, H = 848, A = new Uint8Array(W * H);
    const h = (y, x1 = 40, x2 = 560) => { for (let x = x1; x < x2; x++) A[y * W + x] = A[(y + 1) * W + x] = 1; };
    const v = (x, y1, y2) => { for (let y = y1; y < y2; y++) A[y * W + x] = A[y * W + x + 1] = 1; };
    const table = (y, rows, hh, cols) => { for (let r = 0; r <= rows; r++) h(y + r * hh); for (let c = 0; c <= cols; c++) v(40 + (518 * c / cols | 0), y, y + rows * hh + 2); };
    draw({ h, v, table });
    const m = pf.PF.nameBand((x, y) => A[y * W + x] === 1, W, H);
    return { top: m.y * H, bottom: (m.y + m.h) * H, up: m.up };
}
test('이름 가림: 칸막이 있는 이름 줄은 그 줄, 없으면 1번 문항 표를 가리지 않는다', () => {
    let m = form(d => { d.table(70, 1, 30, 4); d.table(200, 4, 30, 3); });      // 이름 줄(칸막이) + 표 문항
    assert.ok(m.top <= 70 && m.bottom >= 102 && m.bottom < 200);
    m = form(d => { d.table(70, 2, 28, 4); d.table(220, 5, 30, 3); });          // 이름 칸이 두 줄
    assert.ok(m.top <= 70 && m.bottom >= 128 && m.bottom < 220);
    m = form(d => d.table(150, 4, 30, 3));                                      // 이름은 글자뿐, 1번이 표
    assert.ok(m.top === 0 && m.bottom > 100 && m.bottom < 150, JSON.stringify(m));
    m = form(d => { d.h(90, 300, 540); d.table(180, 5, 30, 4); });              // 이름이 밑줄뿐
    assert.ok(m.bottom >= 92 && m.bottom < 180);
    m = form(d => { d.h(60); d.h(92); d.v(40, 60, 92); d.v(558, 60, 92); d.table(180, 4, 30, 3); });   // 네모 한 칸
    assert.ok(m.top <= 60 && m.bottom >= 92 && m.bottom < 180);
    // 이름은 네모 한 칸, 1번이 두 줄짜리 표(점검 60): 어느 쪽인지 모르니 둘 다 가림
    m = form(d => { d.h(60); d.h(92); d.v(40, 60, 92); d.v(558, 60, 92); d.table(150, 2, 28, 3); });
    assert.ok(m.up.y * 848 <= 60 && (m.up.y + m.up.h) * 848 >= 92 && m.top <= 150 && m.bottom >= 206, JSON.stringify(m));
    m = form(() => {});
    assert.ok(m.top === 0 && m.bottom > 100);
});

/* ---- 보내기 전 확인 */
test('짐작한 가림은 선생님이 확인해야 이어지고, 창을 닫으면 멈춘다', async () => {
    const ctx = vm.createContext({ S: { sheet: { use: [1], masks: [{ pg: 1, x: 0, y: 0, w: 1, h: .1, k: 'name' }] } }, clone: v => JSON.parse(JSON.stringify(v)),
        $: () => ({ close() { ctx.PF.askNo(); } }), appConfirm: async () => false, appAlert: async () => {}, go: () => {} });
    vm.runInContext('this.PF={edOpen(){},edRender(){},' + cut(PERF, ' maskAsk(){', '\n edOpen(').replace(/\/\* 양식 편집 창[^\n]*$/, '') + '};', ctx);
    let p = ctx.PF.maskAsk();
    ctx.PF.askNo();
    assert.equal(await p, false);
    p = ctx.PF.maskAsk();
    ctx.PF.ED.pv = 0;
    await ctx.PF.askOk();                                     // 가린 모습을 보기 전에는 저장되지 않음
    assert.ok(ctx.PF.ED.res && ctx.PF.ED.pv && !ctx.S.sheet.maskOk);
    ctx.PF.ED.masks[0].h = .2;
    ctx.PF.ED.ok = 1;
    await ctx.PF.askOk();
    assert.equal(await p, true);
    assert.deepEqual([ctx.S.sheet.maskOk, ctx.S.sheet.masks[0].h], [1, .2]);
    assert.match(cut(PERF, 'async sheetFromScans(', ' /* v42: 스캔에서 만든 양식'), /if\(!await PF\.maskAsk\(\)\)/);
});

test('다른 작업 중에 가림을 고쳐도 다시 자른다', async () => {
    const pages = [{ res: { 1: { areaChanged: true } } }, { skip: true, res: {} }];
    const ctx = vm.createContext({ S: { pages }, busy: true, cropped: 0, layout: () => 1, setProg() {}, save: async () => {}, msg() {}, jobs: [] });
    ctx.crop = async () => { ctx.cropped++; };
    ctx.go = f => { ctx.jobs.push(f()); };
    vm.runInContext(cut(PAGES, 'let RECROP=false;', '\n/* 채점 */') + '\nthis.run=recropRun;this.all=recropAll;this.wait=()=>RECROP;', ctx);
    assert.equal(await ctx.run(), 1);                         // 저장 단추(도는 작업 안)에서 바로
    assert.equal(ctx.cropped, 1);
    ctx.all();
    assert.deepEqual([ctx.jobs.length, ctx.wait()], [0, true]);   // 작업 중이면 잊지 않고 뒤로 미룸
    ctx.busy = false;
    ctx.all();
    await ctx.jobs[0];
    assert.deepEqual([ctx.cropped, ctx.wait()], [2, false]);
    assert.match(cut(PERF, ' async edSave()', ' /* ===== ③'), /await recropRun\(redo\)/);
});
