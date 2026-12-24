// 표의 줄·칸 지우기 (2026-12-11 선생님 "셀 삭제도 만들어줘", 한글 Alt+Delete '줄/칸 지우기'와 같게)
// + K4(12-21): 줄·칸 넣기(Alt+Insert·Ctrl+Enter — 합친 칸 표·표 속 표도), 표 나누기 Ctrl+N,A · 표 붙이기 Ctrl+N,Z
// - 지금 칸(합친 칸이면 그 칸이 걸친 줄·칸 모두) 또는 칸 블록(F5·끌기)이 걸친 줄·칸을 한꺼번에 지움.
// - 합친 칸이 있는 표도 됨: 지운 뒤 줄마다 너비 합이 같은지 재서, 표 모양이 틀어지면 오류 → Editor.change 가 되돌림.
//   E1(12-14): 화면 너비만이 아니라 파일에 적힌 칸 너비로도 잼 (tablecheck.js — 화면은 멀쩡한데 파일만 틀어지는 일이 있었음).
// - 줄(칸)을 모두 지우려 하면 막고 '표 지우기'를 권함. 표 지우기는 표를 통째로 없앰.
// 여기 함수들은 DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서 시험함 (tests/hwp_rowcol.test.mjs). 돌려주는 값은 지운 뒤 커서 자리.
import { tableCells, tableApi, cellPath } from './cellblock.js';
import { fitAt } from './fitpages.js';
import { tableSplit, tableJoined } from './formulas.js';
import { fileEven, widthsEven, FILE_TOL, ADD_ERR } from './tablecheck.js';

function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}
// 엔진이 Error 가 아닌 것을 던지기도 함(나눌 수 없는 줄 등) → 알아듣는 말로
function run(fn, msg) {
    let r;
    try { r = fn(); } catch (e) { throw new Error(e instanceof Error && e.message ? e.message : msg); }
    return check(r);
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

// ---- 줄·칸 넣기 (K4, 한컴 '줄/칸 추가하기' Alt+Insert · 표 칸 Ctrl+Enter) ----
// 합친 칸 표·표 속 표도 됨: 엔진 0.9.2 는 한컴처럼 합친 칸 안에 넣으면 그 칸을 늘리고, 끝에 넣으면 그대로 둠(tests/hwp_rowcol.test.mjs).
// 넣은 뒤 줄·칸 수가 꼭 n 만큼 늘었는지, 하기 전에 고른 표였으면 파일에 적힌 칸 너비가 줄마다 같은지(화면 너비도) 재서 틀어지면 오류 → Editor.change 가 되돌림.
// 칸을 넣어도 표 너비는 그대로(모든 칸을 같은 비율로 줄임 — 쪽 밖으로 넘치지 않게). 돌려주는 값은 처음 고른 칸 자리.
export const ADD_MAX = 20;
export const WHERE = { above: ['row', false], below: ['row', true], left: ['col', false], right: ['col', true] };

// 줄마다 파일에 적힌 칸 너비 합(sum)과 칸마다 너비(w) — 칸 속성 경로판이 있어 표 속 표도 잼
export function fileWidths(doc, table, cells = tableCells(doc, table)) {
    const t = tableApi(doc, table);
    const sum = new Array(gridSize(cells).rows).fill(0), w = new Map();
    for (const k of cells) {
        const v = JSON.parse(t.getProps(k.cellIdx)).width || 0;
        w.set(k.cellIdx, v);
        for (let r = k.row; r < k.row + k.rowSpan; r++) sum[r] += v;
    }
    return { sum, w };
}

export function insert(doc, b, where = 'below', n = 1) {
    const [axis, after] = WHERE[where] || WHERE.below;
    n = Math.max(1, Math.min(ADD_MAX, Math.round(+n) || 1));
    const t = tableApi(doc, b.table);
    const before = tableCells(doc, b.table), size = gridSize(before), f0 = fileWidths(doc, b.table, before);
    const wasSane = sane(before), wasEven = widthsEven(f0.sum);
    const at = axis === 'row' ? (after ? b.r2 : b.r1) : (after ? b.c2 : b.c1);
    for (let i = 0; i < n; i++) run(() => (axis === 'row' ? t.insRow(at, after) : t.insCol(at, after)), ADD_ERR);
    if (axis === 'col') keepWidth(doc, b.table, Math.max(...f0.sum));
    const cells = tableCells(doc, b.table), now = gridSize(cells);
    const grew = axis === 'row' ? now.rows === size.rows + n && now.cols === size.cols : now.cols === size.cols + n && now.rows === size.rows;
    if (!grew || (wasSane && !sane(cells)) || (wasEven && !widthsEven(fileWidths(doc, b.table, cells).sum))) throw new Error(ADD_ERR);
    const pos = caretAt(doc, b.table, b.r1 + (axis === 'row' && !after ? n : 0), b.c1 + (axis === 'col' && !after ? n : 0));
    if (axis === 'row') fitAt(doc, pos, 1);   // 줄을 많이 더해 한 쪽을 넘으면 다음 쪽으로 나뉘게 (한컴에서 잘림, 12-24 3차 점검 B3)
    return pos;
}

function keepWidth(doc, table, w0) {
    const { sum, w } = fileWidths(doc, table);
    const w1 = Math.max(...sum), k = w0 / w1;
    if (!(w0 > 0) || w1 <= w0 + FILE_TOL) return;
    const deltas = [...w].map(([cellIdx, v]) => ({ cellIdx, widthDelta: Math.round(v * k) - v })).filter(x => x.widthDelta);
    if (deltas.length) check(tableApi(doc, table).resize(JSON.stringify(deltas)));
}

// ---- 표 나누기·붙이기 (K4, 한컴 [표 나누기] Ctrl+N,A · [표 붙이기] Ctrl+N,Z) — 본문 표만(엔진에 표 속 표 판이 없음) ----
// 나누기: 고른 칸의 줄부터 아래를 새 표로 (두 표 사이엔 빈 문단 하나). 커서는 아래 표의 같은 칸
export function splitTable(doc, b) {
    const t = tableApi(doc, b.table);
    if (t.nested) throw new Error('표 속 표는 아직 나눌 수 없어요.');
    const at = b.r1, rows = gridSize(tableCells(doc, b.table)).rows;
    if (at <= 0) throw new Error('맨 윗줄에서는 나눌 수 없어요. 아래 표의 첫 줄이 될 칸을 누르세요.');
    if (tableCells(doc, b.table).some(k => k.row < at && k.row + k.rowSpan > at)) throw new Error('위아래로 합친 칸이 나눌 자리에 걸쳐 있어요. 그 칸을 먼저 나누세요(셀 나누기 S).');
    const { sec, pp, ctrl } = t.r;
    const r = run(() => doc.splitTable(sec, pp, ctrl, at), '표를 나누지 못했어요.');
    tableSplit(doc, sec, pp, ctrl, r.backParaIdx, at, rows);
    return caretAt(doc, `${sec}|${r.backParaIdx}|0`, 0, b.c1);
}
// 붙이기: 고른 표와 바로 아래 표를 하나로 (사이에 빈 문단만 있어야 함). 두 표 너비가 달라 줄마다 너비가 틀어지면 되돌림
export function joinNext(doc, b) {
    const t = tableApi(doc, b.table);
    if (t.nested) throw new Error('표 속 표는 아직 붙일 수 없어요.');
    const { sec, pp, ctrl } = t.r;
    const wasEven = widthsEven(fileWidths(doc, b.table).sum), rows = gridSize(tableCells(doc, b.table)).rows;
    run(() => doc.mergeTableWithNext(sec, pp, ctrl), '바로 아래에 붙일 표가 없어요. 두 표 사이에 글이 있으면 그 글을 먼저 지우세요.');
    tableJoined(doc, sec, pp, ctrl, rows);
    if (wasEven && !widthsEven(fileWidths(doc, b.table).sum)) throw new Error('두 표의 너비가 달라 붙이면 모양이 틀어져요. 표 너비를 맞춘 뒤 붙이세요.');
    return caretAt(doc, b.table, b.r1, b.c1);
}
