// 표의 빈 줄 지우기 (2026-12-10 선생님 "병합된 셀 아래 빈 줄이 Backspace 로 안 지워져": 빈 줄은 문단이 아니라 표의 빈 칸 줄이었음)
// 한글처럼 빈 칸에서 Backspace 로는 앞 칸과 못 합치므로, 줄 전체가 비었으면 '이 줄 지울까요?' 를 물어 표의 줄을 지움.
// 엔진 일(DOM 없음)은 emptyRow·deleteRow, 팝업은 ask.

const J = JSON.stringify;
const cellsOf = (doc, sec, pp, ctrl) => JSON.parse(doc.getTableCellBboxes(sec, pp, ctrl, 0));

function cellEmpty(doc, sec, pp, ctrl, cellIdx) {
    const n = doc.getCellParagraphCountByPath(sec, pp, J([{ controlIndex: ctrl, cellIndex: cellIdx, cellParaIndex: 0 }]));
    for (let i = 0; i < n; i++) {
        if (doc.getCellParagraphLengthByPath(sec, pp, J([{ controlIndex: ctrl, cellIndex: cellIdx, cellParaIndex: i }])) > 0) return false;
    }
    return true;
}

// 커서가 든 칸의 줄이 통째로 비었으면 { sec, pp, ctrl, row, col }, 아니면 null
export function emptyRow(doc, pos) {
    if (!pos?.cell || pos.cell.path.length !== 1) return null;
    const { controlIndex: ctrl, cellIndex } = pos.cell.path[0];
    if (pos.off !== 0 || pos.cell.path[0].cellParaIndex !== 0) return null;
    try {
        const cells = cellsOf(doc, pos.sec, pos.cell.pp, ctrl);
        const me = cells.find(c => c.cellIdx === cellIndex);
        if (!me || !cells.some(c => c.row !== me.row)) return null;   // 한 줄짜리 표는 안 지움
        for (const c of cells) {
            if (c.row !== me.row) continue;
            if (c.rowSpan > 1 || !cellEmpty(doc, pos.sec, pos.cell.pp, ctrl, c.cellIdx)) return null;   // 아래로 이어지는 칸·글자가 든 칸이 있으면 안 지움
        }
        return { sec: pos.sec, pp: pos.cell.pp, ctrl, row: me.row, col: me.col };
    } catch { return null; }
}

const widths = cells => cells.map(c => `${c.row},${c.col}:${Math.round(c.w)}`).sort();

// 줄을 지우고 커서를 윗줄 같은 칸 끝으로. 엔진이 열 너비를 틀어 놓으면 오류로 알려 되돌림 (rhwp 0.9.1 은 합친 표에서 틀어진 적이 있음)
export function deleteRow(doc, info) {
    const before = cellsOf(doc, info.sec, info.pp, info.ctrl);
    const r = JSON.parse(doc.deleteTableRow(info.sec, info.pp, info.ctrl, info.row));
    if (r.ok === false) throw new Error(r.error || r.message || '줄을 지우지 못했어요');
    const after = cellsOf(doc, info.sec, info.pp, info.ctrl);
    const keep = widths(before.filter(c => c.row < info.row));
    if (widths(after.filter(c => c.row < info.row)).join() !== keep.join()) throw new Error('이 표는 줄을 지우면 모양이 틀어져서 지우지 않았어요. 한글 프로그램에서 지워 주세요.');
    const up = after.find(c => c.row < info.row && c.row + c.rowSpan > info.row - 1 && c.col <= info.col && c.col + c.colSpan > info.col) || after[0];
    const path = [{ controlIndex: info.ctrl, cellIndex: up.cellIdx, cellParaIndex: 0 }];
    const n = doc.getCellParagraphCountByPath(info.sec, info.pp, J(path));
    path[0].cellParaIndex = n - 1;
    return { sec: info.sec, para: info.pp, off: doc.getCellParagraphLengthByPath(info.sec, info.pp, J(path)), cell: { pp: info.pp, path } };
}

// '이 줄 지울까요?' 작은 팝업 (확인 Enter · 취소 Esc)
export async function ask(ed, onYes) {
    const { el } = await import('../ui.js');   // 엔진 시험(DOM 없음)에서 화면 부품을 안 부르려고 늦게 불러옴
    ed.pane.querySelector('.hwp-dlg')?.remove();
    const close = () => { box.remove(); ed.ime?.focus({ preventScroll: true }); };
    const yes = el('button.btn.small.primary', { type: 'button', onclick: () => { close(); onYes(); } }, '줄 지우기');
    const box = el('div.hwp-dlg', { role: 'dialog', 'aria-label': '표의 줄 지우기' },
        el('h3', '이 줄을 지울까요?'),
        el('div.hwp-dlg-body', '이 줄은 모두 비어 있어요. 표에서 이 줄을 없애요 (Ctrl+Z 로 되돌릴 수 있어요).'),
        el('div.hwp-dlg-row', el('button.btn.small', { type: 'button', onclick: close }, '취소'), yes));
    box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
    ed.wrap.append(box);
    yes.focus();
}
