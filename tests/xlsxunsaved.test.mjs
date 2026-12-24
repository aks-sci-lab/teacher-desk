// 엑셀 편집기 '저장하지 않은 고침' 표시 — 다 되돌리면 사라지고, 저장한 뒤 되돌리면 다시 생김 (12-24 점검 D2)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// xlsxsave.js 는 화면 모듈(ui.js)을 불러와 node 에서 바로 못 엶 → 표시 셈 부분만 떼어 봄
const src = fs.readFileSync(new URL('../web/js/views/xlsxsave.js', import.meta.url), 'utf8');
const part = src.slice(src.indexOf('const topNo'), src.indexOf('export function askOnConflict'));
const { stampUndo, isUnsaved, markSaved } = await import(`data:text/javascript,${encodeURIComponent(part)}`);

const editor = () => {
    const ed = { undoStack: [], redoStack: [], setState() {} };
    ed.edit = () => { ed.undoStack.push({}); ed.redoStack.length = 0; stampUndo(ed); if (ed.undoStack.length > 3) ed.undoBase = ed.undoStack.shift().no; };
    ed.undo = () => ed.redoStack.push(ed.undoStack.pop());
    ed.redo = () => ed.undoStack.push(ed.redoStack.pop());
    markSaved(ed, '고친 것 없음');
    return ed;
};

test('되돌리면 깨끗, 다시 하면 고침', () => {
    const ed = editor();
    assert.equal(isUnsaved(ed), false);
    ed.edit(); ed.edit(); assert.equal(isUnsaved(ed), true);
    ed.undo(); assert.equal(isUnsaved(ed), true);
    ed.undo(); assert.equal(isUnsaved(ed), false);
    ed.redo(); assert.equal(isUnsaved(ed), true);
});

test('저장한 뒤 되돌리면 고침, 다시 하면 깨끗. 되돌린 뒤 딴 것을 고치면 고침', () => {
    const ed = editor();
    ed.edit(); markSaved(ed, '저장됨');
    ed.undo(); assert.equal(isUnsaved(ed), true);
    ed.redo(); assert.equal(isUnsaved(ed), false);
    ed.undo(); ed.edit(); assert.equal(isUnsaved(ed), true);
});

test('기록이 넘쳐 처음으로 못 돌아가면 고침이 남고, 되돌리기에 안 남는 고침도 남음', () => {
    const ed = editor();
    for (let i = 0; i < 5; i++) ed.edit();
    while (ed.undoStack.length) ed.undo();
    assert.equal(isUnsaved(ed), true);
    markSaved(ed, '저장됨'); assert.equal(isUnsaved(ed), false);
    ed.otherEdits = true; ed.edit(); ed.undo();
    assert.equal(isUnsaved(ed), true);
});
