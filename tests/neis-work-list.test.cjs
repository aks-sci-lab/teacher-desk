// 나이스 복무 근무상황 목록: 실제 신청 창에서 확인한 항목만 처음 목록에 두고, 나머지는 신청 창에서 읽어 채움
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const { DEFAULT_WORK, mergeWork, sclfChoices, workNotes } = require(path.join(DIR, 'popup-work.js'));
const KID = [['', '선택'], ['1', '가짜자녀가'], ['2', '가짜자녀나']];
const labels = (l) => l.map((x) => x.label);

// 가짜 신청 창(srv_mymmm00_p00). W04·W08 소분류 이름·코드는 시험용으로 지은 것(실제 나이스 값 아님)
const LCLF = [['W01', '연가'], ['W02', '병가'], ['W04', '특별휴가'], ['W08', '연수']];
const SCLF = [['W0101', '연가'], ['W1101', '연차'], ['W0104', '조퇴'], ['W0201', '병가'], ['W0204', '병지각'], ['W0207', '공무상병지각'],
    ['W0208', '공무상병조퇴'], ['W0401', '육아시간'], ['W0491', '가짜휴가가'], ['W0492', '가짜휴가나'], ['W0801', '교육공무원법제41조연수']];
const items = (l) => l.map(([value, label]) => ({ value, label }));

function fakePopup(kids = 1) {
    const combo = (id, list, onPick) => ({ id, type: 'combobox', visible: true, enabled: true, value: '', list,
        getItems() { return this.list; }, selectItemByValue(v) { this.value = v; onPick?.(v); } });
    const sclf = combo('cmbWorkSittnSclfCd', []);
    const chld = combo('cmbChld', items(KID.slice(0, kids + 1)));
    const lclf = combo('cmbWorkSittnLclfCd', items(LCLF), (v) => { sclf.list = items(SCLF).filter((x) => x.value.startsWith(v)); sclf.value = ''; });
    lclf.selectItemByValue('W01');
    const cmb1 = combo('cmb1', items(SCLF));
    const top = { cmbWorkSittnLclfCd: lclf, cmbWorkSittnSclfCd: sclf, cmbChld: chld };
    const app = { app: { id: 'edu/ga/srv/mym/mm/srv_mymmm00_p00' }, lookup: (id) => top[id] || null,
        getContainer: () => ({ getAllRecursiveChildren: () => [lclf, sclf, cmb1] }) };   // cmb1 은 줄 표 안에 있음
    let onMsg; const out = new Map();
    const win = { cpr: { core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => [app] } } } }, location: { origin: 'https://x.neis.go.kr' },
        addEventListener: (_t, f) => { onMsg = f; }, postMessage: (m) => { out.get(m.requestId)?.(m.payload); }, console, setTimeout, Date, document: {} };
    win.window = win;
    vm.runInContext(fs.readFileSync(path.join(DIR, 'page-bridge.js'), 'utf8'), vm.createContext(win));
    const self = vm.runInContext('window', win);
    let n = 0;
    const call = (action, payload = {}) => new Promise((done) => {
        const requestId = `r${++n}`; out.set(requestId, done);
        onMsg({ source: self, origin: win.location.origin, data: { source: 'NEIS_AUTO_CONTENT', requestId, action, payload } });
    });
    return { call, lclf, sclf, chld };
}

test('처음 목록: 확인한 항목이 있고, 확인 못 한 소분류는 지어내지 않음', () => {
    assert.deepEqual(labels(DEFAULT_WORK.lclf), ['연가', '병가', '공가', '특별휴가', '대체휴무', '결근', '연수', '기타']);
    assert.equal(DEFAULT_WORK.sclf.W02.length, 10);
    for (const n of ['공무상병지각', '공무상병조퇴', '공무상병외출', '공무상반일병가']) assert.ok(labels(DEFAULT_WORK.sclf.W02).includes(n), n);
    assert.deepEqual(Object.keys(DEFAULT_WORK.sclf), ['W01', 'W02', 'W04', 'W08']);
    assert.equal(sclfChoices(DEFAULT_WORK, 'W08').value, 'W0801');
    assert.equal(DEFAULT_WORK.sclf.W04.length, 18);
    assert.deepEqual(sclfChoices(DEFAULT_WORK, 'W04', '육아시간').value, 'W0401');
    assert.deepEqual(sclfChoices(DEFAULT_WORK, 'W03'), { list: [{ value: '', label: '나이스 창에서 고르기' }], value: '' });
});

test('신청 창이 열리면 모든 소분류를 읽어 대분류별로 나눔', async () => {
    const { options } = await fakePopup().call('GET_STATUS');
    const known = mergeWork(DEFAULT_WORK, options);
    assert.equal(known.sclf.W04.length, 18);                      // 확인한 목록은 줄 표의 전체 목록으로 덮지 않음
    const work = mergeWork({ lclf: DEFAULT_WORK.lclf, sclf: {} }, options);
    assert.deepEqual(labels(work.sclf.W04), ['육아시간', '가짜휴가가', '가짜휴가나']);
    assert.deepEqual(labels(work.sclf.W01), ['연가', '조퇴']);   // '연차'(W11)는 신청 창 대분류에 없어 안 넣음
    assert.equal(sclfChoices(work, 'W08').value, 'W0801');        // 하나뿐이면 그것
    assert.equal(sclfChoices(work, 'W04').value, '');             // 여럿이면 먼저 고르게
    assert.equal(sclfChoices(work, 'W04', '가짜휴가나').value, 'W0492');   // 옛 프리셋처럼 글자로 저장된 것
    assert.equal(sclfChoices(work, 'W04', '경조사').value, '');   // 없는 이름이면 첫 항목으로 바뀌지 않음
    assert.equal(mergeWork(work, null), work);                    // 못 읽으면 기억한 것 그대로
});

test('채우기: 똑같은 이름을 고르고, 없거나 여러 개면 고르지 않고 알림', async () => {
    const f = fakePopup();
    const fill = async (lclf, sclf) => (await f.call('FILL_ENTRIES', { entries: [{ lclf, sclf }], autoOpen: false })).warnings.join();
    assert.equal(await fill('병가', '병지각'), '');
    assert.equal(f.sclf.value, 'W0204');
    assert.equal(await fill('W04', 'W0492'), '');
    assert.equal(f.sclf.value, 'W0492');
    assert.equal(await fill('연수', '41조 연수'), '');
    assert.equal(f.sclf.value, 'W0801');
    assert.match(await fill('병가', '공무상'), /여러 개예요\(공무상병지각·공무상병조퇴\)/);
    assert.equal(f.sclf.value, '');
    assert.match(await fill('특별휴가', '없는휴가'), /나이스 목록에 없어요/);
    assert.match(await fill('출장', '연가'), /출장은 근무상황 목록에 없어요/);
    assert.equal(f.lclf.value, 'W04');
    assert.equal(f.sclf.value, '');
});

test('육아시간: 자녀가 한 명이면 고르고, 여럿이면 알리기만(이름은 내보내지 않음), 2시간 넘으면 알림', async () => {
    const entries = [{ lclf: '특별휴가', sclf: '육아시간' }];
    const one = fakePopup(1);
    assert.equal((await one.call('FILL_ENTRIES', { entries, autoOpen: false })).warnings.length, 0);
    assert.equal(one.sclf.value, 'W0401');
    assert.equal(one.chld.value, '1');
    const two = fakePopup(2);
    const r = await two.call('FILL_ENTRIES', { entries, autoOpen: false });
    assert.match(r.warnings.join(), /자녀명은 나이스 창에서/);
    assert.doesNotMatch(JSON.stringify(r), /가짜자녀/);
    assert.equal(two.chld.value, '');
    const t = (sclf, startHour) => workNotes({ sclf, startHour, startMin: '30', endHour: '16', endMin: '30' }).length;
    assert.deepEqual([t('W0401', '14'), t('W0401', '13'), t('모성보호시간', '08'), t('W0101', '08'), t('', '14')], [0, 1, 1, 0, 1]);
});
