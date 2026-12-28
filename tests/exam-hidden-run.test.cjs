/* 채점 앱이 숨어 있는 동안(다른 메뉴에 있을 때): 시작하자마자 데스크에 알리고, 멈춰서 묻는 창을 알리고, 스캔 변환이 멈추지 않음 (2026-12-28) */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = (...f) => fs.readFileSync(path.join(__dirname, '..', 'web', ...f), 'utf8');

function app() {
    const src = read('exam', 'js', '17-desk-open.js'), a = src.indexOf('const deskAsk='), b = src.indexOf('\n\n', a);
    const c = vm.createContext({ sent: [], open: '', ticks: [], setInterval: f => c.ticks.push(f), GA: {}, XA: {}, QC: {}, RUN: { n: 0, begin() { this.n++; return '시작'; } },
        document: { querySelector: s => (c.open && s.includes(c.open) ? {} : null) } });
    c.window = { parent: { postMessage: m => c.sent.push(m) } };
    vm.runInContext('var busy=false;' + src.slice(a, b), c);
    c.tick = () => c.ticks.forEach(f => f());
    c.run = v => vm.runInContext('busy=' + v, c);
    c.last = () => JSON.parse(JSON.stringify(c.sent.at(-1)));
    return c;
}

test('채점을 누른 그 자리에서 알리고(시계를 안 기다림), 끝은 두 번 보고 알린다', () => {
    const c = app();
    c.run(true);
    assert.equal(c.RUN.begin(), '시작');
    assert.equal(c.RUN.n, 1);
    assert.deepEqual(c.last(), { type: 'td-exam-busy', busy: true, ask: false });
    c.tick(); c.tick();
    assert.equal(c.sent.length, 1, '바뀐 것이 없으면 다시 안 보냄');
    c.run(false); c.tick();
    assert.equal(c.sent.length, 1, '이어지는 일이 있을 수 있음');
    c.tick();
    assert.deepEqual(c.last(), { type: 'td-exam-busy', busy: false, ask: false });
});

test('도는 중에 물음·가림 확인 창이 떠 있으면 알리고, 닫히면 거둔다. AI 채팅 답을 기다리는 동안도 도는 중', () => {
    const c = app();
    c.run(true); c.tick();
    c.open = 'dialog.appdlg[open]'; c.tick();
    assert.equal(c.last().ask, true);
    c.open = ''; c.tick();
    assert.equal(c.last().ask, false);
    c.open = '#nmkd[open]'; c.tick();
    assert.equal(c.last().ask, true);
    c.open = ''; c.run(false); c.tick(); c.tick();
    c.open = 'dialog.appdlg[open]'; c.tick();
    assert.equal(c.last().ask, false, '도는 일이 없으면 묻는 창도 없음');
    c.open = ''; c.XA.busy = true; c.tick();
    assert.equal(c.last().busy, true);
});

test('쪽 그리기는 화면이 그려지는 때를 기다리지 않고(숨은 칸에서는 그 때가 오지 않음), 덧쓴 필기도 빠뜨리지 않음', async () => {
    const src = read('exam', 'js', '01-core.js'), a = src.indexOf('let PDN=0;'), b = src.indexOf('\nlet S=', a);
    const c = vm.createContext({ setTimeout, performance, never: 0 });
    c.window = { requestAnimationFrame: () => { c.never++; } };   // 숨은 칸: 부르지만 오지 않음
    vm.runInContext(src.slice(a, b) + ';this.pdfDraw=pdfDraw', c);
    let opt;
    const page = { render(o) { opt = o; return { promise: new Promise(ok => c.window.requestAnimationFrame(() => c.window.requestAnimationFrame(ok))) }; } };
    await Promise.all([c.pdfDraw(page, 1, 2), c.pdfDraw(page, 1, 2)]);
    assert.equal(opt.intent, undefined, "'print' 는 인쇄 표시 없는 필기를 뺌");
    c.window.requestAnimationFrame(() => {});
    assert.equal(c.never, 1, '다 그린 뒤에는 브라우저 것 그대로');
    for (const f of fs.readdirSync(path.join(__dirname, '..', 'web', 'exam', 'js'))) if (f !== '01-core.js') assert.doesNotMatch(read('exam', 'js', f), /\.render\(\{canvasContext/, f);
});

test('데스크: 숨어 있으면 물음을 알리고 [평가]에 숫자, [채점 보기]는 첫 화면에 있어도 채점 칸을 앞으로', () => {
    const src = read('js', 'views', 'exam.js');
    assert.match(src, /askNote\(\) \{ if \(asking && !box\.offsetParent\) nudge\(/);
    assert.match(src, /mark\(\) \{ setBadge\('exam', asking && !box\.offsetParent \? 1 : 0\); \}/);
    assert.match(src, /syncActive = \(\) => \{ if \(hostPane === pane\) \{ sync\(\); ai\.askNote\(\); \} \};/);
    assert.match(src, /onClick: \(\) => \{ openExamTab\(\); live\?\.showAi\(\); \}/);
    const show = src.slice(src.indexOf('const showAi ='), src.indexOf('const openEval ='));
    assert.match(show, /soloAi\(\)/);
    assert.doesNotMatch(show, /ai\.load\(/, '다시 불러오면 하던 채점이 끊김');
});
