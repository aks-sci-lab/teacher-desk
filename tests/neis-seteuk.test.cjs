// 나이스 세특 넣기(neis-work-auto/seteuk-core.js·page-seteuk.js) 시험 — 가짜 나이스 화면(eXBuilder6 흉내)으로만.
// 가짜 이름 김가온·이하늘·박나래. 실제 나이스에 접속하지 않는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const C = require(path.join(DIR, 'seteuk-core.js'));

const RowState = { UNCHANGED: 0, INSERTED: 1, UPDATED: 2, DELETED: 4, EMPTIED: 8 };

function fakeNeis(rows, { subject = '물리학Ⅰ', setValueThrows = false, finYn = 'N', noDirty = false, cols = null, startState = RowState.UNCHANGED, subs = {} } = {}) {
  const search = { sbjtNm: subject, sbjtCd: 'S1', grd: '2', sem: '1', ayr: '2026', etbClrmCd: 'C3' };
  const data = rows.map((r) => ({ enableYn: 'Y', genDetaAbtSpablMteCnLength: '1500', ...r }));
  const state = data.map(() => startState);
  const clicks = [];
  const ds = {
    id: 'dsGridMain',
    getRowCount: () => data.length,
    getValue: (r, c) => data[r][c],
    setValue: (r, c, v) => { if (setValueThrows) throw new Error('막힘'); data[r][c] = v; if (!noDirty) state[r] = RowState.UPDATED; },
    getRowState: (r) => state[r],
    setRowState: (r, s) => { state[r] = s; },
    getColumnNames: () => cols || ['classNo', 'stuFlnm', 'genDetaAbtSpablMteCn', 'enableYn', 'genDetaAbtSpablMteCnLength', 'totalLength', 'stuInvlNo'],
  };
  const grd = { id: 'grdMain', dataSet: ds, redraw() {}, click() { clicks.push('grd'); } };
  const dm = { getValue: (k) => search[k] };
  const dmChk = { getValue: (k) => (k === 'finYn' ? finYn : '') };
  const btn = (id) => ({ id, type: 'button', click() { clicks.push(id); } });
  const ctrls = { grdMain: grd, dsGridMain: ds, dmSearch: dm, dmCheckTeukDesc: dmChk, btnSave: btn('btnSave'), btnSearch: btn('btnSearch'), btnDelete: btn('btnDelete'), txa1: { type: 'textarea' }, ...subs };
  const inst = { app: { id: 'edu/sw/his/scr/mc/his_scrmc50_m00' }, lookup: (id) => ctrls[id] };

  const listeners = [];
  const replies = [];
  const window = {
    location: { origin: 'https://xxx.neis.go.kr' },
    cpr: { core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => [inst] } } }, data: { tabledata: { RowState } } },
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); },
    postMessage: (msg, origin) => replies.push({ msg, origin }),
  };
  window.window = window;
  window.self = window;
  const ctx = vm.createContext(window);
  vm.runInContext(read('seteuk-core.js'), ctx);
  vm.runInContext(read('page-seteuk.js'), ctx);
  const inner = vm.runInContext('window', ctx); // 가짜 화면 안에서 보이는 window

  let seq = 0;
  function call(action, payload = {}, { origin = window.location.origin } = {}) {
    const requestId = `t${++seq}`;
    const before = replies.length;
    for (const f of listeners) f({ source: inner, origin, data: { source: 'NEIS_AUTO_CONTENT', requestId, action, payload } });
    const got = replies.slice(before).find((x) => x.msg.requestId === requestId);
    if (got) assert.equal(got.origin, window.location.origin, '답은 같은 창으로만');
    return got ? JSON.parse(JSON.stringify(got.msg.payload)) : undefined;
  }
  return { call, data, state, clicks, search };
}

const ROWS = [
  { classNo: '3/1', stuFlnm: '김가온', genDetaAbtSpablMteCn: '' },
  { classNo: '3/2', stuFlnm: '이하늘', genDetaAbtSpablMteCn: '이미 쓴 글' },
  { classNo: '3/3', stuFlnm: '박나래', genDetaAbtSpablMteCn: '' },
  { classNo: '3/4', stuFlnm: '최바다', genDetaAbtSpablMteCn: '', enableYn: 'N' },
];

test('글자 수: 한글 3·영문 1·줄바꿈 2', () => {
  assert.equal(C.neisBytes('가A 1'), 6);
  assert.equal(C.neisBytes('가\n나'), 8);
  assert.equal(C.neisBytes('가\r\n나'), 8);
  assert.equal(C.bytesTwoPerHangul('가A'), 3);
});

test('반/번호 읽기와 엑셀 표 붙여 넣기(칸 안 줄바꿈·머리 줄·네 칸)', () => {
  assert.deepEqual(C.parseClassNo('2학년 3반 12번'), { ban: 3, num: 12, key: '3-12' });
  assert.equal(C.parseClassNo('03-01').key, '3-1');
  assert.equal(C.parseClassNo('김가온'), null);
  const t = '반/번호\t성명\t세특\n3/1\t김가온\t"첫 줄\n둘째 줄 ""인용"""\n3\t2\t이하늘\t글 둘\n엉터리\t줄\n';
  const { rows, problems } = C.parseSeteukTable(t);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].text, '첫 줄\n둘째 줄 "인용"');
  assert.equal(rows[1].classNo, '3/2');
  assert.equal(rows[1].name, '이하늘');
  assert.equal(problems.length, 1);
});

test('맞춰 보기: 반/번호와 이름 둘 다 맞아야, 화면은 그대로', () => {
  const f = fakeNeis(ROWS);
  const inputs = [
    { classNo: '3/1', name: '김가온', text: '새 글' },
    { classNo: '3/2', name: '이하늘', text: '다른 글' },
    { classNo: '3/3', name: '김가온', text: '이름 다름' },
    { classNo: '3/9', name: '박나래', text: '번호 다름' },
    { classNo: '3/7', name: '없는이', text: 'x' },
    { classNo: '3/1', name: '김가온', text: '두 번째' },
    { classNo: '3/4', name: '최바다', text: '막힌 줄' },
    { classNo: '3/3', name: '박나래', text: '가'.repeat(501) },
  ];
  const res = f.call('SETEUK_PLAN', { inputs, byteLimit: 1500 });
  assert.equal(res.ok, true);
  assert.deepEqual(res.plan.map((p) => p.status), ['ok', 'exists', 'namediff', 'numdiff', 'nomatch', 'dup', 'locked', 'tooLong']);
  assert.ok(f.state.every((s) => s === RowState.UNCHANGED), '맞춰 보기는 화면을 바꾸지 않음');
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');
});

test('칸 채우기: 맞는 줄만, 덮어쓰기는 고른 것만, 넣은 뒤 다시 읽어 확인, 단추는 안 누름', () => {
  const f = fakeNeis(ROWS);
  const inputs = [
    { classNo: '3/1', name: '김가온', text: '새 글' },
    { classNo: '3/2', name: '이하늘', text: '다른 글' },
    { classNo: '3/3', name: '김가온', text: '이름 다름' },
  ];
  const p = f.call('SETEUK_PLAN', { inputs });
  const r1 = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r1.filled, 1);
  assert.equal(r1.results[0].verified, true);
  assert.equal(r1.results[0].rowState, 'UPDATED');
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '새 글');
  assert.equal(f.data[1].genDetaAbtSpablMteCn, '이미 쓴 글', '묻지 않고 덮어쓰지 않음');
  assert.equal(f.data[2].genDetaAbtSpablMteCn, '', '이름이 다른 줄은 안 넣음');

  const p2 = f.call('SETEUK_PLAN', { inputs });
  assert.equal(p2.plan[0].status, 'same');
  const r2 = f.call('SETEUK_FILL', { inputs, fingerprint: p2.fingerprint, overwrite: [1] });
  assert.equal(r2.filled, 1);
  assert.equal(f.data[1].genDetaAbtSpablMteCn, '다른 글');
  assert.deepEqual(f.clicks, [], '어떤 단추도 누르지 않음');
});

test('한 명만 먼저, 되돌리기, 화면이 바뀌면 넣지 않음', () => {
  const f = fakeNeis(ROWS);
  const inputs = [{ classNo: '3/1', name: '김가온', text: '하나' }, { classNo: '3/3', name: '박나래', text: '둘' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint, onlyOne: true });
  assert.equal(r.filled, 1);
  assert.equal(f.data[2].genDetaAbtSpablMteCn, '');
  const u = f.call('SETEUK_UNDO');
  assert.equal(u.restored, 1);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');

  const stale = f.call('SETEUK_FILL', { inputs, fingerprint: 'deadbeef' });
  assert.equal(stale.ok, false);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');
});

test('되돌리기는 그사이 선생님이 고친 줄은 건드리지 않음', () => {
  const f = fakeNeis(ROWS);
  const inputs = [{ classNo: '3/1', name: '김가온', text: '하나' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  f.data[0].genDetaAbtSpablMteCn = '선생님이 고침';
  const u = f.call('SETEUK_UNDO');
  assert.equal(u.restored, 0);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '선생님이 고침');
});

test('넣기가 막히면 확인 안 됨으로 알림', () => {
  const f = fakeNeis(ROWS, { setValueThrows: true });
  const inputs = [{ classNo: '3/1', name: '김가온', text: '하나' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r.filled, 0);
  assert.equal(r.results[0].verified, false);
});

test('읽기 진단은 이름·글을 담지 않고 화면을 바꾸지 않음', () => {
  const f = fakeNeis(ROWS);
  const d = f.call('SETEUK_DIAGNOSE');
  assert.equal(d.ok, true);
  assert.equal(d.rowCount, 4);
  assert.equal(d.filledRows, 1);
  assert.deepEqual(d.classNoShape, ['9/9', '9/9', '9/9']);
  assert.equal(d.byteSamples[0].ours, C.neisBytes('이미 쓴 글'));
  const s = JSON.stringify(d);
  for (const secret of ['김가온', '이하늘', '이미 쓴 글']) assert.ok(!s.includes(secret), secret);
  assert.ok(f.state.every((x) => x === RowState.UNCHANGED));
});

test('다른 곳에서 온 메시지·모르는 일은 답하지 않음', () => {
  const f = fakeNeis(ROWS);
  assert.equal(f.call('SETEUK_DIAGNOSE', {}, { origin: 'https://evil.example' }), undefined);
  assert.equal(f.call('GET_STATUS'), undefined, 'page-bridge 몫은 건드리지 않음');
});

test('세특 파일: 단추 누르기·바깥 통신 없음, page-bridge 는 SETEUK_ 를 넘김, postMessage 는 * 아님', () => {
  for (const f of ['page-seteuk.js', 'seteuk-core.js', 'popup-seteuk.js']) {
    const s = read(f);
    assert.doesNotMatch(s, /\.click\(|dispatchEvent|clickEkbButton|clickDomElement/, `${f} 단추 안 누름`);
    assert.doesNotMatch(s, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|chrome\.storage\.local/, `${f} 바깥 통신·오래 남는 저장 없음`);
  }
  assert.match(read('page-bridge.js'), /startsWith\('SETEUK_'\)\) return/);
  for (const f of ['page-bridge.js', 'content.js', 'page-seteuk.js']) {
    assert.doesNotMatch(read(f), /postMessage\([\s\S]{0,200}?'\*'\s*\)/, `${f} postMessage '*'`);
  }
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.web_accessible_resources[0].resources.includes('page-seteuk.js'));
  assert.ok(m.web_accessible_resources[0].resources.includes('seteuk-core.js'));
});

test('마감된 과목은 넣지 않음, 학기가 바뀌면 지문이 달라 넣지 않음', () => {
  const closed = fakeNeis(ROWS, { finYn: 'Y' });
  assert.equal(closed.call('SETEUK_PLAN', { inputs: [{ classNo: '3/1', name: '김가온', text: 'x' }] }).ok, false);
  const f = fakeNeis(ROWS);
  const inputs = [{ classNo: '3/1', name: '김가온', text: '하나' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  f.search.sem = '2';
  assert.equal(f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint }).ok, false);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');
});

test('줄바꿈은 화면 글과 같은 모양(\\r\\n), 탭·이모지는 넣지 않음, 학적변동 표시', () => {
  const rows = ROWS.map((r) => ({ ...r }));
  rows[1].genDetaAbtSpablMteCn = '첫 줄\r\n둘째 줄';
  rows[2].codeNm = '전입학';
  const f = fakeNeis(rows);
  const inputs = [{ classNo: '3/1', name: '김가온', text: '가\n나' }, { classNo: '3/3', name: '박나래', text: '웃음 😀' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  assert.equal(p.plan[1].status, 'badChar');
  assert.equal(p.plan[1].change, '전입학');
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r.filled, 1);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '가\r\n나');
  const p2 = f.call('SETEUK_PLAN', { inputs });
  assert.equal(p2.plan[0].status, 'same', '줄바꿈 모양만 다르면 같은 글');
});

test('쓰기 직전 모양 확인: 열이 없거나 학생개인번호가 겹치면 읽기만', () => {
  const rows = [{ classNo: '3학년 1반 1번', stuFlnm: '김가온', genDetaAbtSpablMteCn: '', stuInvlNo: 'S1' },
    { classNo: '3학년 1반 2번', stuFlnm: '이하늘', genDetaAbtSpablMteCn: '', stuInvlNo: 'S1' }];
  const inputs = [{ classNo: '1/1', name: '김가온', text: '글' }];
  const f = fakeNeis(rows);
  const p = f.call('SETEUK_PLAN', { inputs });
  assert.ok(p.shapeDiffs.length, '맞춰 보기는 되지만 모양 다름을 알림');
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r.ok, false);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');

  const g = fakeNeis([rows[0]], { cols: ['classNo', 'stuFlnm', 'genDetaAbtSpablMteCn'] });
  const p2 = g.call('SETEUK_PLAN', { inputs });
  const r2 = g.call('SETEUK_FILL', { inputs, fingerprint: p2.fingerprint });
  assert.equal(r2.ok, false);
  assert.match(r2.error, /없는 열/);
});

test("나쁜 경우: setValue 해도 '바뀐 줄'이 안 되면 확인 필요", () => {
  const f = fakeNeis([{ classNo: '3학년 1반 1번', stuFlnm: '김가온', genDetaAbtSpablMteCn: '' }], { noDirty: true });
  const inputs = [{ classNo: '1/1', name: '김가온', text: '글' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r.results[0].verified, true);
  assert.equal(r.results[0].stateWarn, true);
});

test('진단은 [저장]이 보내는 것(서버 요청)을 이름·숫자로만 읽음', () => {
  const f = fakeNeis([{ classNo: '3학년 1반 1번', stuFlnm: '김가온', genDetaAbtSpablMteCn: '비밀 글' }]);
  const d = f.call('SETEUK_DIAGNOSE');
  assert.ok(d.saveInfo && Array.isArray(d.saveInfo.submissions));
  assert.doesNotMatch(JSON.stringify(d), /김가온|비밀 글/);
});

test('실제 나이스처럼 조회 직후 줄 상태가 EMPTIED: 넣고 되돌리면 글과 줄 상태가 처음으로', () => {
  const f = fakeNeis(ROWS, { startState: RowState.EMPTIED });
  const inputs = [{ line: 1, classNo: '3/1', name: '김가온', text: '새 글' }];
  const p = f.call('SETEUK_PLAN', { inputs });
  const r = f.call('SETEUK_FILL', { inputs, fingerprint: p.fingerprint });
  assert.equal(r.results[0].rowState, 'UPDATED');
  assert.equal(r.results[0].stateWarn, false);
  assert.equal(f.call('SETEUK_UNDO').restored, 1);
  assert.equal(f.data[0].genDetaAbtSpablMteCn, '');
  assert.equal(f.state[0], RowState.EMPTIED);
});

test('읽기 진단: getAllSubmissions 가 없으면 저장 요청을 이름으로 찾아 어떤 표를 어떻게 보내는지 적음', () => {
  const subSave1 = { id: 'subSave1', getRequestDataCount: () => 1, getRequestData: () => ({ data: { id: 'dsGridMain' }, payloadType: 'modified' }), send() { throw new Error('보내면 안 됨'); } };
  const d = fakeNeis(ROWS, { subs: { subSave1 } }).call('SETEUK_DIAGNOSE');
  assert.deepEqual(d.saveInfo.submissions.map((s) => [s.id, s.requests]), [['subSave1', [{ data: 'dsGridMain', payload: 'modified' }]]]);
  assert.equal(d.rowStateTable.EMPTIED, RowState.EMPTIED);
});
