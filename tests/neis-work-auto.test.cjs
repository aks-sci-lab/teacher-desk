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
    for (const cs of m.content_scripts) {
        assert.deepEqual(cs.matches, ['https://*.neis.go.kr/*']);
        assert.deepEqual(cs.js, ['verified.js', 'content.js']);
    }
    for (const w of m.web_accessible_resources) assert.deepEqual(w.matches, ['https://*.neis.go.kr/*']);
    assert.deepEqual(m.optional_host_permissions, ['http://127.0.0.1/*', 'http://localhost/*']);
    assert.match(read('popup-mock.js'), /\/neis-mock\/\*/);
    for (const f of ['page-bridge.js', 'content.js', 'popup.js', 'verified.js', 'popup-mock.js']) {
        const s = read(f);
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
        chrome: { runtime: { getURL: (f) => f, onMessage: { addListener: (f) => { onMsg = f; } } } },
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
