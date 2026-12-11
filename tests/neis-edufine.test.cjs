// 에듀파인 🧾 품의 넣기(E3-1) 지킴이 시험: 가짜 넥사크로 품의등록 화면으로
// 단추는 [예산선택] 하나만 누르고, 칸 넷만 쓰고, 저장·결재 단추는 건드리지 않는지. 조건이 안 맞으면 넣지 않는지.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

function fakeEdufine({ bgt = [], items = [], cnsulNo = '', title = '', fund = false, twoForms = false, date = '20261210' } = {}) {
    const clicked = [];
    const C = (name, extra = {}) => ({ name, value: '', visible: true, enable: true, set_value(v) { this.value = v; }, click() { clicked.push(name); }, ...extra });
    const DS = (name, rows) => ({ name, rows, getRowCount() { return this.rows.length; }, getColumn(r, c) { return this.rows[r]?.[c]; },
        setColumn(r, c, v) { this.rows[r][c] = v; return true; } });
    const form = (name, comps, objects = {}) => ({ name, components: comps, objects });
    const div = (name, f) => ({ name, visible: true, form: f });
    const top = form('form', [C('edtCnsulNo', { value: cnsulNo }), C('edtCnsulSj', { value: title, maxlength: 200 }), C('txtareaCnsulSumrCn', { maxlength: 2000 }),
        C('calDmndDte', { value: date }), C('calComptDmndDte')]);
    const btns = form('form', [C('btnBgtDtl'), C('btnAuthR02'), C('btnAuthC03'), C('btnAuthR01')]);
    const itemsBar = form('form', [C('btnExceUpload'), C('btnRowAdit')]);
    const amt = form('form', [C('mskDmndAmt', { value: '0' }), C('mskBgtBlce', { value: '0' })]);
    const objects = { dsBgtDtlList: DS('dsBgtDtlList', bgt), dsPrdlstDtlList: DS('dsPrdlstDtlList', items), dsCnsulRegist: DS('dsCnsulRegist', [{}]) };
    const M = () => form('FADMANGEXCN001M01', [div('divMain', top), div('divAuth0', btns), div('divAuth4', itemsBar), div('divAmt', amt),
        { name: 'grdBsnsDtl', visible: fund }], objects);
    // 실제 에듀파인(분석 기록·12-11 학교 PC): 업무 Div 의 이름은 따로, FADMANGEXCN001M01 은 그 안 폼의 이름
    const work = form('WorkFrame', [div('divWork', M()), ...(twoForms ? [div('divWork2', M())] : [])]);
    const app = { mainframe: { frame: { frames: [{ form: work }] } } };
    const posted = [];
    let handler;
    const win = { location: { origin: 'https://klef.use.go.kr' }, nexacro: { getApplication: () => app },
        addEventListener: (k, f) => { if (k === 'message') handler = f; }, postMessage: (m) => posted.push(m) };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('page-edufine.js'), ctx);
    const inner = vm.runInContext('globalThis', ctx);   // 안에서 본 window
    let n = 0;
    const call = (action, payload = {}) => {
        handler({ source: inner, origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: `r${++n}`, action, payload } });
        return JSON.parse(JSON.stringify(posted.at(-1).payload));
    };
    return { call, clicked, top, objects };
}

const BGT = [{ detlBsnsNm: '과학 교육', bgtBlce: 300000, detlBsnsBlce: 200000 }];
const DRAFT = { title: '과학실 실험 물품 구입', summary: '과학 실험 수업에 필요한 물품을 구입하고자 합니다.', due: '2026-12-24' };

test('위치 보기: 칸을 모두 찾고 새 품의인지 읽음', () => {
    const r = fakeEdufine().call('EDU_LOCATE');
    assert.equal(r.ok, true);
    assert.deepEqual(r.checks.filter((c) => !c.ok), []);
    assert.equal(r.newDraft, true);
    assert.equal(r.budgetRows, 0);
});

test('[예산선택 열기]는 btnBgtDtl 하나만 누름', () => {
    const f = fakeEdufine();
    assert.equal(f.call('EDU_OPEN_BUDGET').ok, true);
    assert.deepEqual(f.clicked, ['btnBgtDtl']);
});

test('넣기: 예산 한 줄·잔액 넉넉·새 품의일 때만, 칸 넷만 씀', () => {
    const none = fakeEdufine();
    assert.match(none.call('EDU_FILL', { ...DRAFT, total: 1000 }).error, /예산을 골라/);
    assert.equal(none.top.components[1].value, '', '예산 없으면 아무것도 안 씀');

    const two = fakeEdufine({ bgt: [...BGT, ...BGT] });
    assert.match(two.call('EDU_FILL', { ...DRAFT, total: 1000 }).error, /두 줄/);

    const poor = fakeEdufine({ bgt: BGT });
    assert.match(poor.call('EDU_FILL', { ...DRAFT, total: 250000 }).error, /예산잔액\(200,000원\)/, '잔액은 두 잔액 중 작은 값');

    const f = fakeEdufine({ bgt: BGT });
    const r = f.call('EDU_FILL', { ...DRAFT, total: 150000 });
    assert.equal(r.ok, true, JSON.stringify(r));
    const v = Object.fromEntries(f.top.components.map((c) => [c.name, c.value]));
    assert.equal(v.edtCnsulSj, DRAFT.title);
    assert.equal(v.txtareaCnsulSumrCn, DRAFT.summary);
    assert.equal(v.calComptDmndDte, '20261224');
    assert.match(v.calDmndDte, /^\d{8}$/);
    assert.equal(f.objects.dsCnsulRegist.rows[0].sj, DRAFT.title);
    assert.equal(f.objects.dsCnsulRegist.rows[0].comptDmndDte, '20261224');
    assert.deepEqual(f.clicked, [], '넣기는 단추를 누르지 않음(저장은 선생님)');
    assert.equal(f.objects.dsBgtDtlList.rows[0].dmndAmt, undefined, '금액 칸은 쓰지 않음');
});

test('넣지 않는 때: 저장된 품의·발전기금·화면 둘·제목 있음·개요 없음·날짜 꼴 모름', () => {
    assert.match(fakeEdufine({ bgt: BGT, cnsulNo: '2026-0001' }).call('EDU_FILL', { ...DRAFT, total: 1 }).error, /이미 저장된/);
    assert.match(fakeEdufine({ bgt: BGT, fund: true }).call('EDU_FILL', { ...DRAFT, total: 1 }).error, /발전기금/);
    assert.match(fakeEdufine({ twoForms: true }).call('EDU_LOCATE').error, /여러 개/);
    assert.match(fakeEdufine({ bgt: BGT }).call('EDU_FILL', { ...DRAFT, summary: '', total: 1 }).error, /개요/);
    const t = fakeEdufine({ bgt: BGT, title: '이미 쓴 제목' });
    const r = t.call('EDU_FILL', { ...DRAFT, total: 1 });
    assert.equal(r.needOverwrite, true);
    assert.equal(t.top.components[1].value, '이미 쓴 제목', '묻기 전엔 덮어쓰지 않음');
    assert.equal(t.call('EDU_FILL', { ...DRAFT, total: 1, overwrite: true }).ok, true);
    // 12-11 학교 PC: 데스크 제목·개요가 비고 에듀파인 제목만 선생님이 적은 경우 → 에듀파인 것을 그대로 두고 날짜만
    const keep = fakeEdufine({ bgt: BGT, title: '물리학 실험 물품 구입 건의' });
    assert.match(keep.call('EDU_FILL', { title: '', summary: '', total: 1 }).error, /개요가 비어/);
    keep.top.components[2].value = '1. 실험 물품을 구입하고자 합니다.';
    const k = keep.call('EDU_FILL', { title: '', summary: '', due: '2026-12-24', total: 1 });
    assert.equal(k.ok, true, JSON.stringify(k));
    assert.equal(keep.top.components[1].value, '물리학 실험 물품 구입 건의');
    assert.deepEqual(Object.keys(k.done).sort(), ['calComptDmndDte', 'calDmndDte']);
    assert.equal(fakeEdufine({ bgt: BGT, title: DRAFT.title }).call('EDU_FILL', { ...DRAFT, total: 1 }).ok, true, '같은 제목이면 묻지 않음');
    const odd = fakeEdufine({ bgt: BGT, date: '2026.12.10' });
    const o = odd.call('EDU_FILL', { ...DRAFT, total: 1 });
    assert.equal(o.ok, true);
    assert.equal(o.skippedDates, true);
    assert.equal(odd.top.components[4].value, '', '날짜 꼴을 모르면 날짜는 안 넣음');
});

test('올린 뒤 다시 읽기: 품목 표를 읽기만', () => {
    const f = fakeEdufine({ bgt: BGT, items: [{ prdlstCn: '비커', stndrd: '500mL', qty: 2, expectUntpc: 3000, expectAmt: 6000 }] });
    const r = f.call('EDU_READ_ITEMS');
    assert.deepEqual(r.items, [{ name: '비커', spec: '500mL', qty: 2, price: 3000, amount: 6000 }]);
    assert.equal(r.left, 200000);
});

test('코드 지킴이: 누르기는 한 곳(허용 목록)뿐, 저장·결재 단추 이름 없음, 바깥 요청 없음', () => {
    const src = read('page-edufine.js');
    assert.equal((src.match(/\.click\(/g) || []).length, 1);
    assert.match(src, /const ALLOW_PRESS = \['btnBgtDtl'\];/);
    assert.doesNotMatch(src.replace(/\/\*\*[\s\S]*?\*\//, ''), /btnAuth|btnExceUpload'\)|fetch\(|XMLHttpRequest/);
    const card = read('edufine-card.js');
    assert.doesNotMatch(card, /\.click\(|dispatchEvent|fetch\(|XMLHttpRequest/, '카드는 에듀파인 단추를 누르지 않음');
    assert.match(card, /location\.hostname\.endsWith\('\.use\.go\.kr'\)/);
});

test('데스크 품의 받기·넣음 적기: 에듀파인 탭에서 온 것만', async () => {
    const L = {};
    const calls = [];
    const chrome = {
        runtime: { getURL: (f) => `ext://${f}`, reload() {}, onInstalled: { addListener() {} }, onStartup: { addListener() {} },
            onMessage: { addListener: (f) => { L.msg = f; } } },
        storage: { local: { get: async () => ({}), set: async () => {} } }, alarms: { create() {}, onAlarm: { addListener() {} } },
    };
    const fetch = async (url, opt) => {
        if (url === 'ext://desk-link.json') return { ok: true, json: async () => ({ base: 'http://127.0.0.1:8770', key: 'K1' }) };
        if (url.startsWith('ext://')) return { ok: true, text: async () => 'code' };
        calls.push({ url, opt });
        return { ok: true, status: 200, json: async () => ({ fp: '1-2-3', rows: [] }) };
    };
    vm.runInContext(read('background.js'), vm.createContext({ chrome, fetch, URL, JSON, Math }));
    const send = (msg, sender) => Promise.race([new Promise((res) => { L.msg(msg, sender, res); }), new Promise((r) => setTimeout(() => r('없음'), 50))]);
    const r = await send({ type: 'DESK_PUMUI_GET' }, { tab: { id: 1, url: 'https://klef.use.go.kr/keris_ui/main.do' } });
    assert.equal(r.ok, true);
    assert.equal(r.draft.fp, '1-2-3');
    assert.equal(calls[0].url, 'http://127.0.0.1:8770/capture/pumui');
    assert.equal(calls[0].opt.headers['X-Desk-Capture-Key'], 'K1');
    const d = await send({ type: 'DESK_PUMUI_DONE', fp: '1-2-3' }, { tab: { id: 1, url: 'https://klef.use.go.kr/' } });
    assert.equal(d.ok, true);
    assert.equal(calls[1].url, 'http://127.0.0.1:8770/capture/pumui/done');
    for (const sender of [{ tab: { id: 2, url: 'https://evil.example/' } }, { tab: { id: 2, url: 'http://klef.use.go.kr/' } }, {}]) {
        await send({ type: 'DESK_PUMUI_GET' }, sender);
    }
    assert.equal(calls.length, 2, '에듀파인 탭이 아니면 안 보냄');
});
