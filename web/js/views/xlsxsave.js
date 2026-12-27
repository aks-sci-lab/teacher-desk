// 📊 엑셀 편집기 — 저장 기준 다시 잡기 (12-11 검토 X0a)
// 화면은 '마지막으로 저장한 파일'과 비교한 차이만 보내고, 서버는 그 파일 지문(sha)이 디스크와 같을 때만 고쳐 씀.
// 전에는 늘 '처음 연 상태'와 비교해서, 바로 저장한 뒤 값을 원래대로 되돌려 저장하면 '차이 없음'으로 보고 파일은 안 바뀌었음.
import { el, modal, guarded } from '../ui.js';
import { snapshotOrig } from './xlsxcalc.js';

export function rebaseAfterSave(ed, res) {
    ed.origSnap = snapshotOrig(ed.sheets);
    ed.baseSha = res.sha || '';
    // 다음 저장의 바탕은 방금 저장한 파일: 업무 폴더 파일(바로 저장·_고침 사본) 또는 만든 문서
    if (res.where === 'folder' && res.path) { ed.source = 'folder'; ed.src.path = res.path; }
    else if (res.where === 'output' && res.output) { ed.source = 'output'; ed.src.output = res.output; ed.tmpId = ''; }
}

// '저장하지 않은 고침' 표시: 되돌리기 기록마다 번호를 붙이고, 저장한(연) 때의 맨 위 번호와 견줌.
// 되돌리기·다시 하기로 그 자리에 오면 고친 것이 없는 상태. 기록이 넘쳐 버린 것은 undoBase 로 이어짐.
const topNo = ed => ed.undoStack.at(-1)?.no ?? ed.undoBase ?? 0;
export function stampUndo(ed) { ed.undoStack.at(-1).no = ed.undoSeq = (ed.undoSeq || 0) + 1; }
export function isUnsaved(ed) { return !!ed.otherEdits || topNo(ed) !== ed.savedNo; }
export function markSaved(ed, text) {
    if (!ed.undoStack.length) ed.undoBase = ed.undoSeq = (ed.undoSeq || 0) + 1;   // 기록을 비웠으면 여기가 새 바닥
    ed.savedNo = topNo(ed); ed.otherEdits = false; ed.savedText = text; ed.savedTouched = ed.valuesTouched;
    ed.setState(text, false);
}

// locked: 엑셀 프로그램이 잡고 있어 못 쓴 것 → 고친 것을 버리는 단추 없이 [다시 저장]·[사본으로 저장]만 (12-28)
export function askOnConflict(ed, message, locked = false) {
    return new Promise(resolve => {
        const again = copy => { ed.asCopy = copy; return ed.save(); };
        if (locked) {
            const { close: shut } = modal({
                title: '엑셀에서 이 파일이 열려 있어요', onClose: () => resolve(false),
                body: el('p', { style: 'padding: 12px 22px 16px; margin: 0' }, '엑셀 프로그램에서 이 파일을 닫고 [다시 저장]을 눌러 주세요. 고친 내용은 이 화면에 그대로 있어요.'),
                foot: [
                    el('button.btn.small', { type: 'button', onclick: () => { resolve(again(true)); shut(); } }, '사본으로 저장'),
                    el('button.btn.small.primary', { type: 'button', onclick: () => { resolve(again(false)); shut(); } }, '다시 저장'),
                ],
            });
            return;
        }
        const { close } = modal({
            title: '그 사이 파일이 바뀌었어요',
            body: el('p', { style: 'padding: 12px 22px 16px; margin: 0' }, message || '다른 곳에서 이 파일을 고쳤어요.'),
            foot: [
                el('button.btn.small', { type: 'button', onclick: () => { close(); resolve(false); } }, '그만두기'),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => { close(); await ed.load(); resolve(false); }) }, '다시 열기 (내 고침 버림)'),
                el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => { close(); ed.asCopy = true; resolve(await ed.save()); }) }, '사본으로 저장'),
            ],
        });
    });
}
