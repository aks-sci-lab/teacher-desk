// 표 칸 블록 (0.6.117, 선생님 "기존 기능도 최대한 한컴 오피스와 비슷하게" → 1묶음: 한글 F5 셀 블록)
// 블록 = 한 표 안의 격자 사각형 { table: 'sec|표문단|컨트롤', r1, c1, r2, c2 } (끝 포함). 합친 칸이 걸치면 그 칸을 다 덮게 넓힘(한글과 같음).
// 여기 함수들은 DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서 시험함 (tests/hwp_cellblock.test.mjs).

import { dropEmptyRows } from './tablecheck.js';

const J = JSON.stringify;
function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}
const parts = table => table.split('|').map(Number);

// 표의 칸 목록 (쪽마다 나뉜 칸은 칸 번호 하나로, 상자는 쪽별로 boxes 에)
export function tableCells(doc, table) {
    const [a, b, c] = parts(table);
    const raw = JSON.parse(doc.getTableCellBboxes(a, b, c, 0));
    const by = new Map();
    for (const k of raw) {
        const o = by.get(k.cellIdx) || { cellIdx: k.cellIdx, row: k.row, col: k.col, rowSpan: k.rowSpan || 1, colSpan: k.colSpan || 1, boxes: [] };
        o.boxes.push({ page: k.pageIndex ?? 0, x: k.x, y: k.y, w: k.w, h: k.h });
        by.set(k.cellIdx, o);
    }
    return [...by.values()];
}

// 칸 하나의 블록
export function blockOf(doc, table, cellIdx) {
    const k = tableCells(doc, table).find(x => x.cellIdx === cellIdx);
    if (!k) return null;
    return { table, r1: k.row, c1: k.col, r2: k.row + k.rowSpan - 1, c2: k.col + k.colSpan - 1, ar: k.row, ac: k.col };
}

// 합친 칸이 걸치면 다 덮을 때까지 넓힘
export function normalize(cells, b) {
    let { r1, c1, r2, c2 } = b;
    for (let again = true; again;) {
        again = false;
        for (const k of cells) {
            const kr2 = k.row + k.rowSpan - 1, kc2 = k.col + k.colSpan - 1;
            const meets = k.row <= r2 && kr2 >= r1 && k.col <= c2 && kc2 >= c1;
            if (!meets) continue;
            if (k.row < r1) { r1 = k.row; again = true; }
            if (k.col < c1) { c1 = k.col; again = true; }
            if (kr2 > r2) { r2 = kr2; again = true; }
            if (kc2 > c2) { c2 = kc2; again = true; }
        }
    }
    return { ...b, r1, c1, r2, c2 };
}

// 두 칸(앵커·끝)을 잇는 블록
export function span(doc, table, fromIdx, toIdx) {
    const cells = tableCells(doc, table);
    const f = cells.find(x => x.cellIdx === fromIdx), t = cells.find(x => x.cellIdx === toIdx);
    if (!f || !t) return null;
    return normalize(cells, {
        table, ar: f.row, ac: f.col,
        r1: Math.min(f.row, t.row), c1: Math.min(f.col, t.col),
        r2: Math.max(f.row + f.rowSpan - 1, t.row + t.rowSpan - 1), c2: Math.max(f.col + f.colSpan - 1, t.col + t.colSpan - 1),
    });
}

export function inBlock(k, b) {
    return k.row >= b.r1 && k.row + k.rowSpan - 1 <= b.r2 && k.col >= b.c1 && k.col + k.colSpan - 1 <= b.c2;
}
export const cellsIn = (doc, b) => tableCells(doc, b.table).filter(k => inBlock(k, b));
export const count = (doc, b) => cellsIn(doc, b).length;
// 칸 블록을 칸 하나처럼 다루는 자리(글자·문단 모양용): base(지금 칸, 없으면 블록 첫 칸) + cells(블록의 모든 칸).
// core.js applyChar·applyPara 가 cells 가 있으면 칸마다 넣음 — 한컴처럼 블록 전체에 (선생님 12-15 "여러셀을 선택한 경우 Alt+Shift+N … 작동하지 않아")
export function blockSlot(doc, b, base) {
    const [a, p, c] = parts(b.table);
    const cells = cellsIn(doc, b).map(k => ({ kind: 'cell', sec: a, para: p, table: b.table, cellBox: { cellIdx: k.cellIdx }, path: [{ controlIndex: c, cellIndex: k.cellIdx, cellParaIndex: 0 }] }));
    if (!cells.length) return base || null;
    return { ...(base && base.table === b.table && base.kind === 'cell' ? base : cells[0]), cells };
}
export function size(doc, b) {
    const cells = tableCells(doc, b.table);
    return { rows: Math.max(...cells.map(k => k.row + k.rowSpan)), cols: Math.max(...cells.map(k => k.col + k.colSpan)) };
}

// 방향키로 블록 옮기기(extend=false: 칸 하나씩) / 넓히기(extend=true: 앵커는 그대로, 반대쪽 끝이 움직임)
export function moveBlock(doc, b, dr, dc, extend) {
    const cells = tableCells(doc, b.table);
    const { rows, cols } = size(doc, b);
    const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
    if (!extend) {
        const r = clamp((dr > 0 ? b.r2 : b.r1) + dr, rows), c = clamp((dc > 0 ? b.c2 : b.c1) + dc, cols);
        const k = cells.find(x => r >= x.row && r < x.row + x.rowSpan && c >= x.col && c < x.col + x.colSpan);
        return k ? normalize(cells, { table: b.table, ar: k.row, ac: k.col, r1: k.row, c1: k.col, r2: k.row + k.rowSpan - 1, c2: k.col + k.colSpan - 1 }) : b;
    }
    // 앵커 반대쪽 끝을 움직임
    let er = b.ar === b.r1 ? b.r2 : b.r1, ec = b.ac === b.c1 ? b.c2 : b.c1;
    er = clamp(er + dr, rows); ec = clamp(ec + dc, cols);
    return normalize(cells, { ...b, r1: Math.min(b.ar, er), r2: Math.max(b.ar, er), c1: Math.min(b.ac, ec), c2: Math.max(b.ac, ec) });
}
export function whole(doc, b) {
    const { rows, cols } = size(doc, b);
    return { ...b, r1: 0, c1: 0, r2: rows - 1, c2: cols - 1, ar: 0, ac: 0 };
}

// ---- 블록에 하는 일 (모두 Editor.change 안에서 → Ctrl+Z 한 번) ----
export function merge(doc, b) {
    if (count(doc, b) < 2) throw new Error('합칠 칸을 두 개 넘게 고르세요 (F5 를 두 번 누르고 방향키, 또는 칸을 끌어서)');
    const [a, p, c] = parts(b.table);
    const r = check(doc.mergeTableCells(a, p, c, b.r1, b.c1, b.r2, b.c2));
    dropEmptyRows(doc, a, p, c);   // 칸마다 위아래로 합쳐 칸 없는 줄이 생기면 지움 (한컴이 못 엶, 12-15)
    return r;
}
// 셀 나누기: 고른 칸마다 rows 줄 × cols 칸으로. 합친 칸 하나를 1×1 로 나누면 합치기를 풂
export function split(doc, b, rows = 1, cols = 2) {
    const [a, p, c] = parts(b.table);
    rows = Math.max(1, Math.min(20, Math.round(rows))); cols = Math.max(1, Math.min(20, Math.round(cols)));
    const list = cellsIn(doc, b);
    if (rows === 1 && cols === 1) {
        const merged = list.filter(k => k.rowSpan > 1 || k.colSpan > 1);
        if (!merged.length) return null;
        for (const k of merged) check(doc.splitTableCell(a, p, c, k.row, k.col));
        return true;
    }
    return check(doc.splitTableCellsInRange(a, p, c, b.r1, b.c1, b.r2, b.c2, rows, cols, true));
}
export function equalize(doc, b, axis) {
    const [a, p, c] = parts(b.table);
    if (axis === 'width' ? b.c1 === b.c2 : b.r1 === b.r2) throw new Error(axis === 'width' ? '칸을 가로로 두 개 넘게 고르세요' : '줄을 세로로 두 개 넘게 고르세요');
    return check(doc.equalizeTableCellSizes(a, p, c, b.r1, b.c1, b.r2, b.c2, axis));
}
export function setProps(doc, b, props) {
    const [a, p, c] = parts(b.table);
    const list = cellsIn(doc, b);
    const same = list.every(k => {
        try { const now = JSON.parse(doc.getCellProperties(a, p, c, k.cellIdx)); return Object.entries(props).every(([n, v]) => now[n] === v); } catch { return false; }
    });
    if (same) return null;
    for (const k of list) check(doc.setCellProperties(a, p, c, k.cellIdx, J(props)));
    return true;
}
export const vAlign = (doc, b, v) => setProps(doc, b, { verticalAlign: v });
// 칸 배경색: color = '#rrggbb' 또는 null(없음)
export const fill = (doc, b, color) => setProps(doc, b, color ? { fillType: 'solid', fillColor: color } : { fillType: 'none' });
export function props(doc, b) {
    const [a, p, c] = parts(b.table);
    const k = cellsIn(doc, b)[0];
    try { return k ? JSON.parse(doc.getCellProperties(a, p, c, k.cellIdx)) : {}; } catch { return {}; }
}
// 블록 칸 안 글 지우기 (한글: 셀 블록에서 Delete) — 칸·서식은 그대로
export function clearText(doc, b) {
    const [a, p, c] = parts(b.table);
    let did = false;
    for (const k of cellsIn(doc, b)) {
        const path = [{ controlIndex: c, cellIndex: k.cellIdx, cellParaIndex: 0 }];
        const n = doc.getCellParagraphCountByPath(a, p, J(path));
        const lastLen = doc.getCellParagraphLengthByPath(a, p, J([{ ...path[0], cellParaIndex: n - 1 }]));
        if (n <= 1 && lastLen === 0) continue;
        check(doc.deleteRangeInCell(a, p, c, k.cellIdx, 0, 0, n - 1, lastLen));
        did = true;
    }
    return did || null;
}
// 칸 크기: axis 'w' | 'h', d 는 px (+ 넓게·높게).
// keepTable=false (한글 Ctrl+방향키): 블록 오른쪽·아래 끝 칸들이 커지고 표도 커짐
// keepTable=true  (한글 Alt+방향키): 오른쪽 경계만 옮기고 옆 칸이 그만큼 줄어 표 너비 그대로 (높이는 표가 늘 수밖에 없음)
const PX_HU = 75;
const MIN = 12;
export function resize(doc, b, axis, d, keepTable = false) {
    const [a, p, c] = parts(b.table);
    const cells = tableCells(doc, b.table);
    const box = k => k.boxes[0];
    const out = [];
    if (axis === 'w') {
        const edge = cells.filter(k => k.col + k.colSpan - 1 === b.c2);
        const next = keepTable ? cells.filter(k => k.col === b.c2 + 1) : [];
        if (keepTable && !next.length) throw new Error('맨 오른쪽 칸이라 옆 칸이 없어요 (Ctrl+방향키로 표째 넓히세요)');
        d = Math.max(d, MIN - Math.min(...edge.map(k => box(k).w)));
        if (next.length) d = Math.min(d, Math.min(...next.map(k => box(k).w)) - MIN);
        const hu = Math.round(d * PX_HU);
        if (!hu) return null;
        for (const k of edge) out.push({ cellIdx: k.cellIdx, widthDelta: hu });
        for (const k of next) out.push({ cellIdx: k.cellIdx, widthDelta: -hu });
    } else {
        const edge = cells.filter(k => k.row + k.rowSpan - 1 === b.r2 && k.rowSpan === 1);
        const hu = Math.round(d * PX_HU);
        if (!hu || !edge.length) return null;
        for (const k of edge) out.push({ cellIdx: k.cellIdx, heightDelta: hu });
    }
    return check(doc.resizeTableCells(a, p, c, J(out)));
}
// 블록을 화면에 그릴 상자 (쪽별)
export function boxes(doc, b) {
    return cellsIn(doc, b).flatMap(k => k.boxes);
}
