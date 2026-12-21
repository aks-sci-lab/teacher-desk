// 표의 줄·칸 지우기 (2026-12-11 선생님 "셀 삭제도 만들어줘", 한글 Alt+Delete '줄/칸 지우기'와 같게)
// - 지금 칸(합친 칸이면 그 칸이 걸친 줄·칸 모두) 또는 칸 블록(F5·끌기)이 걸친 줄·칸을 한꺼번에 지움.
// - 합친 칸이 있는 표도 됨: 지운 뒤 줄마다 너비 합이 같은지 재서, 표 모양이 틀어지면 오류 → Editor.change 가 되돌림.
//   E1(12-14): 화면 너비만이 아니라 파일에 적힌 칸 너비로도 잼 (tablecheck.js — 화면은 멀쩡한데 파일만 틀어지는 일이 있었음).
// - 줄(칸)을 모두 지우려 하면 막고 '표 지우기'를 권함. 표 지우기는 표를 통째로 없앰.
// 여기 함수들은 DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서 시험함 (tests/hwp_rowcol.test.mjs). 돌려주는 값은 지운 뒤 커서 자리.
import { tableCells, tableApi, cellPath } from './cellblock.js';
import { fileEven } from './tablecheck.js';

function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}
export const SHAPE_ERR = '이 표는 지우면 모양이 틀어져서 지우지 않았어요. 한글 프로그램에서 지워 주세요.';

export function gridSize(cells) {
    return { rows: Math.max(0, ...cells.map(k => k.row + k.rowSpan)), cols: Math.max(0, ...cells.map(k => k.col + k.colSpan)) };
}

// 줄마다 너비 합이 같은지 (합친 칸은 걸친 줄마다 셈). 2px 까지는 반올림 차이로 봄
export function sane(cells) {
    const { rows } = gridSize(cells);
    const sum = new Array(rows).fill(0);
    for (const k of cells) for (let r = k.row; r < k.row + k.rowSpan; r++) sum[r] += k.boxes[0]?.w || 0;
    return !sum.length || Math.max(...sum) - Math.min(...sum) <= 2;
}

// 지운 뒤 커서: (r, c) 를 덮는 칸 첫 글자 앞 (없으면 첫 칸)
function caretAt(doc, table, r, c) {
    const t = tableApi(doc, table), { sec, pp } = t.r;
    const cells = tableCells(doc, table);
    const k = cells.find(x => r >= x.row && r < x.row + x.rowSpan && c >= x.col && c < x.col + x.colSpan)
        || cells.slice().sort((p, q) => p.row - q.row || p.col - q.col)[0];
    return { sec, para: pp, off: 0, cell: { pp, path: cellPath(t.r, k.cellIdx) } };
}

// 몇 줄·몇 칸을 지우게 되는지 (팝업 글자·흐리게 하기용)
export function counts(doc, b) {
    const { rows, cols } = gridSize(tableCells(doc, b.table));
    const nr = b.r2 - b.r1 + 1, nc = b.c2 - b.c1 + 1;
    return { rows, cols, nr, nc, allRows: nr >= rows, allCols: nc >= cols };
}

function remove(doc, b, axis) {
    const t = tableApi(doc, b.table), { sec, pp, ctrl } = t.r;
    const before = tableCells(doc, b.table);
    const size = gridSize(before);
    const [lo, hi, total] = axis === 'row' ? [b.r1, b.r2, size.rows] : [b.c1, b.c2, size.cols];
    if (hi - lo + 1 >= total) throw new Error(axis === 'row' ? '표의 줄을 모두 지울 수는 없어요. 표를 없애려면 [표 지우기]를 누르세요.' : '표의 칸을 모두 지울 수는 없어요. 표를 없애려면 [표 지우기]를 누르세요.');
    const wasSane = sane(before), wasEven = !t.nested && fileEven(doc, sec, pp, ctrl);   // 파일 너비 검사는 본문 표만 (표 속 표는 화면 너비로)
    for (let i = hi; i >= lo; i--) check(axis === 'row' ? t.delRow(i) : t.delCol(i));
    const after = tableCells(doc, b.table);
    const now = gridSize(after);
    if ((axis === 'row' ? now.rows : now.cols) !== total - (hi - lo + 1)) throw new Error(SHAPE_ERR);
    if ((wasSane && !sane(after)) || (wasEven && !fileEven(doc, sec, pp, ctrl))) throw new Error(SHAPE_ERR);
    return axis === 'row' ? caretAt(doc, b.table, Math.min(lo, now.rows - 1), b.c1) : caretAt(doc, b.table, b.r1, Math.min(lo, now.cols - 1));
}
export const deleteRows = (doc, b) => remove(doc, b, 'row');
export const deleteCols = (doc, b) => remove(doc, b, 'col');

// 표를 통째로 지우고 커서는 표가 있던 문단 맨 앞 (표 속 표면 바깥 칸의 그 문단)
export function deleteTable(doc, b) {
    const t = tableApi(doc, b.table), { sec, pp, path } = t.r;
    check(t.delTable());
    return path ? { sec, para: pp, off: 0, cell: { pp, path: path.slice(0, -1) } } : { sec, para: pp, off: 0 };
}

// 지울 줄·칸 자리 (미리 보기 상자용 블록)
export function previewBlock(doc, b, axis) {
    const { rows, cols } = gridSize(tableCells(doc, b.table));
    if (axis === 'row') return { ...b, c1: 0, c2: cols - 1 };
    if (axis === 'col') return { ...b, r1: 0, r2: rows - 1 };
    if (axis === 'table') return { ...b, r1: 0, c1: 0, r2: rows - 1, c2: cols - 1 };
    return b;
}
