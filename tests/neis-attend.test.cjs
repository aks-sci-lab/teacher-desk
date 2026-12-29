// 교과교시별 출결 읽기 진단(neis-work-auto/page-attend.js·popup-attend.js·content.js) 시험 — 가짜 화면·가짜 이름만.
// 지킬 것: 읽기만(누르기·값 바꾸기 없음), 이름·사유 글은 나가지 않음, 코드 → 글자 짝은 새로 보일 때만 남김.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const MOCK = path.join(__dirname, '..', 'web', 'neis-mock');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const APP = 'edu/sw/his/srg/aa/his_srgaa04_m01';
const SHAPE = require(path.join(MOCK, 'neis-shapes.js')).apps[APP];

function fakePage({ rows = [], open = true, extra = [], texts = [], action = 'ATTEND_DIAGNOSE', search = {}, periods = [] } = {}) {
  const cols = SHAPE.known.datasets.dsListCurrHrAtteStu;
  const ds = { id: 'dsListCurrHrAtteStu', getRowCount: () => rows.length, getColumnNames: () => cols, getValue: (r, c) => rows[r][c] ?? '',
    setValue() { throw new Error('값을 바꾸면 안 됨'); } };
  const btn = { id: 'btnSave', type: 'button', text: '저장', click() { throw new Error('누르면 안 됨'); } };
  const list = { getRowCount: () => periods.length, getValue: (r, c) => periods[r][c] ?? '' };
  const ctrls = { grd1: { dataSet: ds }, btnSave: btn, dmSearch: { getValue: (k) => search[k] ?? '' }, dsListChrgeTcrPir: list };
  const inst = { app: { id: APP }, lookup: (id) => ctrls[id], getAllDataControls: () => [ds, ...extra],
    getContainer: () => ({ getAllRecursiveChildren: () => [btn, ...texts.map((text) => ({ type: 'output', text }))] }) };
  let listener, reply;
  const win = { location: { origin: 'https://sen.neis.go.kr' }, addEventListener: (_t, f) => { listener = f; }, postMessage: (m) => { reply = m; },
    cpr: { core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => (open ? [inst] : []) } } } } };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('page-attend.js'), ctx);
  listener({ source: vm.runInContext('window', ctx), origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: 'a', action } });
  return JSON.parse(JSON.stringify(reply.payload));
}
const row = (stuFlnm, code = '', text = '', more = {}) => ({ grd: '1', clsNm: '1', clsNo: '3', stuFlnm, stuInvlNo: 'S1', chulScCd: code, atteScNm: text, atteScCd: code && `S${code}`, atteDdlnYn: 'N', ...more });

test('적혀 있는 코드 → 글자 짝만 모으고, 이름·번호·사유 글은 내보내지 않음', () => {
  const r = fakePage({
    rows: [row('김가온'), row('이하늘', 'M1', '모의결석', { dayAtteRmkCn: '비밀 사유', atteRmkCn: '비밀 비고' }), row('박다온', 'M1', '모의결석'), row('최보람', 'M2', '모의지각'),
      row('정새봄', '', '', { dayAtteRmkCn: '비밀 사유' })],
    texts: ['M1:모의결석 M2:모의지각', '이하늘 결석 3회', '20261228 결석'],
    extra: [
      { id: 'dsAtteScCd', getRowCount: () => 1, getColumnNames: () => ['cd', 'cdNm'], getValue: (_r, c) => ({ cd: 'M3', cdNm: '모의조퇴' })[c] },
      { id: 'dsAtteStu', getRowCount: () => 1, getColumnNames: () => ['stuFlnm', 'cdNm'], getValue: () => '다른학생 결석' },
    ],
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pairs, [{ code: 'M1', text: '모의결석', atteScCd: 'SM1', rows: 2 }, { code: 'M2', text: '모의지각', atteScCd: 'SM2', rows: 1 }]);
  assert.deepEqual(r.legends.texts, ['M1:모의결석 M2:모의지각'], '이름이나 긴 숫자가 든 글은 버림');
  assert.deepEqual(r.legends.lists, [{ id: 'dsAtteScCd', rows: [{ cd: 'M3', cdNm: '모의조퇴' }] }], '사람 칸이 있는 표는 안 봄');
  assert.deepEqual([r.rowCount, r.remarkRows, r.dayReasonRows, r.dayReasonWithCode], [5, 1, 2, 1]);
  assert.deepEqual(r.missingCols, []);
  assert.doesNotMatch(JSON.stringify(r), /김가온|이하늘|박다온|최보람|정새봄|다른학생|비밀|S1"/);
  const text = new Function(`${read('popup-attend.js')}; return attendDiagText;`)()(r);
  assert.match(text, /'M1' → 모의결석/);
  assert.match(text, /일출결사유 있는 줄 2, 그중 출석상태도 있는 줄 1/);
});

test('화면이 없거나 조회 전이면 까닭을 말하고, 적힌 출결이 없으면 짝을 지어내지 않음', () => {
  assert.match(fakePage({ open: false }).error, /열려 있지 않아요/);
  assert.match(fakePage().error, /\[조회\]/);
  const r = fakePage({ rows: [row('김가온')] });
  assert.deepEqual(r.pairs, []);
  assert.match(new Function(`${read('popup-attend.js')}; return attendDiagText;`)()(r), /출석상태가 적힌 학생이 없어요/);
});

test('읽기만: 누르기·값 바꾸기·통신 코드가 없음', () => {
  assert.doesNotMatch(read('page-attend.js'), /\.click\(|dispatchEvent|\.setValue\(|\bfetch\(|XMLHttpRequest|NeisClick/);
});

test('page-bridge.js 는 출결 진단 요청에 끼어들지 않음(먼저 답하면 진단이 묻힘)', async () => {
  let listener, replies = 0;
  const win = { location: { origin: 'https://sen.neis.go.kr' }, addEventListener: (t, f) => { if (t === 'message') listener = f; }, postMessage: () => { replies++; } };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('page-bridge.js'), ctx);
  const ask = async (action) => { replies = 0; await listener({ source: vm.runInContext('window', ctx), origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: 'a', action } }); return replies; };
  assert.equal(await ask('ATTEND_DIAGNOSE'), 0);
  assert.equal(await ask('ATTEND_ROWS'), 0);
  assert.equal(await ask('없는 요청'), 1);
});

test('확장이 쓰는 출결 화면 이름은 모두 실제 기록(known)에 있고, 가짜 코드는 확장에 없음', () => {
  const known = new Set([APP, ...Object.values(SHAPE.known.datasets).flat(), ...Object.keys(SHAPE.known.datasets), ...Object.keys(SHAPE.known.datamaps), ...Object.keys(SHAPE.known.grids), ...SHAPE.known.controls]);
  const src = read('page-attend.js');
  const names = [...src.matchAll(/const (?:APP_ID|GRID_ID|COL_\w+|SAVE_SUB) = '([^']+)'/g), ...src.matchAll(/lookup\?\.\('([^']+)'\)/g),
    ...src.match(/NEED_COLS = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length > 15);
  assert.deepEqual(names.filter((n) => !known.has(n)), []);
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(read(f), /모의결석|모의지각|'M1'/, f);
});

test('화면 기록이 켜져 있으면 새 짝이 보일 때만 데스크로 남기고, 앞서 본 짝도 이어 둠', async () => {
  const store = { autoRecord: true };
  const sends = [];
  let tick, listener, pairs = [], day = [0, 0];
  const win = {
    location: { protocol: 'https:', hostname: 'sen.neis.go.kr', href: 'https://sen.neis.go.kr/x', origin: 'https://sen.neis.go.kr' },
    addEventListener: (_t, f) => { listener = f; }, setTimeout: () => 0, clearTimeout() {}, setInterval: (f) => { tick = f; return 0; }, URL,
    document: { getElementById: () => true, hidden: false, title: '나이스' },
    chrome: { runtime: { getURL: (f) => f, onMessage: { addListener() {} }, sendMessage: async (m) => { sends.push(m); return { ok: true }; } },
      storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) }, onChanged: { addListener() {} } } },
  };
  win.postMessage = (m) => { // 페이지 쪽 답 흉내
    const payload = m.action === 'SCREEN_SIGNATURE' ? { ok: true, cpr: true, keys: [APP] }
      : m.action === 'ATTEND_DIAGNOSE' ? { ok: true, pairs, legends: { texts: [], lists: [] }, dayReasonRows: day[0], dayReasonWithCode: day[1] } : { ok: true };
    Promise.resolve().then(() => listener({ source: inner, origin: win.location.origin, data: { source: 'NEIS_AUTO_PAGE', requestId: m.requestId, payload } }));
  };
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  const inner = vm.runInContext('window', ctx);
  vm.runInContext(read('verified.js'), ctx);
  vm.runInContext(read('content.js'), ctx);
  const run = async () => { tick(); await new Promise((r) => setTimeout(r, 15)); };
  const codes = () => sends.filter((s) => s.screen === 'attend-codes');
  await run();
  assert.equal(codes().length, 0, '적힌 것이 없으면 안 보냄');
  pairs = [{ code: 'M1', text: '모의결석', atteScCd: 'SM1', rows: 2 }];
  await run();
  pairs = [{ code: 'M2', text: '모의지각', atteScCd: 'SM2', rows: 1 }];
  await run();
  assert.equal(codes().length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(codes()[1].structure.pairs)).map((p) => p.code), ['M1', 'M2']);
  await run(); await run();
  assert.ok(codes().length <= 3, '같은 짝은 되풀이해 보내지 않음');
  const before = codes().length;
  pairs = []; day = [1, 0];
  await run(); await run();
  assert.equal(codes().length, before + 1, "사유만 있고 출석상태가 빈 날도 한 번 남김");
  day = [1, 1];
  await run();
  assert.equal(codes().length, before + 2, '두 숫자가 바뀌면 다시 남김');
  store.autoRecord = false;
});

test('견주기용 읽기: 날짜·교시·반·번호·이름·출석상태만, 사유와 학생개인번호는 안 줌', () => {
  const r = fakePage({ action: 'ATTEND_ROWS', search: { atteYmd: '20261228', pir: '3' }, periods: [{ pir: '3', etbSbjtNm: '과학', atteDdlnNm: '미마감', userNm: '선생님' }],
    rows: [row('김가온', 'M1', '모의결석', { dayAtteRmkCn: '비밀 사유', atteRmkCn: '비밀 비고' })] });
  assert.deepEqual(r, { ok: true, date: '20261228', period: '3', periods: [{ pir: '3', subject: '과학', closed: '미마감' }],
    rows: [{ grade: '1', cls: '1', no: '3', name: '김가온', code: 'M1', text: '모의결석' }] });
  assert.match(fakePage({ action: 'ATTEND_ROWS' }).error, /\[조회\]/);
});

test('견주기 셈: 우리 반만, 번호와 이름이 둘 다 맞을 때만, 뜻은 단정하지 않음', () => {
  const C = require(path.join(DIR, 'attend-core.js'));
  const s = (no, name, code = '', text = '', cls = '1') => ({ grade: '1', cls, no: String(no), name, code, text });
  const d = (no, name, kind = '결석', type = '질병', state = 'out', why = '') => ({ no, name, kind, type, state, why });
  const desk = { grade: 1, cls: 1, rows: [d(1, '김가온'), d(2, '이하늘', '조퇴', '', 'check', '몇 교시인지 몰라요'), d(3, '박다온'), d(4, '최보람')] };
  const r = C.compare(desk, [s(1, '김가온'), s(2, '이하늘', 'M3', '모의조퇴'), s(3, '다른이름'), s(5, '정새봄', 'M1', '모의결석'), s(1, '김가온', 'M1', '모의결석', '2')]);
  assert.deepEqual([r.ours, r.common], [4, '']);
  assert.deepEqual(r.empty.map((x) => x.name), ['김가온'], '다른 반의 같은 번호·이름에 속지 않음');
  assert.deepEqual(r.written, [{ no: 2, name: '이하늘', app: '조퇴', check: '몇 교시인지 몰라요', screen: '모의조퇴(M3)' }]);
  assert.deepEqual(r.lost.map((x) => x.name), ['박다온', '최보람']);
  assert.deepEqual(r.only, [{ no: 5, name: '정새봄', screen: '모의결석(M1)' }]);
  const all = C.compare({ ...desk, rows: [d(1, '김가온')] }, [1, 2, 3, 4, 5].map((n) => s(n, n === 1 ? '김가온' : `학생${n}`, n === 5 ? 'M1' : 'M0')));
  assert.deepEqual([all.common, all.empty.length, all.only.length], ['M0', 1, 1], '절반 넘게 같은 값은 빈칸처럼');
  assert.deepEqual([C.isoDate('20261228'), C.isoDate('2026'), C.num('3교시'), C.num('1학년 1반')], ['2026-12-28', '', 3, null]);
});
