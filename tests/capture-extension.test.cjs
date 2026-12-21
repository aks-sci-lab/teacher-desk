// 확장 프로그램이 어느 칸을 보낼지 고르는 규칙 (0.5.55, 에듀파인 실제 구조를 흉내 냄)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'browser-extension', 'capture.js')).href);

const TOP = { top: true, host: 'klef.use.go.kr', path: '/keris_ui/main.do', url: 'https://klef.use.go.kr/keris_ui/main.do', title: 'K-에듀파인',
    text: '접근성모드로 전환을 원하시면 컨트롤 + 스페이스 키를 입력하세요.\n\n연장\n59:59\n결재(긴급) 7(0)|\n문서관리\n기안\n결재',
    fields: ['검색어'], selection: '', focused: false, visible: true };
const REG = { top: false, host: 'klef.use.go.kr', path: '/bms/cz/cb/dbx/retrieveDocRegistRegstrList.do',
    url: 'https://klef.use.go.kr/bms/cz/cb/dbx/retrieveDocRegistRegstrList.do', title: '',
    text: '열람\n여부\n게시일\n제목\n' + '2026-11-02 학생 상담 협의록 제출 안내\n'.repeat(60), fields: [], selection: '', focused: false, visible: true };
const WAIT = { top: false, host: 'klef.use.go.kr', path: '/bms/cz/cb/viw/retrieveSanctnWaitDocList.do',
    url: 'https://klef.use.go.kr/bms/cz/cb/viw/retrieveSanctnWaitDocList.do', title: '',
    text: '결재 대기\n2026-11-02 현장체험학습 결과 보고', fields: [], selection: '', focused: false, visible: true };
const OZ = { top: false, host: 'klef.use.go.kr', path: '/thirdParty/ozexeviewer/ozexeviewer.jsp', url: 'x', title: '', text: '', fields: [], selection: '', focused: false, visible: true };
const frames = (...over) => [TOP, REG, WAIT, OZ].map((f, i) => ({ ...f, ...(over[i] || {}) }));
const base = { mode: 'auto', skipTop: true, inputs: false, exclude: '접근성모드로 전환을 원하시면', picked: {} };

test('자동: 바깥 틀(메뉴·안내문)은 빼고 글이 가장 많은 목록 하나', async () => {
    const { combine } = await load();
    const c = combine(frames(), base);
    assert.deepEqual(c.paths, [REG.path]);
    assert.ok(!c.text.includes('접근성모드'));
    assert.ok(!c.text.includes('문서관리'));
    assert.equal(c.frame_url, REG.url);
});

test('자동: 마지막으로 누른 칸이 있으면 그 칸 (글이 적어도)', async () => {
    const { combine } = await load();
    assert.deepEqual(combine(frames({}, {}, { focused: true }), base).paths, [WAIT.path]);
});

test('자동: 숨은 칸은 빼고, 안쪽 칸에 글이 없으면 바깥 틀', async () => {
    const { combine } = await load();
    assert.deepEqual(combine(frames({}, { visible: false }), base).paths, [WAIT.path]);
    const onlyTop = combine([TOP, OZ], base);
    assert.deepEqual(onlyTop.paths, [TOP.path]);
    assert.ok(!onlyTop.text.includes('접근성모드'));                   // 빼기 목록은 그대로
});

test('한 번 고른 칸: 사이트별로 기억한 칸만, 없으면 안내', async () => {
    const { combine } = await load();
    const s = { ...base, mode: 'pick', picked: { 'klef.use.go.kr': WAIT.path } };
    assert.deepEqual(combine(frames(), s).paths, [WAIT.path]);
    assert.throws(() => combine(frames(), { ...base, mode: 'pick' }), /고르지 않았습니다/);
    assert.throws(() => combine([TOP, REG], s), /이 화면에 없습니다/);
    assert.deepEqual(combine(frames(), base, REG.path).paths, [REG.path]);   // 팝업의 [이 칸만 보내기]
});

test('마우스로 고른 글: 어느 방식이든 고른 글이 먼저, "고른 글만" 은 없으면 보내지 않음', async () => {
    const { combine } = await load();
    const c = combine(frames({}, {}, { selection: '현장체험학습 결과 보고' }), base);
    assert.equal(c.selected, true);
    assert.equal(c.text, '현장체험학습 결과 보고');
    assert.throws(() => combine(frames(), { ...base, mode: 'selection' }), /고르세요/);
});

test('전체: 바깥 틀 빼기 옵션과 입력 칸 옵션', async () => {
    const { combine } = await load();
    assert.deepEqual(combine(frames(), { ...base, mode: 'all' }).paths, [REG.path, WAIT.path]);
    const all = combine(frames(), { ...base, mode: 'all', skipTop: false, inputs: true });
    assert.deepEqual(all.paths, [TOP.path, REG.path, WAIT.path]);
    assert.ok(all.text.includes('검색어'));
    assert.ok(!combine(frames(), { ...base, mode: 'all', skipTop: false }).text.includes('검색어'));
});

test('빼기 목록: 문구가 든 줄을 지우고 빈 줄 묶음을 줄임', async () => {
    const { filterLines } = await load();
    assert.equal(filterLines('가\n\n\n로그아웃\n나\n\n다', ['로그아웃']), '가\n\n나\n\n다');
    assert.equal(filterLines('가\n나', []), '가\n나');
});

test('목록 표: 고른 줄만 보냄 — 체크한 줄 → 없으면 눌러서 색이 바뀐 줄 → 없으면 안내 (0.6.114)', async () => {
    const { combine, resultMessage } = await load();
    const rows = [
        { 문서번호: '1', 제목: '가짜 공문 하나', _picked: true },
        { 문서번호: '2', 제목: '가짜 공문 둘', _checked: true },
        { 문서번호: '3', 제목: '가짜 공문 셋', _checked: true },
        { 문서번호: '4', 제목: '가짜 공문 넷' },
    ];
    const c = combine(frames({}, { rows }), base);
    assert.deepEqual(c.paths, [REG.path]);
    assert.deepEqual(c.rows, [{ 문서번호: '2', 제목: '가짜 공문 둘' }, { 문서번호: '3', 제목: '가짜 공문 셋' }]);   // 표시는 빼고 보냄
    const noCheck = rows.map(({ _checked, ...r }) => r);
    assert.deepEqual(combine(frames({}, { rows: noCheck }), base).rows, [{ 문서번호: '1', 제목: '가짜 공문 하나' }]);
    const none = noCheck.map(({ _picked, ...r }) => r);
    assert.throws(() => combine(frames({}, { rows: none }), base), /네모 칸/);
    assert.equal(combine(frames({}, { rows }, { focused: true }), base).rows, null);   // 다른 칸을 보내면 없음
    assert.match(resultMessage({ rows: 2, added: 1, events: 0, deadlines: 0 }), /고른 공문 2건 중 1건/);
    assert.match(resultMessage({ rows: 2, added: 0 }), /모두 이미/);
    assert.match(resultMessage({ duplicate: true }), /이미 수신함/);
});

test('자동 연결: 키를 넣지 않았으면 데스크가 넣어 둔 desk-link.json 을 씀, 직접 넣은 키가 먼저', async () => {
    const { loadSettings } = await load();
    const stored = {};
    globalThis.chrome = { storage: { local: { get: async (d) => ({ ...d, ...stored }) } }, runtime: { getURL: (f) => `ext://${f}` } };
    globalThis.fetch = async (u) => (u === 'ext://desk-link.json' ? { ok: true, json: async () => ({ base: 'http://127.0.0.1:9999', key: 'AUTO' }) } : { ok: false });
    let s = await loadSettings();
    assert.equal(s.key, 'AUTO');
    assert.equal(s.base, 'http://127.0.0.1:9999');
    assert.equal(s.autoLinked, true);
    stored.key = 'MINE';
    s = await loadSettings();
    assert.equal(s.key, 'MINE');
    delete globalThis.chrome; delete globalThis.fetch;
});

test('쇼핑몰 화면은 통째로 보내지 않음 (에듀파인 품의 E1b, 2026-12-10)', async () => {
    const { isShopUrl, SHOP_REFUSE } = await load();
    for (const u of ['https://item.gmarket.co.kr/Item?goodscode=1', 'https://www.11st.co.kr/products/1', 'https://smartstore.naver.com/a/products/1',
        'https://cart.coupang.com/cartView.pang', 'https://www.yes24.com/Product/Goods/1']) assert.equal(isShopUrl(u), true, u);
    for (const u of ['https://klef.use.go.kr/keris_ui/main.do', 'https://sen.neis.go.kr/x', 'https://news.naver.com/a', 'https://gmarket.co.kr.evil.example/', 'not a url'])
        assert.equal(isShopUrl(u), false, u);
    assert.match(SHOP_REFUSE, /품의에 담기/);
});

// 단축키로 보내기 (background.js): 가짜 chrome 으로 '미리 보기' 를 켠 채 눌러 봄
function fakeChrome(preview) {
    const seen = { sent: [], toasts: [], badges: [] };
    const on = { addListener() {} };
    const page = { top: true, host: 'example.test', path: '/', url: 'https://example.test/', title: '가짜 안내',
        text: '가짜 안내 글입니다. '.repeat(5), fields: [], selection: '', focused: true, visible: true };
    globalThis.chrome = {
        tabs: { query: async () => [{ id: 7, url: page.url }], get: async () => ({ id: 7, url: page.url }) },
        storage: { local: { get: async d => ({ ...d, key: 'k', preview: true }), set: async () => {} } },
        scripting: { executeScript: async ({ func, args }) => {
            const src = String(func);
            if (src.includes('window.confirm')) return preview();
            if (src.includes('__desk_toast')) { seen.toasts.push(args[0]); return [{}]; }
            return [{ result: page }];
        } },
        action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async ({ text }) => { if (text) seen.badges.push(text); } },
        commands: { onCommand: on }, alarms: { get: async () => ({}), create() {}, onAlarm: on },
        runtime: { onInstalled: on, onStartup: on, getURL: f => 'chrome-extension://x/' + f, reload() {} },
    };
    globalThis.fetch = async (url, opt) => {
        if (String(url).endsWith('/capture')) seen.sent.push(JSON.parse(opt.body).text);
        return { ok: true, json: async () => ({ ok: true, events: 0, deadlines: 0 }) };
    };
    return seen;
}
const background = () => import(pathToFileURL(path.join(__dirname, '..', 'browser-extension', 'background.js')).href);

test('단축키: 미리 보기를 못 띄우면 보내지 않고 까닭을 알림', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });   // 배지 지우기 4초를 기다리지 않게
    const seen = fakeChrome(async () => { throw new Error('이 화면에는 스크립트를 넣을 수 없음'); });
    const { sendActiveTab } = await background();
    await sendActiveTab();
    assert.deepEqual(seen.sent, []);
    assert.match(seen.toasts.at(-1), /미리 보기를 띄우지 못해 보내지 않았습니다/);
    assert.deepEqual(seen.badges, ['!']);
});

test('단축키: 미리 보기에서 [확인]이면 보내고 [취소]면 안 보냄', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const { sendActiveTab } = await background();
    let seen = fakeChrome(async () => [{ result: true }]);
    await sendActiveTab();
    assert.equal(seen.sent.length, 1);
    assert.match(seen.toasts.at(-1), /업무 데스크로 보냈습니다/);
    seen = fakeChrome(async () => [{ result: false }]);
    await sendActiveTab();
    assert.deepEqual(seen.sent, []);
    assert.equal(seen.toasts.at(-1), '보내지 않았습니다');
});
