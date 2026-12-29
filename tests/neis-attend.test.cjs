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

function fakePage({ rows = [], open = true, extra = [], texts = [] } = {}) {
  const cols = SHAPE.known.datasets.dsListCurrHrAtteStu;
  const ds = { id: 'dsListCurrHrAtteStu', getRowCount: () => rows.length, getColumnNames: () => cols, getValue: (r, c) => rows[r][c] ?? '',
    setValue() { throw new Error('값을 바꾸면 안 됨'); } };
  const btn = { id: 'btnSave', type: 'button', text: '저장', click() { throw new Error('누르면 안 됨'); } };
  const ctrls = { grd1: { dataSet: ds }, btnSave: btn };
  const inst = { app: { id: APP }, lookup: (id) => ctrls[id], getAllDataControls: () => [ds, ...extra],
    getContainer: () => ({ getAllRecursiveChildren: () => [btn, ...texts.map((text) => ({ type: 'output', text }))] }) };
  let listener, reply;
  const win = { location: { origin: 'https://sen.neis.go.kr' }, addEventListener: (_t, f) => { listener = f; }, postMessage: (m) => { reply = m; },
    cpr: { core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => (open ? [inst] : []) } } } } };
  win.window = win;
  const ctx = vm.createContext(win);
  vm.runInContext(read('page-attend.js'), ctx);
  listener({ source: vm.runInContext('window', ctx), origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId: 'a', action: 'ATTEND_DIAGNOSE' } });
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
  assert.equal(await ask('없는 요청'), 1);
});

test('확장이 쓰는 출결 화면 이름은 모두 실제 기록(known)에 있고, 가짜 코드는 확장에 없음', () => {
  const known = new Set([APP, ...Object.values(SHAPE.known.datasets).flat(), ...Object.keys(SHAPE.known.datasets), ...Object.keys(SHAPE.known.grids), ...SHAPE.known.controls]);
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
  let tick, listener, pairs = [];
  const win = {
    location: { protocol: 'https:', hostname: 'sen.neis.go.kr', href: 'https://sen.neis.go.kr/x', origin: 'https://sen.neis.go.kr' },
    addEventListener: (_t, f) => { listener = f; }, setTimeout: () => 0, clearTimeout() {}, setInterval: (f) => { tick = f; return 0; }, URL,
    document: { getElementById: () => true, hidden: false, title: '나이스' },
    chrome: { runtime: { getURL: (f) => f, onMessage: { addListener() {} }, sendMessage: async (m) => { sends.push(m); return { ok: true }; } },
      storage: { local: { get: async (k) => ({ [k]: store[k] }), set: async (o) => Object.assign(store, o) }, onChanged: { addListener() {} } } },
  };
  win.postMessage = (m) => { // 페이지 쪽 답 흉내
    const payload = m.action === 'SCREEN_SIGNATURE' ? { ok: true, cpr: true, keys: [APP] }
      : m.action === 'ATTEND_DIAGNOSE' ? { ok: true, pairs, legends: { texts: [], lists: [] } } : { ok: true };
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
  store.autoRecord = false;
});
