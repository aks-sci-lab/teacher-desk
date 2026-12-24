// 표 칸 블록 (0.6.117, 선생님 "기존 기능도 최대한 한컴 오피스와 비슷하게" → 1묶음: 한글 F5 셀 블록)
// 블록 = 한 표 안의 격자 사각형 { table: 'sec|표문단|컨트롤', r1, c1, r2, c2 } (끝 포함). 합친 칸이 걸치면 그 칸을 다 덮게 넓힘(한글과 같음).
// 표 속 표(12-15 선생님 "표안의 표는 셀 선택이 안되는거 같아")는 table 이 'sec|표문단|[경로 JSON]' — 경로 = 바깥 칸 단계들 + 맨 끝 {controlIndex}.
// 여기 함수들은 DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서 시험함 (tests/hwp_cellblock.test.mjs).

import { dropEmptyRows } from './tablecheck.js';
import { moved, cellsSplit } from './formulas.js';

const J = JSON.stringify;
function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}

// 표 열쇠 읽기 → { sec, pp, ctrl } (본문 표) 또는 { sec, pp, path } (표 속 표)
export function tableRef(table) {
    const [a, p, ...rest] = String(table).split('|');
    const t = rest.join('|');
    return t.startsWith('[') ? { sec: +a, pp: +p, path: JSON.parse(t) } : { sec: +a, pp: +p, ctrl: +t };
}
// 커서 자리(표 칸 안) → 그 칸이 든 표의 열쇠
export function tableKey(pos) {
    const ps = pos?.cell?.path;
    if (!ps?.length) return null;
    const ci = ps[ps.length - 1].controlIndex;
    return ps.length === 1 ? `${pos.sec}|${pos.cell.pp}|${ci}` : `${pos.sec}|${pos.cell.pp}|${J([...ps.slice(0, -1), { controlIndex: ci }])}`;
}
// 칸 번호 → 그 칸 문단 경로 (커서·글 지우기·글자 모양용)
export function cellPath(r, cellIdx, cp = 0) {
    return r.path ? [...r.path.slice(0, -1), { controlIndex: r.path[r.path.length - 1].controlIndex, cellIndex: cellIdx, cellParaIndex: cp }]
        : [{ controlIndex: r.ctrl, cellIndex: cellIdx, cellParaIndex: cp }];
}
// 표 하나에 하는 엔진 일: 본문 표는 예전 함수, 표 속 표는 경로판(…ByPath)
export function tableApi(doc, table) {
    const r = tableRef(table), { sec: a, pp: p } = r;
    if (!r.path) {
        const c = r.ctrl;
        const shift = (made, axis, at, n) => { moved(doc, a, p, c, axis, at, n); return made; };
        return {
            r, nested: false,
            bboxes: () => doc.getTableCellBboxes(a, p, c, 0),
            merge: (r1, c1, r2, c2) => doc.mergeTableCells(a, p, c, r1, c1, r2, c2),
            splitOne: (row, col) => doc.splitTableCell(a, p, c, row, col),
            splitRange: (r1, c1, r2, c2, n, m) => doc.splitTableCellsInRange(a, p, c, r1, c1, r2, c2, n, m, true),
            equalize: (r1, c1, r2, c2, axis) => doc.equalizeTableCellSizes(a, p, c, r1, c1, r2, c2, axis),
            getProps: i => doc.getCellProperties(a, p, c, i),
            setProps: (i, json) => doc.setCellProperties(a, p, c, i, json),
            getTable: () => doc.getTableProperties(a, p, c),
            setTable: json => doc.setTableProperties(a, p, c, json),
            resize: json => doc.resizeTableCells(a, p, c, json),
            // 줄·칸이 바뀌면 그 표 계산식(블록 합계)의 칸 주소도 옮김 — formulas.js
            insRow: (i, below) => shift(doc.insertTableRow(a, p, c, i, below), 'row', i + (below ? 1 : 0), 1),
            insCol: (i, right) => shift(doc.insertTableColumn(a, p, c, i, right), 'col', i + (right ? 1 : 0), 1),
            delRow: i => shift(doc.deleteTableRow(a, p, c, i), 'row', i, -1),
            delCol: i => shift(doc.deleteTableColumn(a, p, c, i), 'col', i, -1),
            delTable: () => doc.deleteTableControl(a, p, c),
            dropRows: () => dropEmptyRows(doc, a, p, c),
        };
    }
    const tp = J(cellPath(r, 0)), cp = i => J(cellPath(r, i));   // 엔진 경로판 중 몇몇(칸 크기·칸 속성 읽기)은 끝 단계에 칸 번호가 있어야 함 — 표 일에는 칸 번호를 안 봄
    return {
        r, nested: true,
        bboxes: () => doc.getTableCellBboxesByPath(a, p, tp),
        merge: (r1, c1, r2, c2) => doc.mergeTableCellsByPath(a, p, tp, r1, c1, r2, c2),
        splitOne: (row, col) => doc.splitTableCellByPath(a, p, tp, row, col),
        splitRange: (r1, c1, r2, c2, n, m) => doc.splitTableCellsInRangeByPath(a, p, tp, r1, c1, r2, c2, n, m, true),
        equalize: () => { throw new Error('표 속 표는 너비·높이 같게를 아직 못 해요. 칸 경계를 끌거나 Ctrl+방향키로 맞춰 주세요.'); },
        getProps: i => doc.getCellPropertiesByPath(a, p, cp(i), i),
        setProps: (i, json) => doc.setCellPropertiesByPath(a, p, tp, i, json),
        getTable: () => doc.getTablePropertiesByPath(a, p, tp),
        setTable: json => doc.setTablePropertiesByPath(a, p, tp, json),
        resize: json => doc.resizeTableCellsByPath(a, p, tp, json),
        insRow: (i, below) => doc.insertTableRowByPath(a, p, tp, i, below),
        insCol: (i, right) => doc.insertTableColumnByPath(a, p, tp, i, right),
        delRow: i => doc.deleteTableRowByPath(a, p, tp, i),
        delCol: i => doc.deleteTableColumnByPath(a, p, tp, i),
        delTable: () => doc.deleteCellTableControlByPath(a, p, J(r.path.slice(0, -1)), r.path[r.path.length - 1].controlIndex),
        dropRows: () => dropEmptyRows(doc, a, p, null, r.path),
    };
}

// 표의 칸 목록 (쪽마다 나뉜 칸은 칸 번호 하나로, 상자는 쪽별로 boxes 에)
export function tableCells(doc, table) {
    const raw = JSON.parse(tableApi(doc, table).bboxes());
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
    return { table, r1: k.row, c1: k.col, r2: k.row + k.rowSpan - 1, c2: k.col + k.colSpan - 1, ar: k.row, ac: k.col, er: k.row, ec: k.col };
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
        table, ar: f.row, ac: f.col, er: t.row, ec: t.col,   // er·ec = 움직이는 끝 칸 (Shift+방향키가 여기서 이어 감)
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
    const r = tableRef(b.table);
    const cells = cellsIn(doc, b).map(k => ({ kind: 'cell', sec: r.sec, para: r.pp, table: r.path ? undefined : b.table, cellBox: { cellIdx: k.cellIdx }, path: cellPath(r, k.cellIdx) }));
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
        return k ? normalize(cells, { table: b.table, ar: k.row, ac: k.col, er: k.row, ec: k.col, r1: k.row, c1: k.col, r2: k.row + k.rowSpan - 1, c2: k.col + k.colSpan - 1 }) : b;
    }
    // 앵커 칸은 그대로, 움직이는 끝 칸(er·ec)을 그 칸 끝에서 옮김. 합친 칸 안에 머물러 블록이 그대로면 바뀔 때까지 한 칸 더
    // (12-23 선생님 "셀 선택 좀 더 자연스럽게": 세 줄 합친 칸에서 Shift+↑ 가 안 먹던 것)
    const at = (r, c) => cells.find(x => r >= x.row && r < x.row + x.rowSpan && c >= x.col && c < x.col + x.colSpan);
    const a = at(b.ar, b.ac);
    let er = b.er ?? (b.ar === b.r1 ? b.r2 : b.r1), ec = b.ec ?? (b.ac === b.c1 ? b.c2 : b.c1);
    for (let i = 0; a && i < rows + cols; i++) {
        const k = at(er, ec);
        if (!k) break;
        const nr = clamp(dr > 0 ? k.row + k.rowSpan - 1 + dr : dr < 0 ? k.row + dr : er, rows);
        const nc = clamp(dc > 0 ? k.col + k.colSpan - 1 + dc : dc < 0 ? k.col + dc : ec, cols);
        const e = at(nr, nc);
        if (!e || e === k) break;   // 표 끝
        er = nr; ec = nc;
        const nb = normalize(cells, { ...b, er, ec, r1: Math.min(a.row, e.row), c1: Math.min(a.col, e.col),
            r2: Math.max(a.row + a.rowSpan, e.row + e.rowSpan) - 1, c2: Math.max(a.col + a.colSpan, e.col + e.colSpan) - 1 });
        if (nb.r1 !== b.r1 || nb.r2 !== b.r2 || nb.c1 !== b.c1 || nb.c2 !== b.c2) return nb;
        dr = Math.sign(dr); dc = Math.sign(dc);
    }
    return { ...b, er, ec };
}
export function whole(doc, b) {
    const { rows, cols } = size(doc, b);
    return { ...b, r1: 0, c1: 0, r2: rows - 1, c2: cols - 1, ar: 0, ac: 0, er: rows - 1, ec: cols - 1 };
}

// ---- 블록에 하는 일 (모두 Editor.change 안에서 → Ctrl+Z 한 번) ----
export function merge(doc, b) {
    if (count(doc, b) < 2) throw new Error('합칠 칸을 두 개 넘게 고르세요 (F5 를 두 번 누르고 방향키, 또는 칸을 끌어서)');
    const t = tableApi(doc, b.table);
    const r = check(t.merge(b.r1, b.c1, b.r2, b.c2));
    t.dropRows();   // 칸마다 위아래로 합쳐 칸 없는 줄이 생기면 지움 (한컴이 못 엶, 12-15)
    return r;
}
// 셀 나누기: 고른 칸마다 rows 줄 × cols 칸으로. 합친 칸 하나를 1×1 로 나누면 합치기를 풂
export function split(doc, b, rows = 1, cols = 2) {
    const t = tableApi(doc, b.table);
    rows = Math.max(1, Math.min(20, Math.round(rows))); cols = Math.max(1, Math.min(20, Math.round(cols)));
    const list = cellsIn(doc, b);
    if (rows === 1 && cols === 1) {
        const merged = list.filter(k => k.rowSpan > 1 || k.colSpan > 1);
        if (!merged.length) return null;
        for (const k of merged) check(t.splitOne(k.row, k.col));
        return true;
    }
    const grid = () => tableCells(doc, b.table).reduce((g, k) => ({ rows: Math.max(g.rows, k.row + k.rowSpan), cols: Math.max(g.cols, k.col + k.colSpan) }), { rows: 0, cols: 0 });
    const before = grid(), made = check(t.splitRange(b.r1, b.c1, b.r2, b.c2, rows, cols));
    if (!t.nested) cellsSplit(doc, t.r.sec, t.r.pp, t.r.ctrl, b, before, grid());
    return made;
}
export function equalize(doc, b, axis) {
    if (axis === 'width' ? b.c1 === b.c2 : b.r1 === b.r2) throw new Error(axis === 'width' ? '칸을 가로로 두 개 넘게 고르세요' : '줄을 세로로 두 개 넘게 고르세요');
    return check(tableApi(doc, b.table).equalize(b.r1, b.c1, b.r2, b.c2, axis));
}
export function setProps(doc, b, props) {
    const t = tableApi(doc, b.table);
    const list = cellsIn(doc, b);
    const same = list.every(k => {
        try { const now = JSON.parse(t.getProps(k.cellIdx)); return Object.entries(props).every(([n, v]) => now[n] === v); } catch { return false; }
    });
    if (same) return null;
    for (const k of list) check(t.setProps(k.cellIdx, J(props)));
    return true;
}
export const vAlign = (doc, b, v) => setProps(doc, b, { verticalAlign: v });
// 칸 배경색: color = '#rrggbb' 또는 null(없음)
export const fill = (doc, b, color) => setProps(doc, b, color ? { fillType: 'solid', fillColor: color } : { fillType: 'none' });
export function props(doc, b) {
    const k = cellsIn(doc, b)[0];
    try { return k ? JSON.parse(tableApi(doc, b.table).getProps(k.cellIdx)) : {}; } catch { return {}; }
}
// 블록 칸 안 글 지우기 (한글: 셀 블록에서 Delete) — 칸·서식은 그대로
export function clearText(doc, b) {
    const r = tableRef(b.table), { sec: a, pp: p } = r;
    let did = false;
    for (const k of cellsIn(doc, b)) {
        const n = doc.getCellParagraphCountByPath(a, p, J(cellPath(r, k.cellIdx)));
        const lastLen = doc.getCellParagraphLengthByPath(a, p, J(cellPath(r, k.cellIdx, n - 1)));
        if (n <= 1 && lastLen === 0) continue;
        check(r.path ? doc.deleteRangeInCellByPath(a, p, J(cellPath(r, k.cellIdx)), 0, 0, n - 1, lastLen)
            : doc.deleteRangeInCell(a, p, r.ctrl, k.cellIdx, 0, 0, n - 1, lastLen));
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
    return check(tableApi(doc, b.table).resize(J(out)));
}
// 블록을 화면에 그릴 상자 (쪽별)
export function boxes(doc, b) {
    return cellsIn(doc, b).flatMap(k => k.boxes);
}
