// 📊 엑셀 편집기 — 표 그리기 (12-11 검토 X0b: 빠르게)
// 보이는 줄 둘레만 그리고(위·아래는 빈 줄 높이로 채움), 마우스 이벤트는 표 하나에 맡김.
// 전에는 2000줄×46열이면 칸 9만 개를 다 만들고 칸마다 이벤트 4개를 달아 열기 3초·되돌리기 2.5초가 걸렸음.
import { el, clear } from '../ui.js';
import { colLetter, buildMergeLookup, XLSX_LIMITS } from './xlsxcalc.js';
import { showCellMenu, showHeadMenu } from './xlsxtools.js';
import { canPoint, pointAt } from './xlsxfx.js';
import { layoutSnap, afterResize, unhideOne } from './xlsxlayout.js';
import { showFilterBar } from './xlsxsort.js';
import * as CMT from './xlsxcomment.js';

const HID = 5;              // 숨긴 줄·열은 이 너비(px)의 가는 띠로 (엑셀의 겹친 선 자리)
const BUFFER = 40;          // 보이는 곳 위·아래로 더 그려 두는 줄 수
const EDGE = 12;            // 그려 둔 끝에서 이만큼 가까워지면 다시 그림
const RN_W = 42, COL_W = 96; // 줄 번호 칸·기본 열 너비(px, xlsxedit.css 와 같음)

export function renderGrid(ed) {
    const sh = ed.sheet();
    if (!sh) return;
    ed.bannerEl.hidden = !sh.truncated;
    showFilterBar(ed);
    const nrows = sh.rows.length, ncols = sh.rows[0]?.length || XLSX_LIMITS.DEFAULT_COLS;
    ed.mergeLook = buildMergeLookup(sh);
    ed.rowH = ed.rowH || 26;
    setupFreeze(ed, sh, nrows, ncols);

    const corner = el('th.xlsx-corner', { title: '전체 선택 (Ctrl+A)' }, '');
    const theadRow = el('tr', corner);
    for (let c = 0; c < ncols; c++) {
        const hid = sh.hiddenCols?.has(c);
        const th = el(`th${hid ? '.xlsx-hidc' : ''}`, { 'data-c': c, title: hid ? `${colLetter(c)} 열 (숨김 · 두 번 누르면 보이기)` : null }, hid ? '' : colLetter(c));
        if (hid) th.style.width = `${HID}px`;
        else if (sh.colWidths[c]) th.style.width = `${sh.colWidths[c]}px`;
        if (c < ed.fz.c) { th.classList.add('xlsx-fzc'); th.style.left = `${ed.fzLeft[c]}px`; }
        th.append(el('span.xlsx-col-rz', { onmousedown: e => ed.startResize(e, c, th) }));
        theadRow.append(th);
    }
    ed.tbody = el('tbody');
    ed.tbl = el('table.xlsx-tbl', el('thead', theadRow), ed.tbody);
    // 표 너비를 열 너비의 합으로 못 박음: 'max-content' 면 그려 둔 줄의 긴 글에 따라 열이 넓어졌다 좁아졌다 해서
    // 스크롤할 때 열이 흔들리고 고정한 열 자리가 어긋남 (X3)
    let total = RN_W;
    for (let c = 0; c < ncols; c++) total += sh.hiddenCols?.has(c) ? HID : (sh.colWidths[c] || COL_W);
    ed.tbl.style.width = `${total}px`;
    wireTable(ed);
    const hadFocus = ed.keyIn && document.activeElement === ed.keyIn;
    clear(ed.gridWrap, ed.tbl);
    ed.fzTop = ed.tbl.tHead.offsetHeight || 26;   // 고정한 줄은 머리줄 바로 아래부터
    if (ed.fz.c) measureFrozenCols(ed, theadRow);
    ed.gridWin = null;
    buildTops(ed);
    renderBody(ed, true);
    if (hadFocus) ed.focusGrid();   // 다시 그리면 입력칸이 빠졌다 들어오므로 키보드 자리를 되돌림
}

// X2: 줄마다 높이가 다를 수 있음(숨긴 줄·높이를 정한 줄) → 줄 r 의 위치를 미리 더해 둠
export function rowPx(ed, sh, r) {
    if (sh.filterHidden?.has(r)) return 0;   // 필터로 가린 줄은 아예 안 보임 (X4)
    if (sh.hiddenRows?.has(r)) return HID;
    const ht = sh.rowHt?.[r];
    return ht > ed.rowH ? ht : ed.rowH;   // 기본보다 낮은 줄은 글자가 잘리지 않게 기본 높이로
}

// 줄 바꿈·큰 글자로 정한 높이보다 커진 줄: 그려진 높이를 재어 두고 위·아래 빈 줄 높이에 넣음 (안 그러면 스크롤 자리가 어긋남)
export function measureRows(ed) {
    const sh = ed.sheet(), auto = sh.autoPx = sh.autoPx || {};
    if (!ed.tbody?.offsetParent) return;
    let changed = false;
    for (const tr of ed.tbody.querySelectorAll('tr:not(.xlsx-spacer)')) {
        const r = Number(tr.firstChild.dataset.r), h = tr.getBoundingClientRect().height, big = h > rowPx(ed, sh, r) + 1 ? h : 0;
        if (Math.abs((auto[r] || 0) - big) <= 1) continue;
        if (big) auto[r] = big; else delete auto[r];
        changed = true;
    }
    if (!changed) return;
    buildTops(ed);
    const w = ed.gridWin, n = sh.rows.length, F = ed.fz.r;
    const [a, b] = [ed.tbody.querySelector('.xlsx-spacer.top'), ed.tbody.querySelector('.xlsx-spacer.end')];
    if (a) a.firstChild.style.height = `${ed.rowTops[w.start] - ed.rowTops[F]}px`;
    if (b) b.firstChild.style.height = `${ed.rowTops[n] - ed.rowTops[w.end]}px`;
}

export function buildTops(ed) {
    const sh = ed.sheet(), n = sh.rows.length;
    const tops = new Float64Array(n + 1);
    for (let r = 0; r < n; r++) {
        const px = rowPx(ed, sh, r);
        tops[r + 1] = tops[r] + (px > HID ? Math.max(px, sh.autoPx?.[r] || 0) : px);
    }
    ed.rowTops = tops;
}

function rowAt(tops, y) {   // y 위치에 있는 줄 번호 (이분 찾기)
    let lo = 0, hi = tops.length - 2;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (tops[mid] <= y) lo = mid; else hi = mid - 1; }
    return Math.max(0, lo);
}

// X3 틀 고정: 고정한 열의 왼쪽 자리(px), 고정 줄에서 시작해 아래로 걸친 병합의 가려진 칸(빈 칸으로 그림)
function setupFreeze(ed, sh, nrows, ncols) {
    const [fr, fc] = sh.freeze || [0, 0];
    ed.fz = { r: Math.max(0, Math.min(fr, nrows - 1)), c: Math.max(0, Math.min(fc, ncols - 1)) };
    ed.fzLeft = [];
    let x = RN_W;
    for (let c = 0; c < ed.fz.c; c++) { ed.fzLeft[c] = x; x += sh.hiddenCols?.has(c) ? HID : (sh.colWidths[c] || COL_W); }
    ed.fzOrphans = new Set();
    for (const [r1, c1, r2, c2] of sh.merges || []) {
        if (r1 < ed.fz.r && r2 >= ed.fz.r) for (let r = ed.fz.r; r <= r2; r++) for (let c = c1; c <= c2; c++) ed.fzOrphans.add(`${r},${c}`);
    }
}

function wantedWindow(ed) {
    const sh = ed.sheet(), nrows = sh.rows.length, wrap = ed.gridWrap, tops = ed.rowTops, F = ed.fz?.r || 0;
    const first = Math.max(F, rowAt(tops, wrap.scrollTop + tops[F]) - 1);
    const lastRow = rowAt(tops, wrap.scrollTop + (wrap.clientHeight || 900)) + 1;
    const count = lastRow - first + 1;
    let start = Math.max(F, first - BUFFER), end = Math.min(nrows, first + count + BUFFER);
    // 병합이 그리는 범위 끝에 걸치면 병합 전체가 들어오게 넓힘 (고정 줄에서 시작한 병합은 빼고)
    for (const [r1, , r2] of sh.merges || []) {
        if (r1 >= F && r1 < start && r2 >= start) start = r1;
        if (r1 < end && r2 >= end) end = r2 + 1;
    }
    return { start, end, first, last: Math.min(nrows, first + count) };   // 끝 줄에서는 다시 그릴 것이 없음
}

function spacer(ncols, px, where) {
    return el(`tr.xlsx-spacer.${where}`, el('td', { colSpan: ncols + 1, style: `height:${px}px;padding:0;border:0` }));
}

export function renderBody(ed, force = false) { ed.withCalc(() => drawBody(ed, force)); }

function drawBody(ed, force) {
    const sh = ed.sheet();
    if (!sh || !ed.tbody) return;
    const w = wantedWindow(ed);
    const cur = ed.gridWin;
    if (!force && cur && w.first >= cur.start + (cur.start ? EDGE : 0) && w.last <= cur.end - (cur.end < sh.rows.length ? EDGE : 0)) return;
    const nrows = sh.rows.length, ncols = sh.rows[0]?.length || XLSX_LIMITS.DEFAULT_COLS;
    ed.cellMap.clear();
    const frag = document.createDocumentFragment();
    const tops = ed.rowTops, F = ed.fz.r;
    for (let r = 0; r < F; r++) frag.append(buildRow(ed, sh, r, ncols, true));
    if (w.start > F) frag.append(spacer(ncols, tops[w.start] - tops[F], 'top'));
    for (let r = w.start; r < w.end; r++) frag.append(buildRow(ed, sh, r, ncols, false));
    if (w.end < nrows) frag.append(spacer(ncols, tops[nrows] - tops[w.end], 'end'));
    clear(ed.tbody, frag);
    if (F) placeFrozenRows(ed);
    ed.gridWin = { start: w.start, end: w.end };
    // 실제 줄 높이를 재어 빈 줄 높이를 맞춤 (처음 한 번)
    if (!ed.rowMeasured) {
        const hs = [...ed.tbody.querySelectorAll('tr:not(.xlsx-spacer):not(.xlsx-hidr):not(.xlsx-filr)')].map(tr => tr.getBoundingClientRect().height);
        const hh = hs.length ? Math.min(...hs) : 0;   // 첫 줄은 큰 제목일 수 있어 가장 낮은 줄로
        if (hh) { ed.rowMeasured = true; if (Math.abs(hh - ed.rowH) > 0.5) { ed.rowH = hh; buildTops(ed); renderBody(ed, true); return; } }
    }
    measureRows(ed);
    ed.highlightSel();
}

// 고정 열의 붙는 자리: 그려진 열 너비로 (글이 긴 열은 정한 너비보다 넓게 그려질 수 있음)
function measureFrozenCols(ed, theadRow) {
    const ths = theadRow.children;
    let x = ths[0].getBoundingClientRect().width;
    if (!x) return;
    for (let c = 0; c < ed.fz.c; c++) {
        ed.fzLeft[c] = x; ths[c + 1].style.left = `${x}px`;
        x += ths[c + 1].getBoundingClientRect().width;
    }
    ed.fzRight = x;
}

// 고정 줄의 붙는 자리를 실제 높이로 다시 잼 (줄 높이 셈과 그려진 높이가 1~2px 달라도 겹치지 않게)
function placeFrozenRows(ed) {
    let y = ed.tbl.tHead.getBoundingClientRect().height;
    if (!y) return;
    for (const tr of ed.tbody.querySelectorAll('tr.xlsx-fzr')) {
        tr.style.setProperty('--fzt', `${y}px`);
        y += tr.getBoundingClientRect().height;
    }
}

function buildRow(ed, sh, r, ncols, frozen) {
    const { spans, hidden } = ed.mergeLook, F = ed.fz.r, FC = ed.fz.c;
    const hidR = sh.hiddenRows?.has(r), px = rowPx(ed, sh, r);
    const rn = el('th.xlsx-rn', { 'data-r': r, title: hidR ? `${r + 1}줄 (숨김 · 두 번 누르면 보이기)` : null }, hidR ? '' : String(r + 1));
    if (!hidR) rn.append(el('span.xlsx-row-rz'));
    const tr = el(`tr${hidR ? '.xlsx-hidr' : ''}${sh.filterHidden?.has(r) ? '.xlsx-filr' : ''}${frozen ? '.xlsx-fzr' : ''}${frozen && r === F - 1 ? '.xlsx-fzlast' : ''}`, rn);
    if (px !== ed.rowH) tr.style.setProperty('--rh', `${px}px`);
    if (frozen) tr.style.setProperty('--fzt', `${ed.fzTop + ed.rowTops[r]}px`);
    for (let c = 0; c < ncols; c++) {
        const key = `${r},${c}`;
        if (hidden.has(key) && !ed.fzOrphans.has(key)) continue;
        const td = el(`td.xlsx-cell${sh.hiddenCols?.has(c) ? '.xlsx-hidc' : ''}`, { 'data-r': r, 'data-c': c });
        const sp = spans.get(key);
        if (sp) {
            const rs = frozen ? Math.min(sp.rs, F - r) : sp.rs;   // 고정 줄 밖으로 걸친 병합은 고정 줄 안에서만
            if (rs > 1) td.rowSpan = rs;
            if (sp.cs > 1) td.colSpan = sp.cs;
        }
        if (c < FC) { td.classList.add('xlsx-fzc'); td.style.left = `${ed.fzLeft[c]}px`; if (c + (sp?.cs || 1) >= FC) td.classList.add('xlsx-fzcl'); }
        const txt = el('span.xlsx-cell-txt');
        td.append(txt);
        ed.applyCellLook(sh, td, txt, r, c);
        ed.cellMap.set(key, td);
        tr.append(td);
    }
    return tr;
}

// 칸이 보이게 스크롤 (그려 두지 않은 줄이면 먼저 그림)
export function scrollToCell(ed, r, c, block = 'nearest') {
    const wrap = ed.gridWrap, tops = ed.rowTops, F = ed.fz?.r || 0, head = 28 + tops[F];
    const top = tops[r] - tops[F], bottom = tops[r + 1] - tops[F];
    if (r < F) { /* 고정한 줄은 늘 보임 */ }
    else if (block === 'center') wrap.scrollTop = Math.max(0, top - wrap.clientHeight / 2);
    else if (top < wrap.scrollTop) wrap.scrollTop = top;
    else if (bottom + head > wrap.scrollTop + wrap.clientHeight) wrap.scrollTop = bottom + head - wrap.clientHeight;
    renderBody(ed);
    const td = ed.cellMap.get(`${r},${c}`);
    if (!td || c < (ed.fz?.c || 0)) return;
    td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const fzRight = ed.fz?.c ? ed.fzRight || ed.fzLeft[ed.fz.c - 1] + COL_W : RN_W;   // 고정한 열 뒤로 숨지 않게
    const gap = wrap.getBoundingClientRect().left + fzRight - td.getBoundingClientRect().left;
    if (gap > 0) wrap.scrollLeft -= gap;
}

// 12-21 선생님 사진(I 열 왼쪽에 1~6 이 겹쳐 보임): 가로로 밀다 멈추면 열이 줄 번호·고정 열 밑에 반쯤 걸려 그 열 글이 비죽 보임
// → 엑셀처럼 멈춘 뒤 열 경계에 맞춤. 왼쪽으로 밀었으면 걸린 열을 다 보이게, 오른쪽으로 밀었으면 넘김
export function snapColumns(ed) {
    const wrap = ed.gridWrap, x = wrap.scrollLeft, dir = x - (ed.lastLeft ?? 0);
    ed.lastLeft = x;
    if (x < 1 || ed.editing || ed.dragMode || !ed.tbl) return;
    const ths = [...ed.tbl.querySelectorAll('thead th[data-c]')].slice(ed.fz?.c || 0);
    const base = ths[0]?.offsetLeft ?? 0;
    for (const th of ths) {
        const a = th.offsetLeft - base, b = a + th.offsetWidth;
        if (b <= x + 1) continue;
        if (x - a > 1) wrap.scrollLeft = dir < 0 ? a : b;
        return;
    }
}

export function watchColumnSnap(ed) {   // 손을 뗀 뒤(scrollend) 한 번만 — 없는 브라우저는 잠깐 멈추면
    const end = 'onscrollend' in window;
    ed.gridWrap.addEventListener(end ? 'scrollend' : 'scroll', () => { clearTimeout(ed.snapT); ed.snapT = setTimeout(() => snapColumns(ed), end ? 0 : 160); });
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
        if (e.target.classList.contains('xlsx-row-rz')) return startRowResize(ed, e, Number(e.target.closest('th').dataset.r), e.target.closest('tr'));
        if (CMT.down(ed, e)) return;   // 댓글로 고치기: 고른 뒤 댓글 칸을 띄움
        const L = last(), at = cellOf(e.target);
        if (!(at && canPoint(ed))) ed.leaveFx();   // 수식 줄에 쓰던 것은 칸을 옮기기 전에 원래 칸에 넣음
        if (e.target.closest('th.xlsx-corner')) { e.preventDefault(); ed.selectRange(0, 0, L.r, L.c); ed.focusGrid(); return; }
        const rn = e.target.closest('th.xlsx-rn');
        const ch = !rn && e.target.closest('thead th[data-c]');
        const cell = !rn && !ch && at;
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
            if (canPoint(ed)) { e.preventDefault(); pointAt(ed, cell.r, cell.c, e.shiftKey); ed.dragMode = 'ref'; return; }   // 수식 쓰는 중: 칸 주소 넣기 (X5b)
            if (ed.editing) ed.finishEdit(true);
            if (e.shiftKey) ed.selEnd = cell; else { ed.sel = cell; ed.selEnd = { ...cell }; }
            ed.dragMode = 'cell';
        } else return;
        ed.highlightSel(); ed.syncFx(); ed.focusGrid();
    });
    t.addEventListener('mouseover', e => {
        if (!ed.dragMode) return;
        const L = last();
        if (ed.dragMode === 'ref') { const cell = cellOf(e.target); if (cell) pointAt(ed, cell.r, cell.c, true); return; }
        if (ed.dragMode === 'cell') { const cell = cellOf(e.target); if (cell) ed.selEnd = cell; else return; }
        else if (ed.dragMode === 'row') { const rn = e.target.closest('th.xlsx-rn'); if (rn) ed.selEnd = { r: Number(rn.dataset.r), c: L.c }; else return; }
        else if (ed.dragMode === 'col') { const ch = e.target.closest('thead th[data-c]'); if (ch) ed.selEnd = { r: L.r, c: Number(ch.dataset.c) }; else return; }
        else return;
        ed.highlightSel(); ed.syncFx();
    });
    t.addEventListener('dblclick', e => {
        // 숨긴 줄·열의 가는 띠를 두 번 누르면 다시 보이기 (X3)
        const hidR = e.target.closest('tr.xlsx-hidr > th.xlsx-rn'), hidC = e.target.closest('thead th.xlsx-hidc');
        if (hidR || hidC) { if (ed.viewing) return ed.viewHint(); return unhideOne(ed, hidR ? 'row' : 'col', Number(hidR ? hidR.dataset.r : hidC.dataset.c)); }
        const cell = cellOf(e.target);
        if (!cell || CMT.isOn(ed)) return;
        if (ed.viewing) ed.setViewing(false);
        ed.startEdit(cell.r, cell.c);
    });
    t.addEventListener('contextmenu', e => {
        const cell = cellOf(e.target);
        if (cell) return showCellMenu(ed, e, cell.r, cell.c);
        const rn = e.target.closest('th.xlsx-rn'), ch = !rn && e.target.closest('thead th[data-c]');
        if (rn) showHeadMenu(ed, e, 'row', Number(rn.dataset.r));
        else if (ch) showHeadMenu(ed, e, 'col', Number(ch.dataset.c));
    });
}

// 줄 번호 아래 끝을 끌어 줄 높이 바꾸기 (X3, 기본 높이보다 낮게는 안 줄임)
function startRowResize(ed, e, r, tr) {
    e.preventDefault(); e.stopPropagation();
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), snap = layoutSnap(sh), y0 = e.clientY, h0 = rowPx(ed, sh, r);
    let moved = false;
    const onMove = ev => {
        moved = true;
        const h = Math.max(Math.round(ed.rowH), Math.min(540, Math.round(h0 + ev.clientY - y0)));
        sh.rowHt[r] = h; tr.style.setProperty('--rh', `${h}px`);
    };
    const onUp = () => {
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
        if (moved) { afterResize(ed, snap); renderGrid(ed); }
    };
    document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
}
