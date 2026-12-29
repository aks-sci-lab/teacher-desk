// AI 가 표를 '모양'으로 이해해 채우고, 표 양식도 고치기 (선생님 2026-12-15 "좌표에만 의존하는 것 같아 … 양식과 첨부 내용의 표가
// 일치하지 않아도 분석해서 채워넣을 수 있도록해", "AI가 표 양식도 수정할 수 있게해", "표안의 표는 셀 선택이 안되는거 같아").
// - docMap: 문서의 본문 줄과 표를 '표 그대로' 적은 지도. 표마다 T1·T2 이름, 줄마다 칸을 #번호로 늘어놓고(합친 칸 표시),
//   표 안의 표도 따로 적음 → AI 가 머리글 뜻으로 칸을 고름. 넣을 수 있는 칸마다 #번호(id).
// - runPlan: AI 계획(items: #번호에 넣을 글, ops: 표 고치기)을 엔진에 함. 편집기가 Editor.change 안에서 불러 되돌리기 한 번.
// - previewPlan: 스냅숏 위에서 해 보고 되돌림 → 고치기마다 되는지·고친 뒤 표 모양(미리보기 카드).
// 표 주소는 rhwp '경로' 함수(…ByPath)로 다뤄 표 안의 표도 같음. DOM 없이 doc 만 다뤄 Node 에서 시험 (tests/hwp_tableplan.test.mjs).
import { writeKeep } from './writekeep.js';
import { fitTables, shifted } from './fitpages.js';
import { heads, cellHint } from './tablecols.js';
import { moved, cellsSplit } from './formulas.js';

const J = JSON.stringify;
const HU_PER_MM = 7200 / 25.4;
export const OPS = ['add_rows', 'delete_rows', 'add_cols', 'delete_cols', 'merge', 'split', 'width', 'height', 'fill', 'border', 'write'];
const LINE = { none: 0, solid: 1, dash: 2, dot: 3, double: 8 };
const THICK = { thin: 1, normal: 3, thick: 6 };   // 0.12 · 0.2 · 0.4 mm

function check(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}
const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

// 표 경로: 바깥 단계(prefix, 세 값 모두) + 표 자신 (엔진 몇 함수는 마지막 단계에도 cellIndex 를 요구해서 0 을 넣음)
const tablePath = t => J([...t.prefix, { controlIndex: t.ctrl, cellIndex: 0, cellParaIndex: 0 }]);
const cellPath = (t, cellIdx, p = 0) => [...t.prefix, { controlIndex: t.ctrl, cellIndex: cellIdx, cellParaIndex: p }];
const keyOf = (t, cellIdx) => `c|${t.sec}|${t.para}|${J(cellPath(t, cellIdx, 0))}`;   // 편집기 칸 열쇠와 같음 (core.js pageSlots)

// 표 칸 목록. 화면 상자가 아니라 표에 적힌 칸 차례대로 물어봄 — 상자는 다음 쪽으로 넘어간 칸의 번호가 틀림 (12-24 3차 점검 A2, cellboxes.js)
export function gridCells(doc, t) {
    const cells = [], n = JSON.parse(doc.getTableDimensionsByPath(t.sec, t.para, tablePath(t))).cellCount;
    for (let i = 0; i < n; i++) {
        const k = JSON.parse(doc.getCellInfoByPath(t.sec, t.para, J(cellPath(t, i))));
        cells.push({ cellIdx: i, row: k.row, col: k.col, rowSpan: k.rowSpan || 1, colSpan: k.colSpan || 1 });
    }
    return cells.sort((a, b) => a.row - b.row || a.col - b.col);
}
export const gridSize = cells => ({ rows: Math.max(0, ...cells.map(k => k.row + k.rowSpan)), cols: Math.max(0, ...cells.map(k => k.col + k.colSpan)) });
const covering = (cells, r, c) => cells.find(k => r >= k.row && r < k.row + k.rowSpan && c >= k.col && c < k.col + k.colSpan);

function paraText(doc, t, cellIdx, p) {
    const path = J(cellPath(t, cellIdx, p));
    const n = doc.getCellParagraphLengthByPath(t.sec, t.para, path);
    return n ? doc.getTextInCellByPath(t.sec, t.para, path, 0, n) : '';
}
const paraCount = (doc, t, cellIdx) => doc.getCellParagraphCountByPath(t.sec, t.para, J(cellPath(t, cellIdx, 0)));

// 편집기 칸 목록(slots)에서 표 찾기 — 겉 표·안쪽 표 모두 (칸 경로의 마지막 단계가 그 칸의 표)
export function findTables(slots) {
    const by = new Map();
    for (const s of slots) {
        if (!['cell', 'cellpara', 'frame'].includes(s.kind) || !Array.isArray(s.path) || !s.path.length) continue;
        const prefix = s.path.slice(0, -1).map(c => ({ controlIndex: c.controlIndex, cellIndex: c.cellIndex, cellParaIndex: c.cellParaIndex }));
        const t = { sec: s.sec, para: s.para, prefix, ctrl: s.path[s.path.length - 1].controlIndex };
        const k = `${t.sec}|${t.para}|${J(prefix)}|${t.ctrl}`;
        if (!by.has(k)) by.set(k, t);
    }
    return [...by.values()].sort((a, b) => a.sec - b.sec || a.para - b.para || J(a.prefix).localeCompare(J(b.prefix)) || a.ctrl - b.ctrl);
}

// 문서 지도: { entries: [{ id, key, kind, text, where, head, top, … }], tables: [{ name, sec, para, prefix, ctrl, parent, rows, cols, cells }] }
// labelOf(slot): 편집기 칸 이름 (없으면 '')
export function docMap(doc, slots, labelOf = () => '') {
    const bySlot = new Map(slots.map(s => [s.key, s]));
    const tables = [];
    for (const t of findTables(slots)) {
        try { t.cells = gridCells(doc, t); for (const k of t.cells) paraCount(doc, t, k.cellIdx); } catch { continue; }   // 못 읽는 표는 빼고 나머지는 살림
        if (!t.cells.length) continue;
        Object.assign(t, gridSize(t.cells));
        tables.push(t);
    }
    tables.forEach((t, i) => { t.name = `T${i + 1}`; });
    // 안쪽 표가 든 칸: 바깥 표 칸 경로(+칸 문단) = 안쪽 표 prefix
    for (const t of tables) {
        const outer = t.prefix.slice(0, -1), last = t.prefix[t.prefix.length - 1];
        if (!last) continue;
        const p = tables.find(o => o.sec === t.sec && o.para === t.para && o.ctrl === last.controlIndex && J(o.prefix) === J(outer));
        const k = p?.cells.find(x => x.cellIdx === last.cellIndex);
        if (!k) continue;
        t.parent = { name: p.name, row: k.row, col: k.col };
        (k.inner ||= new Map()).set(last.cellParaIndex, t.name);
    }
    const entries = [];
    const add = e => { entries.push({ id: entries.length + 1, ...e }); return entries[entries.length - 1]; };
    const order = [];
    for (const s of slots) if (s.kind === 'para' && String(s.text || '').trim()) order.push({ sec: s.sec, para: s.para, depth: 0, s });
    for (const t of tables) order.push({ sec: t.sec, para: t.para, depth: 1 + t.prefix.length, t });
    order.sort((a, b) => a.sec - b.sec || a.para - b.para || a.depth - b.depth);
    for (const o of order) {
        if (o.s) { add({ key: o.s.key, kind: 'para', sec: o.s.sec, para: o.s.para, text: String(o.s.text || ''), label: o.s.label ? labelOf(o.s) : '', head: '', top: '' }); continue; }
        const t = o.t;
        for (const k of t.cells) {
            let text = '';
            const n = paraCount(doc, t, k.cellIdx);
            const lines = [];
            for (let p = 0; p < n; p++) lines.push(k.inner?.has(p) ? null : paraText(doc, t, k.cellIdx, p));
            text = lines.filter(x => x != null).join('\n');
            k.text = text;
            const key = keyOf(t, k.cellIdx);
            const slot = bySlot.get(key);
            const base = { table: t.name, row: k.row, col: k.col, rowSpan: k.rowSpan, colSpan: k.colSpan, sec: t.sec, para: t.para, label: slot?.label ? labelOf(slot) : '' };
            if (!k.inner) { k.id = add({ ...base, key, kind: 'cell', path: cellPath(t, k.cellIdx, 0), text }).id; continue; }
            // 안쪽 표가 든 칸: 표가 아닌 글 문단만 하나씩 (칸 통째로 바꾸면 안쪽 표가 지워짐)
            k.ids = [];
            lines.forEach((line, p) => {
                if (line == null) return;
                k.ids.push(add({ ...base, key: `${key}|${p}`, kind: 'cellpara', idx: p, path: cellPath(t, k.cellIdx, 0), text: line, paraNo: p + 1 }).id);
            });
        }
        // 줄 머리(그 줄 맨 왼쪽 글 칸)·열 머리(그 열 맨 위 글 칸) — 카드에 '어디' 보여 주기용
        for (const k of t.cells) {
            const head = t.cells.filter(o => o.row <= k.row && k.row < o.row + o.rowSpan && o.col < k.col && String(o.text || '').trim()).sort((a, b) => a.col - b.col)[0];
            const top = t.cells.filter(o => o.col <= k.col && k.col < o.col + o.colSpan && o.row < k.row && String(o.text || '').trim()).sort((a, b) => a.row - b.row)[0];
            for (const id of [k.id, ...(k.ids || [])].filter(Boolean)) {
                const e = entries[id - 1];
                e.head = head ? short(head.text, 30) : '';
                e.top = top ? short(top.text, 30) : '';
            }
        }
    }
    return { entries, tables };
}

// 카드에 '어디' — 'T1 3줄 2칸 · 물리 · 연수주제'
export function whereOf(e) {
    if (!e) return '';
    const pos = e.table ? `${e.table} ${e.row + 1}줄 ${e.col + 1}칸${e.paraNo ? ` 문단 ${e.paraNo}` : ''}` : '';
    const names = [e.head, e.top].filter(Boolean).join(' · ');
    return [pos, names || (!e.table ? e.label : '')].filter(Boolean).join(' · ') || `칸 ${e.id}`;
}

// AI 에게 보낼 지도 글: 본문 줄은 '#3 = 글', 표는 줄마다 '#번호 글 | #번호 글' (합친 칸·안쪽 표 표시)
export const mapText = (map, limit = 16000) => {
    let n = 0;
    return mapLines(map).filter(l => (n += l.text.length + 1) <= limit).map(l => l.text).join('\n');
};

// 지도 글을 줄마다: { text, ids: [그 줄의 #번호], blanks: 빈칸 수, table?: 표 이름, head?: 표 첫머리 줄, raw?: 본문 글 } — 긴 문서 나누기(docparts.js)
export function mapLines(map, cellMax = 120) {
    const out = [];
    let blanks = 0;
    const val = t => {
        const s = String(t || '').trim();
        if (!s) { blanks++; return '(빈칸)'; }
        if (/^[^:：\n]{1,20}[:：]$/.test(s)) { blanks++; return `${s} (빈칸: 이름 뒤 값 없음)`; }   // '학년 반:' (12-10 점검 담임 어)
        return short(s.replace(/\n/g, ' ⏎ '), cellMax);
    };
    const push = (text, more) => { out.push({ text, ids: [], ...more, blanks }); blanks = 0; };
    const tableOf = new Map(map.tables.map(t => [t.name, t]));
    const shown = new Set();
    for (const e of map.entries) {
        if (!e.table) { push(`#${e.id} = ${val(e.text)}`, { ids: [e.id], raw: e.text }); continue; }
        if (shown.has(e.table)) continue;
        shown.add(e.table);
        const t = tableOf.get(e.table);
        const tag = t.parent ? ` · 표 ${t.parent.name} 의 ${t.parent.row + 1}줄 ${t.parent.col + 1}칸 안에 든 표` : '';
        const names = heads(t);
        push(`[표 ${t.name}] ${t.rows}줄 × ${t.cols}칸${tag}`, { table: t.name, head: true });
        for (let r = 0; r < t.rows; r++) {
            const parts = [], ids = [];
            for (let c = 0; c < t.cols; c++) {
                const k = covering(t.cells, r, c);
                if (!k) { parts.push('(없음)'); continue; }
                if (k.row !== r && k.col === c) { parts.push('↑'); continue; }   // 위 칸과 합침
                if (k.row !== r || k.col !== c) continue;                       // 왼쪽 칸과 합침 (그 칸에 적음)
                const span = [k.colSpan > 1 && `가로 ${k.colSpan}칸`, k.rowSpan > 1 && `세로 ${k.rowSpan}줄`].filter(Boolean).join('·');
                const sp = span ? `[${span} 합침] ` : '';
                ids.push(...(k.inner ? k.ids || [] : [k.id]));
                if (k.inner) {
                    const own = (k.ids || []).map(id => `#${id} ${val(map.entries[id - 1].text)}`).join(' ');
                    parts.push(`${sp}[표 ${[...k.inner.values()].join('·')} 들어 있음]${own ? ` ${own}` : ''}`);
                } else {
                    const hint = cellHint(names, k);
                    if (hint) blanks++;
                    parts.push(`${sp}#${k.id} ${hint || val(k.text)}`);
                }
            }
            push(`  ${r + 1}줄: ${parts.join(' | ')}`, { table: t.name, ids });
        }
    }
    return out;
}

// ---- 계획 하기 ----
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
// 줄·칸 번호(1부터): 표 밖이면 오류 (엉뚱한 줄을 고치지 않게)
const pos = (v, max, what) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 1 || n > max) throw new Error(`이 표에는 ${v ?? '?'}번째 ${what}이 없어요 (${what}은 1~${max})`);
    return n;
};

function sumWidths(doc, t) {   // 줄마다 파일에 적힌 칸 너비 합 (tablecheck.js 의 경로판)
    const cells = gridCells(doc, t);
    const { rows } = gridSize(cells);
    const sum = new Array(rows).fill(0);
    for (const k of cells) {
        const w = JSON.parse(doc.getCellPropertiesByPath(t.sec, t.para, tablePath(t), k.cellIdx)).width || 0;
        for (let r = k.row; r < k.row + k.rowSpan; r++) sum[r] += w;
    }
    return sum;
}
const even = sum => !sum.length || Math.max(...sum) - Math.min(...sum) <= 150;

function range(cells, op) {   // op 의 (row,col)~(row2,col2) → 칸 목록 (1부터 센 번호)
    const { rows, cols } = gridSize(cells);
    const r1 = pos(op.row, rows, '줄') - 1, c1 = pos(op.col, cols, '칸') - 1;
    const r2 = pos(op.row2 ?? op.row, rows, '줄') - 1, c2 = pos(op.col2 ?? op.col, cols, '칸') - 1;
    return cells.filter(k => k.row <= Math.max(r1, r2) && k.row + k.rowSpan - 1 >= Math.min(r1, r2) && k.col <= Math.max(c1, c2) && k.col + k.colSpan - 1 >= Math.min(c1, c2));
}

// 표 고치기 하나 (번호는 1부터, 그 앞 고치기를 한 뒤의 표 기준)
export function runOp(doc, t, op, math = true) {
    const path = tablePath(t);
    const cells = gridCells(doc, t);
    const { rows, cols } = gridSize(cells);
    const at = (r, c) => covering(cells, r, c);
    const shift = (axis, i, n) => { if (!t.prefix.length) moved(doc, t.sec, t.para, t.ctrl, axis, i, n); };   // 합계 같은 계산식의 칸 주소도
    switch (op.op) {
    case 'add_rows': case 'add_cols': {
        const isRow = op.op === 'add_rows';
        const total = isRow ? rows : cols;
        const after = int(op.after ?? total, 0, total), count = int(op.count ?? 1, 1, 50);
        for (let i = 0; i < count; i++) {
            const idx = after === 0 ? 0 : after - 1, below = after !== 0;
            check(isRow ? doc.insertTableRowByPath(t.sec, t.para, path, idx, below) : doc.insertTableColumnByPath(t.sec, t.para, path, idx, below));
            shift(isRow ? 'row' : 'col', after, 1);
        }
        return;
    }
    case 'delete_rows': case 'delete_cols': {
        const isRow = op.op === 'delete_rows';
        const total = isRow ? rows : cols;
        const what = isRow ? '줄' : '칸';
        const a = pos(op.from ?? op.row ?? op.col, total, what), b = pos(op.to ?? op.from ?? op.row ?? op.col, total, what);
        const lo = Math.min(a, b) - 1, hi = Math.max(a, b) - 1;
        if (hi - lo + 1 >= total) throw new Error(isRow ? '표의 줄을 모두 지울 수는 없어요' : '표의 칸을 모두 지울 수는 없어요');
        for (let i = hi; i >= lo; i--) {
            check(isRow ? doc.deleteTableRowByPath(t.sec, t.para, path, i) : doc.deleteTableColumnByPath(t.sec, t.para, path, i));
            shift(isRow ? 'row' : 'col', i, -1);
        }
        return;
    }
    case 'merge': {
        const list = range(cells, op);
        if (list.length < 2) throw new Error('합칠 칸이 두 개 넘게 있어야 해요');
        const r1 = Math.min(...list.map(k => k.row)), c1 = Math.min(...list.map(k => k.col));
        const r2 = Math.max(...list.map(k => k.row + k.rowSpan - 1)), c2 = Math.max(...list.map(k => k.col + k.colSpan - 1));
        return check(doc.mergeTableCellsByPath(t.sec, t.para, path, r1, c1, r2, c2));
    }
    case 'split': {
        const k = at(pos(op.row, rows, '줄') - 1, pos(op.col, cols, '칸') - 1);
        if (!k) throw new Error('나눌 칸이 없어요');
        const nr = int(op.rows ?? 1, 1, 20), nc = int(op.cols ?? 1, 1, 20);
        if (nr === 1 && nc === 1) {
            if (k.rowSpan === 1 && k.colSpan === 1) throw new Error('합친 칸이 아니라 나눌 게 없어요');
            return check(doc.splitTableCellByPath(t.sec, t.para, path, k.row, k.col));
        }
        const made = check(doc.splitTableCellIntoByPath(t.sec, t.para, path, k.row, k.col, nr, nc, true, false));
        if (!t.prefix.length) cellsSplit(doc, t.sec, t.para, t.ctrl, { r1: k.row, r2: k.row + k.rowSpan - 1, c1: k.col, c2: k.col + k.colSpan - 1 }, { rows, cols }, gridSize(gridCells(doc, t)));
        return made;
    }
    case 'width': case 'height': {
        const isW = op.op === 'width';
        const i = isW ? pos(op.col, cols, '칸') - 1 : pos(op.row, rows, '줄') - 1;
        const mm = Number(op.mm);
        if (!(i >= 0) || !(mm >= 3 && mm <= 400)) throw new Error(isW ? '칸 너비는 3~400mm 로 적어 주세요' : '줄 높이는 3~400mm 로 적어 주세요');
        const own = cells.filter(k => (isW ? k.col === i && k.colSpan === 1 : k.row === i && k.rowSpan === 1));
        if (!own.length) throw new Error(isW ? '이 칸은 합친 칸뿐이라 너비를 못 바꿔요' : '이 줄은 합친 칸뿐이라 높이를 못 바꿔요');
        const now = JSON.parse(doc.getCellPropertiesByPath(t.sec, t.para, path, own[0].cellIdx))[isW ? 'width' : 'height'] || 0;
        const d = Math.round(mm * HU_PER_MM - now);
        if (!d) return null;
        const hit = cells.filter(k => (isW ? k.col <= i && i < k.col + k.colSpan : k.row <= i && i < k.row + k.rowSpan) && (isW || k.rowSpan === 1));
        return check(doc.resizeTableCellsByPath(t.sec, t.para, path, J(hit.map(k => ({ cellIdx: k.cellIdx, [isW ? 'widthDelta' : 'heightDelta']: d })))));
    }
    case 'fill': case 'border': {
        const list = range(cells, op);
        if (!list.length) throw new Error('고칠 칸이 없어요');
        let props;
        if (op.op === 'fill') {
            const color = String(op.color || '').toLowerCase();
            props = color === 'none' || !color ? { fillType: 'none' } : /^#[0-9a-f]{6}$/.test(color) ? { fillType: 'solid', fillColor: color } : null;
            if (!props) throw new Error('배경색은 #rrggbb 또는 none 이에요');
        } else {
            const type = LINE[op.line || 'solid'];
            if (type == null) throw new Error('테두리는 solid·dash·dot·double·none 중 하나예요');
            const line = { type, width: THICK[op.thick || 'thin'] ?? 1, color: /^#[0-9a-fA-F]{6}$/.test(op.color || '') ? op.color : '#000000' };
            const sides = { all: ['Left', 'Right', 'Top', 'Bottom'], top: ['Top'], bottom: ['Bottom'], left: ['Left'], right: ['Right'] }[op.sides || 'all'];
            if (!sides) throw new Error('테두리 쪽은 all·top·bottom·left·right 중 하나예요');
            props = Object.fromEntries(sides.map(s => [`border${s}`, line]));
        }
        for (const k of list) check(doc.setCellPropertiesByPath(t.sec, t.para, path, k.cellIdx, J(props)));
        return;
    }
    case 'write': {
        const k = at(pos(op.row, rows, '줄') - 1, pos(op.col, cols, '칸') - 1);
        if (!k) throw new Error(`${op.row}줄 ${op.col}칸이 없어요`);
        if (typeof op.text !== 'string') throw new Error('넣을 글이 없어요');
        const n = paraCount(doc, t, k.cellIdx);
        for (let p = 0; p < n; p++) {   // 안쪽 표가 든 칸은 통째로 못 씀
            if (hasInnerTable(doc, t, k.cellIdx, p)) throw new Error('표가 들어 있는 칸이라 글을 통째로 바꾸지 않았어요');
        }
        return writeKeep(doc, { kind: 'cell', sec: t.sec, para: t.para, path: cellPath(t, k.cellIdx, 0) }, op.text, { math });
    }
    default:
        throw new Error(`모르는 고치기: ${op.op}`);
    }
}

// 칸 문단에 안쪽 표가 있는지: 그 문단을 지나는 경로로 표 크기를 물어봄
function hasInnerTable(doc, t, cellIdx, p) {
    for (let ci = 0; ci < 4; ci++) {
        try {
            const d = JSON.parse(doc.getTableDimensionsByPath(t.sec, t.para, J([...cellPath(t, cellIdx, p), { controlIndex: ci, cellIndex: 0, cellParaIndex: 0 }])));
            if (d?.rowCount) return true;
        } catch { /* 표 아님 */ }
    }
    return false;
}

function tableOps(map, plan) {   // 안쪽 표 고치기부터 (바깥 표 칸 번호가 바뀌어도 안쪽 표 주소가 그대로), 같은 표 안 차례는 그대로
    const byName = new Map(map.tables.map(t => [t.name, t]));
    return (plan.ops || []).map((op, i) => ({ op, i, t: byName.get(op.table) }))
        .sort((a, b) => (b.t?.prefix.length ?? 0) - (a.t?.prefix.length ?? 0) || a.i - b.i);
}

// 계획 하기: ① #번호 칸 글(표 칸) ② 표 고치기(안쪽 표부터) ③ 본문 줄 글(아래부터 — 줄이 늘어도 위 번호가 안 밀림).
// plan = { items: [{ id, text }], ops: [{ table, op, … , on }] }. 고치기 하나라도 안 되면 오류 → Editor.change 가 통째로 되돌림.
// 묶어 하기(batch): 글 하나 넣을 때마다 문서 전체 쪽을 다시 나누던 것을 끝에 한 번만 — 글 450곳 22초 → 0.2초 (12-22 재 봄, 글은 같음)
export function runPlan(doc, map, plan, opt = {}) {
    const batch = fn => { doc.beginBatch(); try { return fn(); } finally { doc.endBatch(); } };
    const done = [];
    batch(() => tablePart(doc, map, plan, opt, done));
    // 길어진 표가 한컴에서 쪽 아래로 잘리지 않게 (fitpages.js). 본문 줄이 늘기 전이라 표 주소가 그대로임.
    // 표 앞의 제목을 따로 문단으로 떼면(moved) 그 아래 본문 줄 번호와 '고친 곳' 열쇠를 민다
    const names = new Set([...(plan.items || []).map(it => map.entries[it.id - 1]?.table), ...(plan.ops || []).filter(o => o.on !== false).map(o => o.table)].filter(Boolean));
    const moved = [];
    const fitted = opt.onOp || !names.size ? 0 : fitTables(doc, map.tables, names, undefined, moved);
    const cellKeys = moved.length ? done.splice(0).map(k => k.replace(/^(\w+\|)(\d+)\|(\d+)\|/, (m, a, s, p) => `${a}${s}|${shifted(moved, +s, +p, true)}|`)) : done.splice(0);
    batch(() => paraPart(doc, map, plan, done, moved, !opt.onOp));
    return { keys: [...cellKeys, ...done], fitted };
}

const itemsOf = (map, plan) => (plan.items || []).map(it => ({ it, e: map.entries[it.id - 1] })).filter(x => x.e && typeof x.it.text === 'string');

function tablePart(doc, map, plan, { onOp } = {}, done = []) {
    for (const { it, e } of itemsOf(map, plan)) {
        if (e.kind === 'para') continue;
        writeKeep(doc, e.kind === 'cellpara' ? { kind: 'cellpara', sec: e.sec, para: e.para, path: e.path, idx: e.idx } : { kind: 'cell', sec: e.sec, para: e.para, path: e.path }, it.text, { math: !onOp });
        done.push(e.key);
    }
    for (const { op, i, t } of tableOps(map, plan)) {
        if (op.on === false) continue;
        try {
            if (!t) throw new Error(`표 ${op.table || '?'} 이 없어요`);
            const wasEven = even(sumWidths(doc, t));
            if (onOp) {
                const snap = doc.saveSnapshot();
                try {
                    runOp(doc, t, op, false);
                    if (wasEven && !even(sumWidths(doc, t))) throw new Error('표 모양(줄마다 너비)이 틀어져서 뺐어요');
                    doc.discardSnapshot(snap);
                    onOp(i, null);
                } catch (err) { doc.restoreSnapshot(snap); doc.discardSnapshot(snap); onOp(i, err.message || String(err)); }
                continue;
            }
            runOp(doc, t, op);
            if (wasEven && !even(sumWidths(doc, t))) throw new Error('표 모양(줄마다 너비)이 틀어져서 넣지 않았어요');
        } catch (err) {
            if (onOp) { onOp(i, err.message || String(err)); continue; }
            throw new Error(`${op.table || ''} ${describe(op)}: ${err.message || err}`);
        }
    }
}

function paraPart(doc, map, plan, done, moved, math) {
    for (const { it, e } of itemsOf(map, plan).filter(x => x.e.kind === 'para').sort((a, b) => b.e.sec - a.e.sec || b.e.para - a.e.para)) {
        const para = shifted(moved, e.sec, e.para);
        writeKeep(doc, { kind: 'para', sec: e.sec, para }, it.text, { math });
        done.push(para === e.para ? e.key : `p|${e.sec}|${para}`);
    }
}

// 미리보기: 스냅숏 위에서 해 보고 되돌림 → { errors: {고치기 번호: 까닭}, tables: [{ name, rows, cols, cells: [{row,col,rowSpan,colSpan,text}] }] }
export function previewPlan(doc, map, plan) {
    const snap = doc.saveSnapshot();
    const errors = {};
    const out = [];
    try {
        runPlan(doc, map, plan, { onOp: (i, err) => { if (err) errors[i] = err; } });
        const touched = new Set([...(plan.ops || []).filter(o => o.on !== false).map(o => o.table),
            ...(plan.items || []).map(it => map.entries[it.id - 1]?.table).filter(Boolean)]);
        for (const t of map.tables) {
            if (!touched.has(t.name)) continue;
            try {
                const cells = gridCells(doc, t);
                for (const k of cells) {
                    const n = paraCount(doc, t, k.cellIdx);
                    const lines = [];
                    for (let p = 0; p < n; p++) lines.push(paraText(doc, t, k.cellIdx, p));
                    k.text = lines.join('\n');
                }
                out.push({ name: t.name, ...gridSize(cells), cells });
            } catch { /* 못 읽으면 그 표 미리보기만 뺌 */ }
        }
    } finally {
        doc.restoreSnapshot(snap);
        doc.discardSnapshot(snap);
    }
    return { errors, tables: out };
}

// 카드에 보일 쉬운 말
export function describe(op) {
    const at = (r, c) => `${r}줄 ${c}칸`;
    const area = o => (o.row2 && (o.row2 !== o.row || (o.col2 ?? o.col) !== o.col) ? `${at(o.row, o.col)}~${at(o.row2, o.col2 ?? o.col)}` : at(o.row, o.col));
    switch (op.op) {
    case 'add_rows': return `${op.after ? `${op.after}줄 아래에` : '맨 위에'} 줄 ${op.count || 1}개 넣기`;
    case 'add_cols': return `${op.after ? `${op.after}칸 오른쪽에` : '맨 왼쪽에'} 칸 ${op.count || 1}개 넣기`;
    case 'delete_rows': return `${op.from}${op.to && op.to !== op.from ? `~${op.to}` : ''}줄 지우기`;
    case 'delete_cols': return `${op.from}${op.to && op.to !== op.from ? `~${op.to}` : ''}칸(세로) 지우기`;
    case 'merge': return `${area(op)} 합치기`;
    case 'split': return `${at(op.row, op.col)} ${op.rows > 1 || op.cols > 1 ? `${op.rows || 1}줄 × ${op.cols || 1}칸으로 나누기` : '합친 칸 풀기'}`;
    case 'width': return `${op.col}칸 너비 ${op.mm}mm`;
    case 'height': return `${op.row}줄 높이 ${op.mm}mm`;
    case 'fill': return `${area(op)} 배경 ${op.color === 'none' ? '없애기' : op.color}`;
    case 'border': return `${area(op)} 테두리 ${{ none: '없애기', solid: '실선', dash: '긴 점선', dot: '점선', double: '이중선' }[op.line || 'solid'] || op.line}${op.thick === 'thick' ? ' 굵게' : ''}`;
    case 'write': return `${at(op.row, op.col)}에 글 넣기`;
    default: return op.op;
    }
}
