// 엑셀 편집기 시트 더하기·지우기·이름 되돌리기, 새로 고침 전 묻기 (12-24 점검: 묻지 않고 자료가 사라지던 고장)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 화면 모듈(ui.js·dialog.js)은 node 에서 못 엶 → 그 두 줄만 빼고 셈 부분을 그대로 씀
const read = f => fs.readFileSync(new URL(`../web/js/views/${f}`, import.meta.url), 'utf8');
const src = read('xlsxsheets.js').replace(/^import .*(ui|dialog)\.js';$/gm, '')
    .replace("'./xlsxcalc.js'", `'${new URL('../web/js/views/xlsxcalc.js', import.meta.url)}'`);
const { sheetsUndo, nextSheetName, nameTaken, hasUnsaved } = await import(`data:text/javascript,${encodeURIComponent(src)}`);

const sheet = (name, v) => ({ name, rows: [[v]] });
const editor = (...sheets) => ({ sheets, active: 0, sel: { r: 0, c: 0 }, selEnd: { r: 0, c: 0 } });
const names = ed => ed.sheets.map(s => s.name).join();

test('지운 시트는 제자리에 내용째 돌아오고, 다시 하면 또 지워짐', () => {
    const ed = editor(sheet('가', '1'), sheet('나', '2'), sheet('다', '3'));
    const back = sheetsUndo(ed, { kind: 'sheets', sheetIdx: 0, op: 'del', i: 0 });
    assert.equal(names(ed), '나,다');
    const redo = sheetsUndo(ed, back);
    assert.equal(names(ed), '가,나,다');
    assert.equal(ed.sheets[0].rows[0][0], '1');
    assert.equal(ed.active, 0);
    sheetsUndo(ed, redo);
    assert.equal(names(ed), '나,다');
});

test('다른 시트를 지워도 보던 시트를 그대로 봄', () => {
    const ed = editor(sheet('가', ''), sheet('나', ''), sheet('다', ''));
    ed.active = 1; ed.sel = { r: 5, c: 2 };
    sheetsUndo(ed, { op: 'del', i: 0 });
    assert.equal(ed.sheets[ed.active].name, '나');
    assert.deepEqual(ed.sel, { r: 5, c: 2 });
    sheetsUndo(ed, { op: 'del', i: 1 });
    assert.equal(ed.sheets[ed.active].name, '나');
    ed.sheets.push(sheet('라', '')); ed.active = 1;
    sheetsUndo(ed, { op: 'del', i: 1 });
    assert.equal(ed.active, 0);
});

test('더하기·이름 바꾸기도 되돌아감', () => {
    const ed = editor(sheet('가', ''));
    const add = sheetsUndo(ed, { op: 'add', i: 1, sheet: sheet('나', '') });
    const name = sheetsUndo(ed, { op: 'name', i: 1, name: '명단' });
    assert.equal(names(ed), '가,명단');
    sheetsUndo(ed, name); assert.equal(names(ed), '가,나');
    sheetsUndo(ed, add); assert.equal(names(ed), '가');
});

test('새 시트 이름은 있는 이름을 건너뜀 (대소문자 안 가림)', () => {
    assert.equal(nextSheetName([sheet('Sheet1')]), 'Sheet2');
    assert.equal(nextSheetName([sheet('Sheet2')]), 'Sheet3');
    assert.equal(nextSheetName([sheet('sheet3'), sheet('명단')]), 'Sheet4');
    assert.equal(nameTaken([sheet('명단'), sheet('A')], 'a'), true);
    assert.equal(nameTaken([sheet('명단'), sheet('A')], 'a', 1), false);
});

test('새로 고침 전 묻기: 저장 안 한 고침과 아직 칸에 안 넣은 글', () => {
    const fxInp = { value: '1' };
    globalThis.document = { activeElement: null };
    const ed = { ...editor(sheet('가', '1')), loaded: true, fxInp, editText(r, c) { return this.sheets[this.active].rows[r][c]; } };
    assert.equal(hasUnsaved(ed), false);
    assert.equal(hasUnsaved({ ...ed, dirty: true }), true);
    assert.equal(hasUnsaved({ ...ed, editing: true, editPos: { r: 0, c: 0 }, editInp: { value: '1' } }), false);
    assert.equal(hasUnsaved({ ...ed, editing: true, editPos: { r: 0, c: 0 }, editInp: { value: '12' } }), true);
    document.activeElement = fxInp;
    assert.equal(hasUnsaved(ed), false);
    fxInp.value = '=1+1';
    assert.equal(hasUnsaved(ed), true);
    delete globalThis.document;
});

test('편집기가 새로 고침 지키기를 켜고, 시트 바꾸기는 되돌리기 기록에 이어져 있음', () => {
    assert.match(read('xlsxedit.js'), /^guardUnload\(editors\);/m);
    assert.match(read('xlsxkeys.js'), /sheets: sheetsUndo/);
});

test('칸 글자 색: 안쪽 글이 색을 따로 정하지 않아 서식 색을 물려받음', () => {
    const css = fs.readFileSync(new URL('../web/css/xlsxedit.css', import.meta.url), 'utf8');
    const rule = sel => css.split(`\n${sel} {`)[1].split('}')[0];
    assert.doesNotMatch(rule('.xlsx-cell-txt'), /\n\s*color:/);
    assert.match(rule('.xlsx-cell'), /\n\s*color: var\(--ink\)/);
});
