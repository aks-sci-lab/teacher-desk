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

export function askOnConflict(ed, message) {
    return new Promise(resolve => {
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
