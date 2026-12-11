// 📊 엑셀 편집기 — 표 그리기 (12-11 검토 X0b: 빠르게)
// 보이는 줄 둘레만 그리고(위·아래는 빈 줄 높이로 채움), 마우스 이벤트는 표 하나에 맡김.
// 전에는 2000줄×46열이면 칸 9만 개를 다 만들고 칸마다 이벤트 4개를 달아 열기 3초·되돌리기 2.5초가 걸렸음.
import { el, clear } from '../ui.js';
import { colLetter, buildMergeLookup, XLSX_LIMITS } from './xlsxcalc.js';
import { showCellMenu } from './xlsxtools.js';

const BUFFER = 40;          // 보이는 곳 위·아래로 더 그려 두는 줄 수
const EDGE = 12;            // 그려 둔 끝에서 이만큼 가까워지면 다시 그림

export function renderGrid(ed) {
    const sh = ed.sheet();
    if (!sh) return;
    ed.bannerEl.hidden = !sh.truncated;
    const nrows = sh.rows.length, ncols = sh.rows[0]?.length || XLSX_LIMITS.DEFAULT_COLS;
    ed.mergeLook = buildMergeLookup(sh);
    ed.rowH = ed.rowH || 26;

    const corner = el('th.xlsx-corner', { title: '전체 선택 (Ctrl+A)' }, '');
    const theadRow = el('tr', corner);
    for (let c = 0; c < ncols; c++) {
        const th = el('th', { 'data-c': c }, colLetter(c));
        if (sh.colWidths[c]) th.style.width = `${sh.colWidths[c]}px`;
        th.append(el('span.xlsx-col-rz', { onmousedown: e => ed.startResize(e, c, th) }));
        theadRow.append(th);
    }
    ed.tbody = el('tbody');
    ed.tbl = el('table.xlsx-tbl', el('thead', theadRow), ed.tbody);
    wireTable(ed);
    const hadFocus = ed.keyIn && document.activeElement === ed.keyIn;
    clear(ed.gridWrap, ed.tbl);
    ed.gridWin = null;
    renderBody(ed, true);
    if (hadFocus) ed.focusGrid();   // 다시 그리면 입력칸이 빠졌다 들어오므로 키보드 자리를 되돌림
}

function wantedWindow(ed) {
    const sh = ed.sheet(), nrows = sh.rows.length, wrap = ed.gridWrap, h = ed.rowH;
    const first = Math.max(0, Math.floor(wrap.scrollTop / h) - 1);
    const count = Math.ceil((wrap.clientHeight || 900) / h) + 2;
    let start = Math.max(0, first - BUFFER), end = Math.min(nrows, first + count + BUFFER);
    // 병합이 그리는 범위 끝에 걸치면 병합 전체가 들어오게 넓힘
    for (const [r1, , r2] of sh.merges || []) {
        if (r1 < start && r2 >= start) start = r1;
        if (r1 < end && r2 >= end) end = r2 + 1;
    }
    return { start, end, first, last: first + count };
}

function spacer(ncols, px) {
    return el('tr.xlsx-spacer', el('td', { colSpan: ncols + 1, style: `height:${px}px;padding:0;border:0` }));
}

export function renderBody(ed, force = false) {
    const sh = ed.sheet();
    if (!sh || !ed.tbody) return;
    const w = wantedWindow(ed);
    const cur = ed.gridWin;
    if (!force && cur && w.first >= cur.start + (cur.start ? EDGE : 0) && w.last <= cur.end - (cur.end < sh.rows.length ? EDGE : 0)) return;
    const nrows = sh.rows.length, ncols = sh.rows[0]?.length || XLSX_LIMITS.DEFAULT_COLS;
    const { spans, hidden } = ed.mergeLook;
    ed.cellMap.clear();
    const frag = document.createDocumentFragment();
    if (w.start) frag.append(spacer(ncols, w.start * ed.rowH));
    for (let r = w.start; r < w.end; r++) {
        const tr = el('tr', el('th.xlsx-rn', { 'data-r': r }, String(r + 1)));
        for (let c = 0; c < ncols; c++) {
            const key = `${r},${c}`;
            if (hidden.has(key)) continue;
            const td = el('td.xlsx-cell', { 'data-r': r, 'data-c': c });
            const sp = spans.get(key);
            if (sp) { if (sp.rs > 1) td.rowSpan = sp.rs; if (sp.cs > 1) td.colSpan = sp.cs; }
            const txt = el('span.xlsx-cell-txt');
            td.append(txt);
            ed.applyCellLook(sh, td, txt, r, c);
            ed.cellMap.set(key, td);
            tr.append(td);
        }
        frag.append(tr);
    }
    if (w.end < nrows) frag.append(spacer(ncols, (nrows - w.end) * ed.rowH));
    clear(ed.tbody, frag);
    ed.gridWin = { start: w.start, end: w.end };
    // 실제 줄 높이를 재어 빈 줄 높이를 맞춤 (처음 한 번)
    if (!ed.rowMeasured) {
        const tr = ed.tbody.querySelector('tr:not(.xlsx-spacer)');
        const hh = tr?.getBoundingClientRect().height;
        if (hh) { ed.rowMeasured = true; if (Math.abs(hh - ed.rowH) > 0.5) { ed.rowH = hh; renderBody(ed, true); return; } }
    }
    ed.highlightSel();
}

// 칸이 보이게 스크롤 (그려 두지 않은 줄이면 먼저 그림)
export function scrollToCell(ed, r, c, block = 'nearest') {
    const wrap = ed.gridWrap, h = ed.rowH, head = 28;
    const top = r * h, bottom = top + h;
    if (block === 'center') wrap.scrollTop = Math.max(0, top - wrap.clientHeight / 2);
    else if (top < wrap.scrollTop) wrap.scrollTop = top;
    else if (bottom + head > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = bottom + head - wrap.clientHeight;
    renderBody(ed);
    ed.cellMap.get(`${r},${c}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function cellOf(t) {
    const td = t.closest?.('td.xlsx-cell');
    return td ? { r: Number(td.dataset.r), c: Number(td.dataset.c) } : null;
}

// 표 하나에 마우스 이벤트를 맡김 (칸마다 달지 않음)
function wireTable(ed) {
    const t = ed.tbl;
    const last = () => ({ r: ed.sheet().rows.length - 1, c: ed.sheet().rows[0].length - 1 });
    t.addEventListener('mousedown', e => {
        if (e.button !== 0 || e.target.classList.contains('xlsx-col-rz')) return;
        const L = last();
        if (e.target.closest('th.xlsx-corner')) { e.preventDefault(); ed.selectRange(0, 0, L.r, L.c); ed.focusGrid(); return; }
        const rn = e.target.closest('th.xlsx-rn');
        const ch = !rn && e.target.closest('thead th[data-c]');
        const cell = !rn && !ch && cellOf(e.target);
        if (rn) {
            e.preventDefault();
            const r = Number(rn.dataset.r);
            if (e.shiftKey) ed.selEnd = { r, c: L.c }; else { ed.sel = { r, c: 0 }; ed.selEnd = { r, c: L.c }; }
            ed.dragMode = 'row';
        } else if (ch) {
            e.preventDefault();
            const c = Number(ch.dataset.c);
            if (e.shiftKey) ed.selEnd = { r: L.r, c }; else { ed.sel = { r: 0, c }; ed.selEnd = { r: L.r, c }; }
            ed.dragMode = 'col';
        } else if (cell) {
            if (ed.editing && ed.editPos && ed.editPos.r === cell.r && ed.editPos.c === cell.c) return;   // 고치는 칸 안 누르기는 글자 커서 옮기기
            if (ed.editing) ed.finishEdit(true);
            if (e.shiftKey) ed.selEnd = cell; else { ed.sel = cell; ed.selEnd = { ...cell }; }
            ed.dragMode = 'cell';
        } else return;
        ed.highlightSel(); ed.syncFx(); ed.focusGrid();
    });
    t.addEventListener('mouseover', e => {
        if (!ed.dragMode) return;
        const L = last();
        if (ed.dragMode === 'cell') { const cell = cellOf(e.target); if (cell) ed.selEnd = cell; else return; }
        else if (ed.dragMode === 'row') { const rn = e.target.closest('th.xlsx-rn'); if (rn) ed.selEnd = { r: Number(rn.dataset.r), c: L.c }; else return; }
        else if (ed.dragMode === 'col') { const ch = e.target.closest('thead th[data-c]'); if (ch) ed.selEnd = { r: L.r, c: Number(ch.dataset.c) }; else return; }
        else return;
        ed.highlightSel(); ed.syncFx();
    });
    t.addEventListener('dblclick', e => {
        const cell = cellOf(e.target);
        if (!cell) return;
        if (ed.viewing) ed.setViewing(false);
        ed.startEdit(cell.r, cell.c);
    });
    t.addEventListener('contextmenu', e => {
        const cell = cellOf(e.target);
        if (cell) showCellMenu(ed, e, cell.r, cell.c);
    });
}
