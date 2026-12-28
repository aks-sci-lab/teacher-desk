// 나이스 자동입력 확장(neis-work-auto/) 지킴이 시험: 저장·승인·마감 단추 막기, 권한, 개인정보가 들어 있지 않은지
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

function loadGuard() {
    const src = read('page-bridge.js');
    const start = src.indexOf('const NEVER_CLICK_ID_RE');
    const end = src.indexOf('function clickEkbButton');
    assert.ok(start > 0 && end > start, '안전장치 코드가 clickEkbButton 앞에 있어야 함');
    // eslint-disable-next-line no-new-func
    return new Function(src.slice(start, end) + '\nreturn isNeverClick;')();
}

test('저장·승인요청·마감·제출·삭제 단추는 막힘', () => {
    const isNeverClick = loadGuard();
    for (const [id, text] of [
        ['btnSave', ''], ['btnDdln', '마감'], ['btnWrkAprv', '승인요청'], ['btnAprvDmnd', ''],
        ['btnX', '저장'], ['btnY', '제출'], ['btnZ', '삭제'], ['btnQ', '결재 상신'],
        ['btnAdd2', '추가'], ['btnAtteAdd', ''], ['btnAdd', '추가'], ['btnW', ' 추가 '],
    ]) {
        assert.equal(isNeverClick(id, text, null), true, `${id} ${text}`);
    }
    assert.equal(isNeverClick('btnOk', '', { text: '저장' }), true, '컨트롤 글자로도 막힘');
});

test('지금 쓰는 단추(신청·행추가·추가·단계 이동·양식 내려받기)는 막히지 않음', () => {
    const isNeverClick = loadGuard();
    for (const [id, text] of [
        ['btnAply', '신청'], ['btnRowAdd', '행추가'], ['btnAdd', '행추가'],
        ['btnStep06', '확인 및 승인'], ['btnStep01-1', ''], ['btnExcelDown', '엑셀내려받기'],
        ['btnStuFrmtnFileUpload', '파일올리기'], ['btnFormDown', '양식다운로드'],
    ]) {
        assert.equal(isNeverClick(id, text, null), false, `${id} ${text}`);
    }
});

test('단추 누르는 곳은 모두 안전장치를 거침', () => {
    const src = read('page-bridge.js');
    const fnStart = src.indexOf('function clickEkbButton');
    const body = src.slice(fnStart, src.indexOf('function clickDomElement'));
    assert.ok(body.indexOf('isNeverClick(') < body.indexOf('.click()'), '누르기 전에 검사');
    // .click() 는 clickEkbButton·clickDomElement 안에서만
    const clicks = [...src.matchAll(/\.click\(\)/g)].map((m) => m.index);
    const domStart = src.indexOf('function clickDomElement');
    const domEnd = src.indexOf('function findVisibleMenuElement');
    for (const i of clicks) {
        assert.ok((i > fnStart && i < domStart) || (i > domStart && i < domEnd), `다른 곳에서 click() 직접 호출: ${i}`);
    }
});

test('2·5단계는 줄 체크까지만, [추가]는 누르지 않음', () => {
    const src = read('page-bridge.js');
    const body = (name) => src.slice(src.indexOf(`async function ${name}`), src.indexOf('async function', src.indexOf(`async function ${name}`) + 10));
    for (const fn of ['handleAddChcSugSubjects', 'handleAddStudents']) {
        assert.doesNotMatch(body(fn), /clickEkbButton\(/, `${fn} 은 단추를 누르지 않음`);
    }
    assert.doesNotMatch(body('handleAddChcSugSubjects'), /\.includes\(/, '과목명은 부분 일치 안 함');
});

test('권한은 나이스만, 외부 서버로 보내지 않음', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.equal(m.manifest_version, 3);
    assert.equal(m.host_permissions, undefined);
    // 배포 주소 목록은 진짜 나이스만. 모의 나이스는 선생님이 켤 때만 받는 이 PC 주소 허락(optional)으로
    // 에듀파인(*.use.go.kr)은 화면 분석만(일반 분석기 하나)
    // 쇼핑몰 칸(Alt+클릭 담기)은 학교 구입처 상품 주소만, 읽기·담기 두 파일만(쿠팡 없음)
    assert.equal(m.content_scripts.length, 2);
    const [neis, shop] = m.content_scripts;
    assert.deepEqual(neis.matches, ['https://*.neis.go.kr/*', 'https://*.use.go.kr/*']);
    assert.deepEqual(neis.js, ['verified.js', 'content.js', 'edufine-card.js']);   // 카드는 에듀파인 주소에서만 깨어남
    assert.deepEqual(shop.js, ['shop-read.js', 'shop-click.js']);
    for (const u of shop.matches) assert.match(u, /^https:\/\/[\w*.-]*(gmarket|auction|11st|yes24|naver)\.(co\.kr|com)\//, u);
    assert.doesNotMatch(JSON.stringify(shop.matches), /coupang|neis|use\.go/);
    assert.deepEqual(m.web_accessible_resources.map((w) => w.matches), [['https://*.neis.go.kr/*'], ['https://*.use.go.kr/*']]);
    assert.deepEqual(m.web_accessible_resources[1].resources, ['page-inspect-generic.js', 'page-edufine.js']);
    assert.deepEqual(m.optional_host_permissions, ['http://127.0.0.1/*', 'http://localhost/*']);
    assert.match(read('popup-mock.js'), /\/neis-mock\/\*/);
    for (const f of ['page-bridge.js', 'content.js', 'popup.js', 'verified.js', 'popup-mock.js', 'page-inspect-generic.js', 'popup-generic.js', 'popup-shop.js', 'shop-read.js', 'shop-click.js', 'page-edufine.js', 'edufine-card.js']) {
        let s = read(f);
        if (f === 'page-inspect-generic.js') {   // 요청 세기 칸(E0)은 화면이 보내는 요청을 세기만: 새 요청·바깥 주소 없음
            const m = s.match(/\/\/ \[요청 세기 시작\][\s\S]*?\/\/ \[요청 세기 끝\]/);
            assert.ok(m, '요청 세기 칸 표시');
            assert.doesNotMatch(m[0], /new XMLHttpRequest|\bfetch\(|https?:\/\/|WebSocket|\.send\(\s*[^a]/, '요청 세기 칸은 새 요청을 만들지 않음');
            s = s.replace(m[0], '');
        }
        assert.doesNotMatch(s, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/, `${f} 외부 통신 없음`);
    }
});

test('실제 연락처·주민번호 같은 개인정보가 들어 있지 않음', () => {
    for (const f of fs.readdirSync(DIR)) {
        const s = read(f);
        const phones = (s.match(/01[016789]-?\d{3,4}-?\d{4}/g) || []).filter((p) => p !== '01012345678');
        assert.deepEqual(phones, [], `${f} 전화번호`);
        assert.doesNotMatch(s, /\d{6}-[1-4]\d{6}/, `${f} 주민번호`);
        assert.doesNotMatch(s, /[\w.+-]+@[\w-]+\.[\w.]+/, `${f} 이메일`);
    }
});

test('모의 나이스는 바깥으로 보내지 않고 가짜 학생만', () => {
    const dir = path.join(__dirname, '..', 'web', 'neis-mock');
    for (const f of fs.readdirSync(dir)) {
        const s = fs.readFileSync(path.join(dir, f), 'utf8');
        assert.doesNotMatch(s, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|https?:\/\/(?!127\.0\.0\.1)/, `${f} 외부 통신 없음`);
    }
    assert.match(fs.readFileSync(path.join(dir, 'mock-screens.js'), 'utf8'), /김가온/);
});

test('실제 나이스는 확인 전 쓰기를 줄이거나 끔(주소로만 가림)', () => {
    const V = require(path.join(__dirname, '..', 'neis-work-auto', 'verified.js'));
    assert.equal(V.modeOf('seteukFill', 'http://127.0.0.1:8770/neis-mock/'), 'full');
    assert.equal(V.modeOf('seteukFill', 'https://sen.neis.go.kr/x'), V.VERIFIED.seteukFill.ok ? 'full' : 'one');
    assert.equal(V.modeOf('scoreUpload', 'https://sen.neis.go.kr/x'), V.VERIFIED.scoreUpload.ok ? 'full' : 'off');
    assert.equal(V.modeOf('seteukFill', 'https://evil.example/neis-mock/'), 'off');
    assert.equal(V.modeOf('seteukFill', 'http://127.0.0.1:8770/other/'), 'off');
    assert.equal(V.modeOf('seteukFill', 'https://neis.go.kr.evil.example/'), 'off');
});

test('content.js 가 실제 나이스에서 세특 넣기를 한 명으로 줄임', async () => {
    const vm = require('node:vm');
    const sent = [];
    let onMsg = null;
    const win = {
        location: { protocol: 'https:', hostname: 'sen.neis.go.kr', href: 'https://sen.neis.go.kr/x', origin: 'https://sen.neis.go.kr' },
        addEventListener: () => {},
        postMessage: (m) => { sent.push(m); },
        setTimeout: () => 0,
        URL,
        document: { getElementById: () => true, createElement: () => ({}), head: { appendChild() {} } },
        chrome: { runtime: { getURL: (f) => f, onMessage: { addListener: (f) => { onMsg = f; } } }, storage: { local: { get: () => Promise.resolve({}) }, onChanged: { addListener() {} } } },
        setInterval: () => 0,
    };
    win.window = win; win.self = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('verified.js'), ctx);
    vm.runInContext(read('content.js'), ctx);
    onMsg({ action: 'SETEUK_FILL', payload: { onlyOne: false, inputs: [] } }, {}, () => {});
    assert.equal(sent.length, 1);
    assert.equal(sent[0].payload.onlyOne, !require(path.join(__dirname, '..', 'neis-work-auto', 'verified.js')).VERIFIED.seteukFill.ok);
});

test('이름 지킴이: 확장이 쓰는 세특 화면 이름은 모두 실제에서 본 모양 파일(known)에 있음', () => {
    const shapes = require(path.join(__dirname, '..', 'web', 'neis-mock', 'neis-shapes.js'));
    const known = new Set();
    for (const [id, a] of Object.entries(shapes.apps)) {
        if (!a.guess?.appId) known.add(id);
        for (const part of ['datasets', 'datamaps']) for (const [k, cols] of Object.entries(a.known[part] || {})) { known.add(k); cols.forEach((c) => known.add(c)); }
        for (const k of Object.keys(a.known.grids || {})) known.add(k);
        for (const k of Object.keys(a.known.buttons || {})) known.add(k);
        for (const k of Object.keys(a.known.combos || {})) known.add(k);
        (a.known.controls || []).forEach((k) => known.add(k));
    }
    const src = read('page-seteuk.js');
    const names = new Set();
    for (const re of [/const (?:APP_ID|GRID_ID|COL_\w+) = '([^']+)'/g, /lookup\?\.\('([^']+)'\)/g, /get\('([^']+)'\)/g, /v\('([^']+)'\)/g, /getValue\?\.\('([^']+)'\)/g]) {
        for (const m of src.matchAll(re)) names.add(m[1]);
    }
    for (const arr of [/LEN_COLS = \[([^\]]+)\]/, /NEED_COLS = \[([^\]]+)\]/, /\[('txa[^\]]+)\]/]) {
        const m = src.match(arr);
        if (m) for (const q of m[1].matchAll(/'([^']+)'/g)) names.add(q[1]);
    }
    assert.ok(names.size > 15, `이름을 충분히 찾음(${names.size})`);
    const unknown = [...names].filter((n) => !known.has(n));
    assert.deepEqual(unknown, [], `모양 파일에 없는 이름: ${unknown.join(', ')}`);
});

function fakeNexacroPage() {
    const vm = require('node:vm');
    const coll = (arr) => Object.assign([...arr], {});
    const ds = { name: 'dsList', _type_name: 'Dataset', getColCount: () => 2, getColID: (i) => ['docNo', 'docSj'][i], getRowCount: () => 3, getColumn: () => '비밀 제목' };
    const grid = { name: 'grdList', _type_name: 'Grid', binddataset: 'dsList', getCellCount: (b) => 2,
        getCellProperty: (b, i) => (b === 'head' ? ['문서번호', '제목'][i] : ['bind:docNo', 'bind:docSj'][i]) };
    const sta = { name: 'staUserNm', _type_name: 'Static', text: "<b v='true'>김가온</b>님" };
    const btn = { name: 'btnSave', _type_name: 'Button', text: '저장', click() { throw new Error('누르면 안 됨'); } };
    const edit = { name: 'edtSj', _type_name: 'Edit', value: '입력한 비밀 값', readonly: false };
    const form = { name: 'KAAP001', _url: 'https://x.use.go.kr/a/KAAP001.xfdl.js?v=1', objects: coll([ds]), components: coll([grid, sta, btn, edit]) };
    const child = { name: 'WorkFrame', _type_name: 'ChildFrame', form };
    const set = { name: 'MainVFrameSet', _type_name: 'VFrameSet', frames: coll([child]) };
    const mainframe = { name: 'mainframe', _type_name: 'MainFrame', frame: set };
    const replies = [];
    let listener = null;
    const win = {
        location: { origin: 'https://klef.use.go.kr', pathname: '/keris_ui/main.do' },
        nexacro: { getApplication: () => ({ mainframe }), getPopupFrames: () => coll([]) },
        document: { title: '에듀파인', querySelectorAll: () => [] },
        addEventListener: (t, f) => { if (t === 'message') listener = f; },
        postMessage: (m) => replies.push(m),
    };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('page-inspect-generic.js'), ctx);
    const inner = vm.runInContext('window', ctx);
    return (payload) => {
        listener({ source: inner, origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: 'g1', action: 'INSPECT_GENERIC', payload } });
        return JSON.parse(JSON.stringify(replies.pop().payload));
    };
}

test('일반 분석기: 넥사크로 틀·데이터셋 열·그리드 머리글은 읽고 값·이름은 담지 않음, 단추는 안 누름', () => {
    const run = fakeNexacroPage();
    const r = run({ maskPii: true });
    assert.equal(r.ok, true);
    const form = r.page.nexacro.mainframe.frames[0].frames[0].form;
    assert.deepEqual(form.datasets[0].columns, ['docNo', 'docSj']);
    assert.equal(form.datasets[0].rowCount, 3);
    const g = form.components.find((c) => c.id === 'grdList');
    assert.deepEqual(g.headers, ['문서번호', '제목']);
    const s = JSON.stringify(r);
    assert.doesNotMatch(s, /김가온|비밀 제목|입력한 비밀 값/);
    const md = new Function(read('popup-generic.js') + '; return genericMarkdown;')()(r);
    assert.match(md, /dsList/);
    assert.doesNotMatch(md, /김가온/);
    assert.doesNotMatch(read('page-inspect-generic.js'), /\.click\(|dispatchEvent/);
});

test('에듀파인에서는 화면 분석 말고는 받지 않음', () => {
    const vm = require('node:vm');
    const sent = [];
    let onMsg = null;
    const win = {
        location: { protocol: 'https:', hostname: 'klef.use.go.kr', href: 'https://klef.use.go.kr/keris_ui/main.do', origin: 'https://klef.use.go.kr' },
        addEventListener: () => {}, postMessage: (m) => sent.push(m), setTimeout: () => 0, URL,
        document: { getElementById: () => true },
        chrome: { runtime: { getURL: (f) => f, onMessage: { addListener: (f) => { onMsg = f; } } }, storage: { local: { get: () => Promise.resolve({}) }, onChanged: { addListener() {} } } },
        setInterval: () => 0,
    };
    win.window = win; win.self = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('verified.js'), ctx);
    vm.runInContext(read('content.js'), ctx);
    let got = null;
    onMsg({ action: 'FILL_ENTRIES', payload: {} }, {}, (r) => { got = r; });
    assert.equal(got.ok, false);
    assert.equal(got.edufine, true);   // 팝업이 '미연결' 대신 '에듀파인'으로 보임
    assert.equal(sent.length, 0);
    onMsg({ action: 'INSPECT_GENERIC', payload: {} }, {}, () => {});
    assert.equal(sent.length, 1);
});

function loadBackground(link) {
    const vm = require('node:vm');
    const L = {};
    const posts = [];
    const store = { autoRecord: true };
    const chrome = {
        runtime: { getURL: (f) => `ext://${f}`, reload() { L.reloaded = true; },
            onInstalled: { addListener: (f) => { L.installed = f; } }, onStartup: { addListener() {} },
            onMessage: { addListener: (f) => { L.msg = f; } } },
        storage: { local: { get: async (k) => (typeof k === 'string' ? { [k]: store[k] } : store), set: async (o) => Object.assign(store, o) } },
        alarms: { create() {}, onAlarm: { addListener: (f) => { L.alarm = f; } } },
    };
    const fetch = async (url, opt) => {
        if (url === 'ext://desk-link.json') return link ? { ok: true, json: async () => link } : { ok: false };
        if (url.startsWith('ext://')) return { ok: true, text: async () => 'code' };
        posts.push({ url, opt });
        return { ok: true, status: 200, json: async () => ({}) };
    };
    vm.runInContext(read('background.js'), vm.createContext({ chrome, fetch, URL, JSON, Math }));
    const send = (msg, sender = { tab: { id: 1 } }) => new Promise((res) => { L.msg(msg, sender, res); });
    return { L, posts, send, store };
}

test('자동 기록: 화면 구조는 desk-link.json 의 이 PC 주소로만, 키를 붙여 보냄', async () => {
    const b = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    const r = await b.send({ type: 'DESK_SEND_STRUCTURE', site: 'neis', screen: 'x', structure: { ok: true } });
    assert.equal(r.ok, true);
    assert.equal(b.posts[0].url, 'http://127.0.0.1:8770/capture/structure');
    assert.equal(b.posts[0].opt.headers['X-Desk-Capture-Key'], 'K1');

    const evil = loadBackground({ base: 'https://evil.example', key: 'K1' });
    const r2 = await evil.send({ type: 'DESK_SEND_STRUCTURE', site: 'neis', screen: 'x', structure: {} });
    assert.equal(r2.ok, false);
    assert.equal(evil.posts.length, 0, '이 PC 가 아니면 보내지 않음');

    const off = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    off.store.autoRecord = false;
    assert.equal((await off.send({ type: 'DESK_SEND_STRUCTURE', site: 'neis', screen: 'x', structure: {} })).ok, false);
    assert.equal(off.posts.length, 0, '꺼 두면 보내지 않음');
});

test('데스크 세특 가져오기: 팝업에서 온 부탁만, 이 PC 주소로 키를 붙여 읽음', async () => {
    const b = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    const ask = { type: 'DESK_SETEUK_GET', name: '물리학 실험(1)', grade: '2', year: '2026', term: '2' };
    assert.equal((await b.send(ask, {})).ok, true);
    const u = new URL(b.posts[0].url);
    assert.equal(u.origin + u.pathname, 'http://127.0.0.1:8770/capture/seteuk');
    assert.deepEqual(Object.fromEntries(u.searchParams), { name: '물리학 실험(1)', grade: '2', year: '2026', term: '2' });
    assert.equal(b.posts[0].opt.headers['X-Desk-Capture-Key'], 'K1');
    assert.equal(b.L.msg(ask, { tab: { id: 1, url: 'https://sen.neis.go.kr/x' } }, () => {}), false, '탭(웹 페이지)에서 온 부탁은 안 받음');
    assert.equal(b.posts.length, 1);
    const evil = loadBackground({ base: 'https://evil.example', key: 'K1' });
    assert.equal((await evil.send(ask, {})).ok, false);
    assert.equal(evil.posts.length, 0);
});

test('데스크 세특 가져오기는 확인 전까지 모의 나이스에서만', () => {
    const V = require(path.join(__dirname, '..', 'neis-work-auto', 'verified.js'));
    assert.equal(V.modeOf('seteukFromDesk', 'http://127.0.0.1:8770/neis-mock/'), 'full');
    assert.equal(V.modeOf('seteukFromDesk', 'https://sen.neis.go.kr/x'), V.VERIFIED.seteukFromDesk.ok ? 'full' : 'off');
    assert.ok(!V.VERIFIED.seteukFromDesk.ok || V.VERIFIED.seteukFill.ok, '채우기보다 먼저 켜지 않음');
});

test('스스로 다시 로드: 폴더 파일이 바뀌면 reload', async () => {
    const b = loadBackground(null);
    await b.L.installed();
    await b.L.alarm({ name: 'code-check' });
    assert.ok(!b.L.reloaded, '그대로면 다시 로드 안 함');
    b.store.codeHash = 'old';
    await b.L.alarm({ name: 'code-check' });
    assert.equal(b.L.reloaded, true);
    const m = JSON.parse(read('manifest.json'));
    assert.equal(m.background.service_worker, 'background.js');
    assert.ok(m.permissions.includes('alarms'));
    assert.equal(m.host_permissions, undefined, '늘 켜진 주소 권한은 더하지 않음');
});

test('요청 세기(에듀파인 품의 E0): 시작한 뒤 보낸 요청 수와 주소 끝만, 내용·물음표 뒤는 담지 않음', async () => {
    const vm = require('node:vm');
    const replies = [];
    let listener = null;
    class FakeXHR { open() {} send() {} }
    const fetched = [];
    const win = {
        location: { origin: 'https://klef.use.go.kr', pathname: '/keris_ui/main.do', href: 'https://klef.use.go.kr/keris_ui/main.do' },
        nexacro: { getApplication: () => null, getPopupFrames: () => ({ length: 0 }) },
        document: { title: '에듀파인', querySelectorAll: () => [] },
        addEventListener: (t, f) => { if (t === 'message') listener = f; },
        postMessage: (m) => replies.push(m),
        XMLHttpRequest: FakeXHR, URL,
        fetch: (u) => { fetched.push(u); return Promise.resolve('ok'); },
    };
    win.window = win;
    const ctx = vm.createContext(win);
    vm.runInContext(read('page-inspect-generic.js'), ctx);
    const inner = vm.runInContext('window', ctx);
    const call = (action, payload = {}) => {
        listener({ source: inner, origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: 'r', action, payload } });
        return JSON.parse(JSON.stringify(replies.pop().payload));
    };
    assert.equal(call('INSPECT_GENERIC').requests, null);   // 세기 전엔 없음
    assert.equal(call('REQ_COUNT', { start: true }).counting, true);
    assert.equal(call('INSPECT_GENERIC').requests.count, 0);   // '새 요청 0개'
    vm.runInContext(`const x = new XMLHttpRequest(); x.open('POST', '/keris/pumui/addRow.do?secret=김가온'); x.send('body=비밀');
        fetch('https://klef.use.go.kr/a/b/c.do?q=1');`, ctx);
    const r = call('INSPECT_GENERIC');
    assert.equal(r.requests.count, 2);
    assert.deepEqual(r.requests.list, [{ method: 'POST', path: 'pumui/addRow.do' }, { method: 'GET', path: 'b/c.do' }]);
    assert.doesNotMatch(JSON.stringify(r), /김가온|비밀|secret/);
    assert.equal(fetched.length, 1);   // 요청은 막지 않고 그대로 보냄
    const md = new Function(read('popup-generic.js') + '; return genericMarkdown;')()(r);
    assert.match(md, /새 요청 2개/);
    assert.equal(call('REQ_COUNT', { start: true }).counting, true);
    assert.equal(call('INSPECT_GENERIC').requests.count, 0);   // 다시 시작하면 0부터
    assert.doesNotMatch(read('page-inspect-generic.js'), /\.click\(|dispatchEvent/);
});

test('팝업 틀(12-09 시안 A): 스크립트가 찾는 칸이 모두 있고, 분석 도구는 톱니 칸 안에', () => {
    const html = read('popup.html');
    const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const f of ['popup-work.js', 'popup.js', 'popup-generic.js', 'popup-seteuk.js', 'popup-mock.js', 'popup-shell.js', 'popup-shop.js']) {
        const src = read(f);
        for (const m of src.matchAll(/(?:\$|el|getElementById)\('([A-Za-z][\w-]*)'\)/g)) {
            assert.ok(ids.has(m[1]), `${f} 가 찾는 #${m[1]} 이 popup.html 에 없음`);
        }
    }
    const sheet = html.slice(html.indexOf('id="devSheet"'));
    for (const id of ['btnRunInspect', 'btnInspectEdcoh', 'btnReqCount', 'btnDownloadTemplates', 'stkDiag', 'mockOn']) {
        assert.ok(sheet.includes(`id="${id}"`), `#${id} 는 개발자 도구 칸 안에`);
    }
    for (const p of ['single', 'batch', 'edcoh', 'seteuk', 'edufine', 'shop', 'none']) assert.ok(ids.has(`tab-${p}`), `tab-${p} 칸`);
    assert.match(html, /\[저장\]·\[승인요청\]·\[마감\]은 선생님이 직접/);
    assert.match(html, /<script src="popup-shell\.js"><\/script>/);
    assert.match(read('background.js'), /'popup-shell\.js'/);   // 고치면 스스로 다시 로드
    const shell = read('popup-shell.js');
    assert.match(shell, /http:\/\/127\.0\.0\.1:\$\{DESK_PORT\}\//);   // 옛 폴더 알아보기는 이 PC 로만
    assert.match(shell, /mode: 'no-cors'/);
});

test('🧾 품의에 담기(E1b): 상품 정보만 읽고, 누르기·통신 없음', () => {
    const vm = require('node:vm');
    const src = read('shop-read.js');
    assert.doesNotMatch(src, /\.click\(|dispatchEvent|\bfetch\(|XMLHttpRequest|sendBeacon|innerText|\.value\s*=/, '읽기만');
    const run = (scripts, metas = {}, title = '') => {
        const doc = {
            title,
            querySelectorAll: (q) => (q.includes('ld+json') ? scripts.map((t) => ({ textContent: t })) : []),
            querySelector: (q) => { const k = Object.keys(metas).find((n) => q.includes(`"${n}"`)); return k ? { content: metas[k] } : null; },
        };
        return JSON.parse(JSON.stringify(vm.runInContext(src, vm.createContext({ document: doc, location: { href: 'https://item.gmarket.co.kr/Item?goodscode=1#rv' }, URL, JSON }))));
    };
    const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization' },
        { '@type': 'Product', name: '비커\n500mL 실험용', model: 'BK-500', offers: { '@type': 'Offer', price: '3,200', shippingDetails: { shippingRate: { value: 3000 } } } }] });
    const a = run(['{깨진', ld]);
    assert.deepEqual([a.ok, a.name, a.spec, a.price, a.ship, a.from], [true, '비커 500mL 실험용', 'BK-500', 3200, 3000, '상품 정보']);
    assert.equal(a.url, 'https://item.gmarket.co.kr/Item?goodscode=1');   // 주소 뒤 # 은 뺌
    const b = run([], { 'og:title': '스포이트 3mL', 'product:price:amount': '500' });
    assert.deepEqual([b.name, b.spec, b.price, b.from], ['스포이트', '3mL', 500, '페이지 태그'], '용량은 규격으로');
    const c = run([], {}, '과학 도감 - 예스24');
    assert.deepEqual([c.name, c.price, c.from], ['과학 도감', 0, '창 제목']);
});

test('🧾 품명 다듬기: 광고 괄호·말은 빼고 용량·개수는 규격으로', () => {
    const vm = require('node:vm');
    const ctx = vm.createContext({ document: { title: '', querySelectorAll: () => [], querySelector: () => null }, location: { href: 'https://x.test/' }, URL, JSON });
    vm.runInContext(read('shop-read.js'), ctx);
    const t = (raw, spec) => JSON.parse(JSON.stringify(ctx.pumuiTidyName(raw, spec)));
    assert.deepEqual(t('[12/10, 단하루 적립5%] [단독혜택] 이니스프리 레티놀 그린티 PDRN 앰플 30mL'), { name: '이니스프리 레티놀 그린티 PDRN 앰플', spec: '30mL' });
    assert.deepEqual(t('★오늘출발★ 3M 포스트잇 76x76mm 10패드'), { name: '3M 포스트잇', spec: '76x76mm, 10패드' });
    assert.deepEqual(t('A4 복사용지 80g 2500매 1박스'), { name: 'A4 복사용지', spec: '80g, 2500매, 1박스' });
    assert.deepEqual(t('비커 500mL', 'BK-500'), { name: '비커 500mL', spec: 'BK-500' }, '규격이 이미 있으면 품명 그대로');
    assert.deepEqual(t('(주)과학사 스포이트'), { name: '(주)과학사 스포이트', spec: '' }, '광고 아닌 괄호는 남김');
});

test('🧾 Alt+클릭 담기: Alt 만 눌렀을 때, 상품 페이지에서만', () => {
    const vm = require('node:vm');
    const src = read('shop-click.js');
    assert.doesNotMatch(src, /\bfetch\(|XMLHttpRequest|sendBeacon|\.click\(|dispatchEvent|cart|basket/i, '누르기·통신·장바구니 읽기 없음');
    const run = (href, ev, stored = {}) => {
        let handler; const sent = []; const toasts = [];
        const el = () => ({ style: {}, attachShadow: () => ({ appendChild() {} }), remove() {} });
        const document = { addEventListener: (k, f, cap) => { if (k === 'click' && cap) handler = f; }, createElement: el,
            documentElement: { appendChild: (h) => toasts.push(h) }, querySelector: () => null };
        const chrome = { storage: { local: { get: async () => stored }, onChanged: { addListener() {} } },
            runtime: { sendMessage: async (m) => { sent.push(m); return { ok: true, count: 1, total: 3200 }; } } };
        const ctx = vm.createContext({ window: {}, document, location: { href }, chrome, setTimeout: () => 0, Date, Number, String,
            pumuiShopRead: () => ({ ok: true, name: '비커', spec: '500mL', price: 3200, ship: 0, url: href }) });
        vm.runInContext(src, ctx);
        const e = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, button: 0, isTrusted: true, ...ev,
            stopped: false, preventDefault() { this.stopped = true; }, stopImmediatePropagation() {} };
        handler(e);
        return { e, sent, toasts };
    };
    const item = 'https://item.gmarket.co.kr/Item?goodscode=1';
    const plain = run(item, {});
    assert.equal(plain.e.stopped, false, '그냥 클릭은 평소대로');
    assert.equal(plain.sent.length, 0);
    assert.equal(run(item, { altKey: true, shiftKey: true }).sent.length, 0, 'Alt+Shift 는 아님');
    assert.equal(run(item, { altKey: true, isTrusted: false }).sent.length, 0, '페이지가 만든 클릭은 무시');
    const ok = run(item, { altKey: true });
    assert.equal(ok.e.stopped, true, 'Alt+클릭은 쇼핑몰 동작 막음');
    assert.equal(ok.sent[0].type, 'DESK_PUMUI_CLICK');
    assert.deepEqual(Object.keys(ok.sent[0].item).sort(), ['name', 'price', 'qty', 'ship', 'spec', 'url']);
    const list = run('https://browse.gmarket.co.kr/search?keyword=비커', { altKey: true });
    assert.equal(list.sent.length, 0, '검색 목록에선 안내만');
    assert.equal(list.toasts.length, 1);
});

test('🧾 Alt+클릭 담기: 쇼핑몰 탭에서 온 것만, 끄면 안 받음', async () => {
    const item = { name: '비커', qty: 1, price: 3200, ship: 0, url: 'https://item.gmarket.co.kr/Item?goodscode=1' };
    const b = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    const r = await b.send({ type: 'DESK_PUMUI_CLICK', item }, { tab: { id: 3, url: 'https://item.gmarket.co.kr/Item?goodscode=1' } });
    assert.equal(r.ok, true);
    assert.equal(b.posts[0].url, 'http://127.0.0.1:8770/capture/item');
    const late = (p) => Promise.race([p, new Promise((res) => setTimeout(() => res('없음'), 50))]);
    for (const url of ['https://evil.example/', 'http://item.gmarket.co.kr/Item', 'https://www.coupang.com/vp/products/1', 'https://neis.go.kr/']) {
        const x = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
        await late(x.send({ type: 'DESK_PUMUI_CLICK', item }, { tab: { id: 3, url } }));
        assert.equal(x.posts.length, 0, `${url} 에선 안 받음`);
    }
    const off = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    off.store.altClickPumui = false;
    const r3 = await late(off.send({ type: 'DESK_PUMUI_CLICK', item }, { tab: { id: 3, url: item.url } }));
    assert.equal(off.posts.length, 0, '꺼 두면 안 보냄');
    assert.notEqual(r3?.ok, true);
    assert.match(read('popup.html'), /id="chkAltClick"/);
    assert.match(read('background.js'), /'shop-click\.js'/);
});

test('🧾 품의에 담기: 팝업에서만 데스크(/capture/item)로, 페이지 스크립트는 못 보냄', async () => {
    const b = loadBackground({ base: 'http://127.0.0.1:8770', key: 'K1' });
    const item = { name: '비커', qty: 2, price: 3200, ship: 0, url: 'https://item.gmarket.co.kr/Item?goodscode=1', extra: '배송지' };
    assert.equal(await Promise.race([b.send({ type: 'DESK_PUMUI_ADD', item }), new Promise((r) => setTimeout(() => r('없음'), 50))]), '없음', '탭(페이지)에서 온 건 받지 않음');
    const r = await b.send({ type: 'DESK_PUMUI_ADD', item }, {});
    assert.equal(r.ok, true);
    assert.equal(b.posts[0].url, 'http://127.0.0.1:8770/capture/item');
    assert.equal(b.posts[0].opt.headers['X-Desk-Capture-Key'], 'K1');
    assert.doesNotMatch(b.posts[0].opt.body, /배송지/, '정한 칸만 보냄');
    const shop = read('popup-shop.js');
    assert.doesNotMatch(shop, /coupang/, '쿠팡은 학교 구입처가 아니라 뺌');
    assert.match(read('popup.html'), /<script src="popup-shop\.js"><\/script>/);
    assert.match(read('background.js'), /'shop-read\.js'/);
});
