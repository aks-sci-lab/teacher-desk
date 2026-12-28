// 나이스 확장 단추 허용 목록(neis-work-auto/click-allow.js): 적힌 것만, 그 단추의 자리만 누르는지. 누르는 코드는 그 파일에만 있는지.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const DIR = path.join(__dirname, '..', 'neis-work-auto');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const C = require(path.join(DIR, 'click-allow.js'));

const WORK = 'edu/ga/srv/mym/mm/srv_mymmm00_m00', APPLY = 'edu/ga/srv/mym/mm/srv_mymmm00_p00', OH = 'edu/sw/his/edc/oh/his_edcoh00_';
const SCORE = 'edu/sw/his/scr/fe/his_scrfe30_m00';

test('지금 쓰는 단추만 허용: 신청·행추가·편제 단계 이동', () => {
    assert.ok(C.isAllowed(WORK, 'btnAply', '신청'));
    assert.ok(C.isAllowed(APPLY, 'btnRowAdd', '행추가'));
    for (const m of ['m03', 'm07']) assert.ok(C.isAllowed(`${OH}${m}`, 'btnAdd', '행추가'), m);
    assert.ok(C.isAllowed(`${OH}m01`, 'btnStep06', '확인 및 승인'));
    assert.deepEqual(Object.keys(C.SCREENS).sort(), [WORK, APPLY, `${OH}m01`, `${OH}m03`, `${OH}m07`].sort());
});

test('목록에 없으면 안 됨: 다른 화면의 같은 단추, 글자가 바뀐 단추, 이름에 저장·마감이 없는 위험한 단추', () => {
    for (const [app, id, text] of [
        [SCORE, 'btnAdd', '행추가'], [WORK, 'btnRowAdd', '행추가'], ['', 'btnAply', '신청'], ['constructor', 'btnAply', '신청'],
        [`${OH}m03`, 'btnAdd', '추가'], [`${OH}m05`, 'btnAdd', '추가'], [`${OH}m03`, 'toString', ''], [APPLY, 'btnRowAdd', '행삭제'],
        ['edu/x', 'btnReg', '일괄등록'], ['edu/x', 'btnCalc', '인정점산출'], ['edu/x', 'btnApply', '현장실습/인정결적용'],
        [SCORE, 'btnBndeFileUpload', '일괄파일업로드'], [SCORE, 'btnSearch', '조회'],
    ]) for (const why of ['fixed', 'template', 'opener']) assert.equal(C.isAllowed(app, id, text, why), false, `${app} ${id} ${text} ${why}`);
});

test('저장·승인요청·마감·제출·삭제·적용·일괄… 은 목록에 잘못 적어도 막음', () => {
    for (const [id, text] of [['btnSave', ''], ['btnDdln', ''], ['btnAllRelmDdln', ''], ['btnWrkAprv', ''], ['btnAprvDmnd', ''], ['btnAdd2', '행추가'], ['btnAtteAdd', ''],
        ['btnX', '저장'], ['btnX', '출결마감'], ['btnX', '승인 요청'], ['btnX', '제출'], ['btnX', '행삭제'], ['btnX', '결재 상신'], ['btnX', ' 추가 '], ['btnX', '적용'], ['btnX', '일괄업로드']]) {
        assert.equal(C.isNever(id, text), true, `${id} ${text}`);
    }
    C.SCREENS['edu/test'] = { btnX: null, btnSave: null };
    try {
        assert.equal(C.isAllowed('edu/test', 'btnX', '저장'), false);
        assert.equal(C.isAllowed('edu/test', 'btnSave', ''), false);
    } finally { delete C.SCREENS['edu/test']; }
});

test('양식 받기: 받는 단추만, 올리기 창은 편제 단계 화면에서만 엶', () => {
    for (const t of ['양식다운로드', '업로드양식', '수강생 양식 내려받기', '엑셀내려받기', '서식 받기']) assert.ok(C.isAllowed('edu/a_m00', 'b', t, 'template'), t);
    for (const t of ['양식업로드', '양식등록', '파일올리기', '양식저장', '다운로드', '']) assert.equal(C.isAllowed('edu/a_m00', 'b', t, 'template'), false, t);
    assert.ok(C.isAllowed('edu/a_p00', 'b', '다운로드', 'template'));
    assert.ok(C.isAllowed(`${OH}m05`, 'btnStuFrmtnFileUpload', '파일올리기', 'opener'));
    assert.equal(C.isAllowed(SCORE, 'b', '파일올리기', 'opener'), false);
});

// ── 가짜 화면: 단추 요소와 나이스 단추(ctrl)를 이어 둠 ──
function page(specs, { rects = false } = {}) {
    const hits = [];
    const apps = new Map();
    const els = [];
    specs.forEach(({ app, id, text, hidden, off }, i) => {
        const at = { left: 10 + i * 100, top: 50, width: 80, height: 24 };
        const c = { id, type: 'button', text, enabled: !off, visible: true, click() { hits.push(`ctrl:${app}:${id}`); } };
        if (rects) c.getActualRect = () => at;
        if (!apps.has(app)) apps.set(app, []);
        apps.get(app).push(c);
        els.push({ innerText: text, offsetParent: hidden ? null : {}, classList: { contains: () => Boolean(off) }, getAttribute: () => `${text}(새 창 열림)`,
            getBoundingClientRect: () => at, dispatchEvent() {}, click() { hits.push(`el:${app}:${id}`); } });
    });
    const inst = [...apps].map(([id, list]) => ({ app: { id }, lookup: (k) => list.find((c) => c.id === k) || null, getContainer: () => ({ getAllRecursiveChildren: () => list }) }));
    const win = { console: { warn() {} }, document: { querySelectorAll: () => els }, cpr: { core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => inst } } } } };
    win.window = win;
    vm.runInContext(read('click-allow.js'), vm.createContext(win));
    return { hits, press: (app, id, o) => win.NeisClick.press(inst.find((a) => a.app.id === app), id, o) };
}

test('그 단추의 자리만: 하나뿐이면 화면 단추, 같은 글자가 다른 화면에도 있으면 그 단추만', () => {
    const one = page([{ app: APPLY, id: 'btnRowAdd', text: '행추가' }]);
    assert.equal(one.press(APPLY, 'btnRowAdd'), true);
    assert.deepEqual(one.hits, [`el:${APPLY}:btnRowAdd`]);

    const two = [{ app: SCORE, id: 'btnOther', text: '행추가' }, { app: APPLY, id: 'btnRowAdd', text: '행추가' }];
    const t = page(two);
    assert.equal(t.press(APPLY, 'btnRowAdd'), true);
    assert.deepEqual(t.hits, [`ctrl:${APPLY}:btnRowAdd`], '자리를 모르면 나이스의 그 단추 자체로');
    const r = page(two, { rects: true });
    r.press(APPLY, 'btnRowAdd');
    assert.deepEqual(r.hits, [`el:${APPLY}:btnRowAdd`], '자리를 알면 겹치는 화면 단추');

    // 우리 단추는 안 보이고 다른 화면 것만 보일 때(예전에는 그것을 눌렀음)
    const h = page([{ app: SCORE, id: 'btnOther', text: '행추가' }, { app: APPLY, id: 'btnRowAdd', text: '행추가', hidden: true }]);
    h.press(APPLY, 'btnRowAdd');
    assert.deepEqual(h.hits, [`ctrl:${APPLY}:btnRowAdd`]);
});

test('못 찾거나 꺼져 있거나 허용 안 된 단추는 아무것도 안 누름', () => {
    const p = page([{ app: SCORE, id: 'btnSave', text: '저장' }, { app: SCORE, id: 'btnAdd', text: '행추가' }, { app: APPLY, id: 'btnRowAdd', text: '행추가', off: true }]);
    assert.equal(p.press(SCORE, 'btnSave'), false);
    assert.equal(p.press(SCORE, 'btnAdd'), false);
    assert.equal(p.press(APPLY, 'btnRowAdd'), false, '꺼진 단추');
    assert.equal(p.press(APPLY, 'btnNone'), false, '화면에 같은 글자가 있어도 그 단추가 없으면');
    assert.equal(p.press(WORK, 'btnAply'), false, '화면이 안 열림');
    assert.deepEqual(p.hits, []);
});

test('코드 지킴이: 누르는 코드는 click-allow.js 에만, 먼저 불러옴', () => {
    const src = read('page-bridge.js');
    assert.doesNotMatch(src, /\.click\(|MouseEvent|PointerEvent/, 'page-bridge.js 는 직접 누르지 않음');
    for (const m of src.matchAll(/press\((\w+), '(\w+)'/g)) {
        assert.ok(Object.values(C.SCREENS).some((l) => m[2] in l), `${m[2]} 이 허용 목록에 있어야 함`);
    }
    for (const f of ['content.js', 'popup-mock.js', 'background.js', 'manifest.json']) {
        const s = read(f);
        assert.ok(s.indexOf('click-allow.js') > 0 && s.indexOf('click-allow.js') < s.indexOf('page-bridge.js', s.indexOf('click-allow.js')), `${f} 에서 page-bridge.js 앞에`);
    }
});
