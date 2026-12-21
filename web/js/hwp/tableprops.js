// 표/셀 속성·블록 계산 (K4b 2026-12-21, 선생님 "한컴 편집기도 거의 한컴 기능과 비슷하게 맞추고" · "K4 시작")
// - 칸 블록(또는 커서 칸)의 테두리·배경·안 여백 + 그 표의 제목 줄 반복·쪽 경계 나눔 읽기/쓰기 (한컴 블록 L·P)
// - 블록 계산(한컴 Ctrl+Shift+S 합계·A 평균·P 곱): 블록 맨 아래 빈 줄·맨 오른쪽 빈 칸에 계산식 필드를 넣음(값을 고치면 다시 계산)
// DOM 없이 rhwp 문서만 다룸 → Node 에서 시험(tests/hwp_tableprops.test.mjs). 화면은 ../views/hwptable.js
// 엔진 0.9.2 에서 잰 것: 선 종류 0 없음·1 실선·2 점선·3 파선·4 일점쇄선·6 긴 파선·8 이중·9 가는+굵은·10 굵은+가는(hwpx 이름 그대로),
// 굵기는 0~15 번호(0.1~5mm), 칸 한쪽 선을 바꾸면 이웃 칸 맞은쪽 선도 같이 바뀌고 저장 뒤 남음. 표 속성의 테두리 값은 칸 테두리 모양을
// 같이 써서(바깥 선만 바뀌지 않음) 테두리는 칸에만 씀. pageBreak 0 나누지 않음·1 셀 단위로 나눔(줄 사이에서만, hwpx TABLE)·2 나눔(칸 글도 쪽을 넘김, hwpx CELL) — 쪽에 걸친 표로 잼. 계산식은 본문 표만(경로판 없음).
import { tableApi, tableRef, cellsIn, tableCells } from './cellblock.js';

const J = JSON.stringify;
const ok = r => { const o = typeof r === 'string' ? JSON.parse(r) : r; if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다'); return o; };
export const HU_PER_MM = 7200 / 25.4;

export const LINES = [[1, '실선'], [2, '점선'], [3, '파선'], [4, '일점쇄선'], [6, '긴 파선'], [8, '이중 실선'], [9, '가는·굵은 이중선'], [10, '굵은·가는 이중선']];
export const WIDTHS = ['0.1', '0.12', '0.15', '0.2', '0.25', '0.3', '0.4', '0.5', '0.6', '0.7', '1.0', '1.5', '2.0', '3.0', '4.0', '5.0'];
export const BREAKS = [[1, '셀 단위로 나눔'], [2, '나눔'], [0, '나누지 않음']];
export const EDGES = ['top', 'bottom', 'left', 'right', 'innerH', 'innerV'];
export const NONE = { type: 0, width: 1, color: '#000000' };
const SIDE = { top: 'borderTop', bottom: 'borderBottom', left: 'borderLeft', right: 'borderRight' };
export const sameLine = (a, b) => !!a && !!b && (a.type === 0 ? b.type === 0 : a.type === b.type && a.width === b.width && String(a.color).toLowerCase() === String(b.color).toLowerCase());

// 칸 k 의 네 변이 블록의 어느 선인지 (바깥 변이면 바깥 선, 아니면 안쪽 가로·세로 선)
export function edgeOf(k, b, side) {
    if (side === 'top') return k.row === b.r1 ? 'top' : 'innerH';
    if (side === 'bottom') return k.row + k.rowSpan - 1 === b.r2 ? 'bottom' : 'innerH';
    if (side === 'left') return k.col === b.c1 ? 'left' : 'innerV';
    return k.col + k.colSpan - 1 === b.c2 ? 'right' : 'innerV';
}

const mm = hu => Math.round(hu / HU_PER_MM * 10) / 10;

// 블록·표의 지금 값. edges 는 그 선을 가진 첫 칸 값(블록 안에서 선마다 다르면 첫 것), inner 선이 없으면 null
export function read(doc, b) {
    const t = tableApi(doc, b.table);
    const list = cellsIn(doc, b).map(k => ({ ...k, p: JSON.parse(t.getProps(k.cellIdx)) }));
    if (!list.length) throw new Error('고른 칸을 찾지 못했어요.');
    const edges = Object.fromEntries(EDGES.map(e => [e, null]));
    for (const k of list) for (const s of Object.keys(SIDE)) { const e = edgeOf(k, b, s); if (!edges[e]) edges[e] = { ...k.p[SIDE[s]] }; }
    const p0 = list[0].p, tp = JSON.parse(t.getTable());
    const all = tableCells(doc, b.table);
    const headRows = Math.max(0, ...all.filter(k => JSON.parse(t.getProps(k.cellIdx)).isHeader).map(k => k.row + k.rowSpan));
    return {
        n: list.length, rows: b.r2 - b.r1 + 1, cols: b.c2 - b.c1 + 1, nested: t.nested, edges,
        fill: p0.fillType && p0.fillType !== 'none' ? String(p0.fillColor || '') : null,
        pad: { left: mm(p0.applyInnerMargin ? p0.paddingLeft : tp.paddingLeft), right: mm(p0.applyInnerMargin ? p0.paddingRight : tp.paddingRight),
            top: mm(p0.applyInnerMargin ? p0.paddingTop : tp.paddingTop), bottom: mm(p0.applyInnerMargin ? p0.paddingBottom : tp.paddingBottom) },
        repeat: !!tp.repeatHeader, headRows: headRows || 1, pageBreak: tp.pageBreak ?? 1,
    };
}

// 바꾼 것만 씀. w = { edges: {이름: 선} (바꾼 선만), fill: 색|null|undefined(그대로), pad: {left…}|undefined, repeat, headRows, pageBreak }
// 돌려줌: 바꾼 것 이름 목록 (빈 목록이면 바뀐 것 없음)
export function write(doc, b, w, before = read(doc, b)) {
    const t = tableApi(doc, b.table);
    const list = cellsIn(doc, b);
    const done = [];
    const edges = Object.entries(w.edges || {}).filter(([, v]) => v);
    if (edges.length) {
        for (const k of list) {
            const set = {};
            for (const s of Object.keys(SIDE)) { const v = w.edges[edgeOf(k, b, s)]; if (v) set[SIDE[s]] = { type: v.type, width: v.width, color: v.color }; }
            if (Object.keys(set).length) ok(t.setProps(k.cellIdx, J(set)));
        }
        done.push('테두리');
    }
    if (w.fill !== undefined && w.fill !== before.fill) {
        for (const k of list) ok(t.setProps(k.cellIdx, J(w.fill ? { fillType: 'solid', fillColor: w.fill } : { fillType: 'none' })));
        done.push('배경');
    }
    if (w.pad && Object.keys(w.pad).some(s => Math.abs(w.pad[s] - before.pad[s]) >= 0.05)) {
        const hu = v => Math.max(0, Math.round(Math.min(50, +v || 0) * HU_PER_MM));
        const json = J({ applyInnerMargin: true, paddingLeft: hu(w.pad.left), paddingRight: hu(w.pad.right), paddingTop: hu(w.pad.top), paddingBottom: hu(w.pad.bottom) });
        for (const k of list) ok(t.setProps(k.cellIdx, json));
        done.push('안 여백');
    }
    const n = Math.max(1, Math.min(10, Math.round(+w.headRows || 1)));
    if (w.repeat !== undefined && (w.repeat !== before.repeat || (w.repeat && n !== before.headRows))) {
        ok(t.setTable(J({ repeatHeader: !!w.repeat })));
        if (w.repeat) {   // 한컴: 맨 위 n 줄 칸을 '제목 셀'로 (그 줄들이 쪽마다 다시 나옴)
            for (const k of tableCells(doc, b.table)) {
                const want = k.row + k.rowSpan <= n;
                if (JSON.parse(t.getProps(k.cellIdx)).isHeader !== want) ok(t.setProps(k.cellIdx, J({ isHeader: want })));
            }
        }
        done.push('제목 줄 반복');
    }
    if (w.pageBreak !== undefined && +w.pageBreak !== before.pageBreak) { ok(t.setTable(J({ pageBreak: +w.pageBreak }))); done.push('쪽 나눔'); }
    return done;
}

// ---- 블록 계산 ----
export const CALC = { SUM: '합계', AVG: '평균', PRODUCT: '곱' };
export const colName = c => (c >= 26 ? colName(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));
const addr = (r, c) => `${colName(c)}${r + 1}`;
function cellText(doc, r, idx) {
    const n = doc.getCellParagraphCount(r.sec, r.pp, r.ctrl, idx);
    let s = '';
    for (let i = 0; i < n; i++) s += doc.getTextInCell(r.sec, r.pp, r.ctrl, idx, i, 0, 4000);
    return s;
}

// 결과 칸 정하기: 블록 맨 아래 줄이 모두 비었으면 그 줄(세로 계산), 맨 오른쪽 칸이 모두 비었으면 그 칸(가로 계산), 둘 다면 둘 다 + 모서리 = 전체
export function calcPlan(doc, b) {
    const r = tableRef(b.table);
    if (r.path) throw new Error('표 속 표는 아직 블록 계산을 못 해요.');
    const list = cellsIn(doc, b).map(k => ({ ...k, text: cellText(doc, r, k.cellIdx) }));
    const empty = k => !k.text.trim();
    const inRow = list.filter(k => k.row + k.rowSpan - 1 === b.r2), inCol = list.filter(k => k.col + k.colSpan - 1 === b.c2);
    const rowOk = b.r2 > b.r1 && inRow.every(k => k.row === b.r2 && empty(k));
    const colOk = b.c2 > b.c1 && inCol.every(k => k.col === b.c2 && empty(k));
    if (!rowOk && !colOk) throw new Error('결과를 넣을 빈 줄(블록 맨 아래)이나 빈 칸(블록 맨 오른쪽)까지 함께 고르세요.');
    const dr2 = rowOk ? b.r2 - 1 : b.r2, dc2 = colOk ? b.c2 - 1 : b.c2;
    const out = [];
    for (const k of list) {
        const kr2 = k.row + k.rowSpan - 1, kc2 = k.col + k.colSpan - 1;
        if (rowOk && k.row === b.r2 && kc2 <= dc2) out.push({ cellIdx: k.cellIdx, from: addr(b.r1, k.col), to: addr(dr2, kc2) });
        else if (colOk && k.col === b.c2 && kr2 <= dr2) out.push({ cellIdx: k.cellIdx, from: addr(k.row, b.c1), to: addr(kr2, dc2) });
        else if (rowOk && colOk && k.row === b.r2 && k.col === b.c2) out.push({ cellIdx: k.cellIdx, from: addr(b.r1, b.c1), to: addr(dr2, dc2) });
    }
    const src = list.filter(k => k.row + k.rowSpan - 1 <= dr2 && k.col + k.colSpan - 1 <= dc2);
    const comma = src.some(k => /\d,\d{3}/.test(k.text));
    return { r, out, comma, dir: rowOk && colOk ? 'both' : rowOk ? 'down' : 'right' };
}

// kind: 'SUM' | 'AVG' | 'PRODUCT' → 넣은 칸 수와 방향. 평균이 소수면 둘째 자리까지(한컴 블록 평균처럼), 원래 숫자에 쉼표가 있으면 결과에도
export function blockCalc(doc, b, kind) {
    if (!CALC[kind]) throw new Error('계산 종류를 모르겠어요.');
    const { r, out, comma, dir } = calcPlan(doc, b);
    const f = o => `=${kind}(${o.from}:${o.to})`;
    const frac = kind === 'AVG' && out.some(o => { const v = JSON.parse(doc.evaluateTableFormula(r.sec, r.pp, r.ctrl, 0, 0, f(o), false)).result; return v != null && Math.abs(v - Math.round(v)) > 1e-9; });
    const fmt = (frac ? '%.2f' : '%g') + (comma ? ',' : '');
    for (const o of out) ok(doc.setTableCellFormula(r.sec, r.pp, r.ctrl, o.cellIdx, f(o), fmt));
    return { n: out.length, dir };
}

// 칸 글을 고친 뒤: 그 표 계산식 다시 계산 (계산식 없는 표는 엔진이 바로 빈 목록, 잰 값 30×8 표 0.004ms). 바뀐 칸 수
export function recalc(doc, table, cellIdx = -1) {
    const r = tableRef(table);
    if (r.path) return 0;
    try { return JSON.parse(doc.recalculateTableFormulas(r.sec, r.pp, r.ctrl, cellIdx, true)).changed?.length || 0; } catch { return 0; }
}
// 커서 자리(칸 안) 기준
export function recalcAt(doc, pos) {
    const ps = pos?.cell?.path;
    if (ps?.length !== 1) return 0;
    return recalc(doc, `${pos.sec}|${pos.cell.pp}|${ps[0].controlIndex}`, ps[0].cellIndex);
}
