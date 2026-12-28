// 📊 엑셀 편집기 — 엑셀처럼: 단축키·채우기 핸들·다시 하기·붙여넣기(앱 안 수식 주소 옮김, 한글 표)·한글 바로 입력
import { el, toast, guarded } from '../ui.js';
import { XLSX_LIMITS, rangeToTsv, shownRows } from './xlsxcalc.js';
import { shiftFormula, fillSeries, dataEdge, lastUsed, todayText, nowTimeText, htmlTableToRows, parseTsv } from './xlsxref.js';
import { cutActive, followMoved, moveRefs } from './xlsxmove.js';
import { autoFunc } from './xlsxtools.js';
import { toggleProp, setProp, openFormatDialog } from './xlsxfmtui.js';

const FMT_KEYS = { Digit1: '#,##0.00', Digit3: 'yyyy-mm-dd', Digit5: '0%', Digit4: '#,##0' };
import { scrollToCell } from './xlsxgrid.js';
import { fmtUndo, effStyle, baseXf, timeInput, dateNf, parsePasted } from './xlsxfmt.js';
import { layoutUndo, hideSel } from './xlsxlayout.js';
import { openFind } from './xlsxfind.js';
import { structUndo, structKey } from './xlsxstruct.js';
import { sheetsUndo } from './xlsxsheets.js';
import { saveAsXlsx } from './saveas.js';
import * as CMT from './xlsxcomment.js';

const { MAX_ROWS, MAX_COLS } = XLSX_LIMITS;
const PAGE_ROWS = 20;

function mergeHidden(sh, r, c) {
    return (sh.merges || []).some(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2 && (r !== r1 || c !== c1));
}

// 끝 줄·끝 열에서 한 칸 더 가면 표를 늘림 (엑셀처럼 이어 씀). 안 늘리면 Enter 를 쳐도 같은 칸에 머물러 다음 값이 앞 값을 덮어씀.
export function growSheet(ed, r, c) {
    const sh = ed.sheet(), nr = sh.rows.length, nc = sh.rows[0].length;
    if (r < nr && c < nc) return;
    if (ed.viewing) return;
    if (sh.truncated || r >= MAX_ROWS || c >= MAX_COLS) { toast('이 편집기에서 쓸 수 있는 마지막 칸이에요. 더 쓰려면 엑셀에서 열어 주세요', 'error', 4000); return; }
    if (c >= nc) { const w = Math.min(MAX_COLS, c + 6); sh.rows.forEach(row => { while (row.length < w) row.push(''); }); }
    if (r >= nr) { const h = Math.min(MAX_ROWS, r + 30), w = sh.rows[0].length; while (sh.rows.length < h) sh.rows.push(Array(w).fill('')); }
    ed.renderGrid();
}

// Ctrl+S: 칸에 쓰는 중·막대 단추·시트 탭 어디에 초점이 있어도 이 문서를 저장 (안 그러면 브라우저 저장 창이 뜸). 다른 문서·팝업 안은 그쪽 몫
export function xlsxSaveKey(ed) {
    const onKey = e => {
        if (!ed.pane.isConnected) return document.removeEventListener('keydown', onKey, true);
        if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== 'KeyS' || e.defaultPrevented) return;
        const other = e.target.closest?.('.hwp-wrap, .modal');
        if (!ed.pane.offsetParent || (other && !ed.pane.contains(other))) return;
        e.preventDefault(); e.stopPropagation();
        if (ed.viewing) return;
        const typing = ed.editing ? ed.editInp : document.activeElement === ed.fxInp ? ed.fxInp : null;
        typing?.blur();   // 쓰던 글(한글 조합 중인 글자까지)을 칸에 넣고 저장
        if (typing) ed.focusGrid();
        if (ed.dirty || ed.gridWrap.contains(e.target)) guarded(() => ed.save())();
    };
    document.addEventListener('keydown', onKey, true);
}

// 막대 단추·시트 탭·크기 고르기를 누른 뒤 글자와 방향키가 바로 표로 가게 (엑셀처럼, 12-25 기능 검증)
// 창·색 판이 떴거나 다른 입력칸으로 갔으면 그대로. 글쇠(Tab·Enter)로 누른 단추는 자리를 지킴
export function toGrid(ed) {
    setTimeout(() => {
        const at = document.activeElement;
        if (ed.viewing || ed.editing || !ed.pane.isConnected || !ed.pane.offsetParent || document.querySelector('.modal')) return;
        if (at === document.body || (at?.matches('button, select') && (ed.panel.contains(at) || ed.sheetBar.contains(at)))) ed.focusGrid();
    }, 0);
}
export function backToGrid(ed) {
    const back = e => {
        if (e.type === 'click' ? e.detail && e.target.closest('button') : e.target.matches('select')) toGrid(ed);
    };
    for (const box of [ed.panel, ed.sheetBar]) for (const type of ['click', 'change']) box.addEventListener(type, back);
}

// 칸 여러 개 한꺼번에 쓰기 (되돌리기 한 번). list: [{r, c, v, f?, nf?}] — nf 는 붙인 글을 숫자로 읽었을 때의 표시 형식(1,200·15%), f 는 복사해 온 칸의 서식 전부(바탕 번호 xf 포함, 엑셀처럼 그 칸 서식을 바꿈 12-28). 줄·열이 모자라면 늘림. 잠금 칸은 건너뜀.
export function writeCells(ed, list, { select = true, visibleOnly = false } = {}) {
    if (ed.viewing) { ed.viewHint(); return 0; }
    const sh = ed.sheet(), entries = [], fmts = [];
    let skipped = 0, merged = 0, maxR = -1, maxC = -1, grew = false;
    const sameLook = (r, c, f) => {   // 붙일 서식이 지금 모양과 같으면 기록하지 않음
        const k = `${r},${c}`, was = sh.fmt?.[k], now = effStyle(ed, sh, r, c);
        sh.fmt = sh.fmt || {}; sh.fmt[k] = f;
        const same = JSON.stringify(effStyle(ed, sh, r, c)) === JSON.stringify(now);
        if (was) sh.fmt[k] = was; else delete sh.fmt[k];
        return same;
    };
    for (const { r, c, v, f, nf } of list) {
        if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS) continue;
        while (r >= sh.rows.length) { sh.rows.push(Array(sh.rows[0].length).fill('')); grew = true; }
        if (c >= sh.rows[0].length) { sh.rows.forEach(row => { while (row.length <= c) row.push(''); }); grew = true; }
        if (visibleOnly && sh.filterHidden?.has(r)) continue;   // 필터로 가린 줄은 건너뜀 (엑셀처럼, X4)
        if (ed.isLocked(r, c)) { skipped++; continue; }
        if (mergeHidden(sh, r, c)) { merged++; continue; }   // 엑셀처럼 병합으로 가려진 칸에는 안 씀
        const prev = sh.rows[r][c] ?? '', next = String(v ?? '');
        maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
        const k = `${r},${c}`, look = f && !sameLook(r, c, f);
        if (look) { fmts.push({ k, f: sh.fmt[k] }); sh.fmt[k] = JSON.parse(JSON.stringify(f)); }
        if (prev === next) { if (look && !grew) ed.refreshCell(r, c); continue; }
        entries.push({ r, c, prev });
        sh.rows[r][c] = next;
        const has = effStyle(ed, sh, r, c).nf, give = nf || dateNf(next);
        if (give && next && (!has || has === 'General' || (nf?.endsWith('%') && !/[%@]/.test(has)))) {
            sh.fmt = sh.fmt || {};
            if (!look) fmts.push({ k, f: sh.fmt[k] });
            sh.fmt[k] = { ...(sh.fmt[k] || {}), nf: give };
        }
        if (!grew) ed.refreshCell(r, c);
    }
    if (skipped) toast(`잠금 칸 ${skipped}개는 건너뛰었습니다 (엑셀에서 고쳐 주세요)`, 'error');
    else if (merged) toast(`병합된 칸 ${merged}개는 건너뛰었습니다 (병합 첫 칸에만 써져요)`);
    if (!entries.length && !fmts.length) return 0;
    ed.pushUndo(!entries.length ? { kind: 'fmt', prev: fmts } : fmts.length ? { kind: 'multi', items: [{ kind: 'cells', entries }, { kind: 'fmt', prev: fmts }] } : entries);
    if (fmts.length) ed.onFmtChange?.();
    if (grew) ed.renderGrid(); else ed.refreshFormulaCells();
    if (select && maxR >= 0) { ed.selEnd = { r: Math.max(maxR, ed.selEnd.r), c: Math.max(maxC, ed.selEnd.c) }; }
    ed.highlightSel(); ed.syncFx(); ed.markDirty();
    return entries.length || fmts.length;
}

// 되돌리기·다시 하기: 한쪽 더미에서 꺼내 반대쪽 더미에 '반대로 할 일'을 넣음.
// 기록 하나 = 한 동작. kind 가 없거나 'cells' 면 칸 값({r, c, prev}) 묶음,
// 그 밖 종류(서식·병합·열 너비·숨김·줄 넣기 …)는 UNDO_KINDS 에 '되돌리고 반대 기록을 돌려주는' 함수를 더함 (X0b 틀, X2~X6 이 씀).
export const UNDO_KINDS = {
    cells(ed, item) {
        const sh = item.si === undefined ? ed.sheet() : ed.sheets[item.si], back = [];   // si: 다른 시트 수식을 고친 기록(잘라내 붙이기)
        for (const { r, c, prev } of item.entries) {
            if (!sh.rows[r] || c >= sh.rows[r].length) continue;
            back.push({ r, c, prev: sh.rows[r][c] });
            sh.rows[r][c] = prev;
        }
        return { ...item, entries: back };
    },
    fmt: fmtUndo,   // X2 칸 서식
    layout: layoutUndo,   // X3 열 너비·줄 높이·숨김·틀 고정·병합
    struct: structUndo,   // X6 줄·열 넣기/지우기
    sheets: sheetsUndo,   // 시트 더하기·지우기·이름
    multi(ed, item) {   // 한 동작 안의 여러 기록(값 + 형식 등): 거꾸로 되돌리고 반대 기록도 거꾸로
        const back = [...item.items].reverse().map(it => UNDO_KINDS[it.kind || 'cells'](ed, it));
        return { ...item, items: back.reverse() };
    },
};

export function historyStep(ed, redo = false) {
    if (ed.viewing) return;
    const from = redo ? ed.redoStack : ed.undoStack, to = redo ? ed.undoStack : ed.redoStack;
    const last = from.pop();
    if (!last) return toast(redo ? '다시 할 것이 없어요' : '되돌릴 것이 없어요');
    ed.active = Math.min(last.sheetIdx, ed.sheets.length - 1);
    const run = UNDO_KINDS[last.kind || 'cells'];
    if (!run) return;
    to.push({ ...run(ed, last), no: last.no });   // 번호를 이어 줘야 '저장한 때'로 돌아왔는지 앎 (xlsxsave.js)
    if (!['fmt', 'layout'].includes(last.kind)) ed.valuesTouched = true;   // 못 계산하는 수식의 옛 값은 흐리게
    const sh = ed.sheet(), fit = p => ({ r: Math.min(p.r, sh.rows.length - 1), c: Math.min(p.c, sh.rows[0].length - 1) });
    ed.sel = fit(ed.sel); ed.selEnd = fit(ed.selEnd);   // 더 작은 시트로 넘어왔을 때 없는 칸을 고르고 있지 않게
    ed.markDirty();
    ed.renderSheets(); ed.renderGrid(); ed.syncFx();
    if (ed.redoBtn) ed.redoBtn.disabled = !ed.redoStack.length;
}

// 복사: 시스템 클립보드에는 보이는 값, 앱 안에는 수식 그대로 기억(붙여넣을 때 주소를 옮기려고)
export async function copyRange(ed) {
    const sh = ed.sheet(), b = ed.bounds();
    const tsv = rangeToTsv(sh, b, (s, r, c) => ed.displayValue(s, r, c));
    const raw = [];
    const from = shownRows(sh, b.r1, b.r2);   // 필터로 가린 줄(다른 학생)은 안 실음 (엑셀처럼)
    for (const r of from) raw.push(sh.rows[r].slice(b.c1, b.c2 + 1));
    // 칸 서식(바탕색·굵게·테두리·형식)도 기억. 바탕 번호(xf)를 같이 실어 어느 칸에 붙여도 같은 모양 (정렬 xlsxsort.js 와 같은 방식)
    const fmts = from.map(r => sh.rows[r].slice(b.c1, b.c2 + 1).map((_, i) => ({ ...JSON.parse(JSON.stringify(sh.fmt?.[`${r},${b.c1 + i}`] || {})), xf: baseXf(sh, r, b.c1 + i) })));
    ed.clip = { text: tsv, raw, fmts, from, c1: b.c1 };
    // K2(12-15): HTML 표도 실어 한글 편집기·한컴에 붙이면 표가 됨 (엑셀처럼)
    const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])).replace(/\n/g, '<br>');
    let html = '<table border="1" cellspacing="0" style="border-collapse:collapse;">';
    for (const r of from) {
        html += '<tr>';
        for (let c = b.c1; c <= b.c2; c++) html += `<td>${esc(ed.displayValue(sh, r, c))}</td>`;
        html += '</tr>';
    }
    html += '</table>';
    try {
        if (typeof ClipboardItem === 'undefined') throw new Error('글만');
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([tsv], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
        toast('복사했습니다');
    } catch {
        try { await navigator.clipboard.writeText(tsv); toast('복사했습니다'); } catch { toast('Ctrl+C 로 복사해 주세요'); }
    }
}

// 잘라내기: 붙일 때 '옮기기'로 다룰 수 있게 어디서 잘랐는지 기억 (xlsxmove.js)
export function cutRange(ed) {
    if (ed.viewing) return ed.viewHint();
    const top = ed.undoStack.at(-1);
    copyRange(ed);
    ed.clearRange();
    const item = ed.undoStack.at(-1);
    if (item && item !== top) ed.clip.cut = { no: item.no, si: ed.active, name: ed.sheet().name };
}

const norm = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\n$/, '');

export function onPaste(ed, e) {
    if (ed.editing) return;
    e.preventDefault();
    if (ed.viewing) return ed.viewHint();
    const text = e.clipboardData?.getData('text/plain') || '';
    const html = e.clipboardData?.getData('text/html') || '';
    let rows = null, fromApp = false;
    if (ed.clip && text && norm(text) === norm(ed.clip.text)) { rows = ed.clip.raw; fromApp = true; }
    else if (/<table/i.test(html) && !/office:excel|google-sheets-html-origin/i.test(html)) {
        // 한글·워드·웹 표: 칸 나눔을 HTML 표에서 읽음 (글로만 붙이면 한 칸에 다 들어감)
        rows = htmlTableToRows(new DOMParser().parseFromString(html, 'text/html'));
    }
    if (!rows && text) rows = parseTsv(text);
    if (!rows?.length) return;
    pasteRows(ed, rows, fromApp);
}

function pasteRows(ed, rows, fromApp) {
    const b = ed.bounds(), h = rows.length, w = Math.max(...rows.map(r => r.length));
    if (fromApp && cutActive(ed)) return pasteMoved(ed, b.r1, b.c1, h, w);
    // 잘라낸 것을 한 번 더 붙이면 옮긴 자리에서 복사한 것처럼
    const { after, cut } = ed.clip || {}, clip = after && ed.undoStack.some(x => x.no === cut.done) ? after : ed.clip;
    if (fromApp) rows = clip.raw;
    // 엑셀처럼: 선택 범위가 복사한 크기의 배수면 되풀이해 채움(칸 하나 복사 → 범위 전체)
    const reps = (span, n) => (span > n && span % n === 0 ? span / n : 1);
    const ry = reps(b.r2 - b.r1 + 1, h), rx = reps(b.c2 - b.c1 + 1, w);
    const list = [];
    for (let iy = 0; iy < ry; iy++) for (let ix = 0; ix < rx; ix++) {
        for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) {
            const r = b.r1 + iy * h + dr, c = b.c1 + ix * w + dc;
            let v = rows[dr][dc] ?? '';
            if (fromApp && v.startsWith('=')) v = shiftFormula(v, r - clip.from[dr], c - (clip.c1 + dc));
            // 바깥에서 온 '1,200'·'15%' 는 손으로 친 것처럼 숫자로 ('텍스트' 형식 칸이면 글 그대로)
            const got = !fromApp && effStyle(ed, ed.sheet(), r, c).nf !== '@' ? parsePasted(v) : { v };
            list.push({ r, c, v: got.v, nf: got.nf, f: fromApp ? clip.fmts[dr][dc] : null });
        }
    }
    ed.sel = { r: b.r1, c: b.c1 }; ed.selEnd = { r: b.r1, c: b.c1 };
    writeCells(ed, list);
}

// 잘라낸 것 붙이기 = 옮기기: 수식 주소를 밀지 않고, 옮긴 칸을 가리키던 수식이 새 자리를 따라감 (엑셀처럼, 12-24 기능 검증)
function pasteMoved(ed, r0, c0, h, w) {
    const { raw, fmts, from, c1, cut } = ed.clip, name = ed.sheet().name, si = ed.active;
    const whole = from.at(-1) - from[0] === h - 1;   // 필터로 가린 줄이 끼었으면 줄마다 옮긴 거리가 달라 주소는 그대로만 둠
    const mv = { src: cut.name, dst: name, r1: from[0], c1, r2: from[0] + h - 1, c2: c1 + w - 1, dr: r0 - from[0], dc: c0 - c1 };
    const list = [];
    for (let dr = 0; dr < h; dr++) for (let dc = 0; dc < w; dc++) {
        const v = raw[dr][dc] ?? '';
        list.push({ r: r0 + dr, c: c0 + dc, v: whole ? moveRefs(v, mv, cut.name, name) : v, f: fmts[dr][dc] });
    }
    ed.sel = { r: r0, c: c0 }; ed.selEnd = { r: r0, c: c0 };
    if (!writeCells(ed, list)) return;
    const items = whole ? followMoved(ed.sheets, mv, (i, r, c) => i === si && r >= r0 && r < r0 + h && c >= c0 && c < c0 + w) : [];
    if (items.length) {
        const last = ed.undoStack.pop();
        ed.pushUndo({ kind: 'multi', items: [last, ...items.map(it => ({ kind: 'cells', ...it }))] });
        ed.refreshFormulaCells(); ed.syncFx();
    }
    cut.done = ed.undoStack.at(-1).no;
    ed.clip.after = { raw: raw.map((row, dr) => row.map((_, dc) => list[dr * w + dc].v)), fmts, from: from.map((_, i) => r0 + i), c1: c0 };
}

// Ctrl+D / Ctrl+R: 맨 위 줄(맨 왼쪽 열)을 아래(오른쪽)로 그대로 복사, 범위가 한 줄이면 바로 위(왼쪽) 칸에서
export function fillCopy(ed, down = true) {
    const sh = ed.sheet(), b = ed.bounds(), list = [];
    if (down) {
        const srcR = b.r1 === b.r2 ? b.r1 - 1 : b.r1, start = b.r1 === b.r2 ? b.r1 : b.r1 + 1;
        if (srcR < 0) return;
        for (let c = b.c1; c <= b.c2; c++) for (let r = start; r <= b.r2; r++) {
            const v = sh.rows[srcR][c] ?? '';
            list.push({ r, c, v: v.startsWith('=') ? shiftFormula(v, r - srcR, 0) : v });
        }
    } else {
        const srcC = b.c1 === b.c2 ? b.c1 - 1 : b.c1, start = b.c1 === b.c2 ? b.c1 : b.c1 + 1;
        if (srcC < 0) return;
        for (let r = b.r1; r <= b.r2; r++) for (let c = start; c <= b.c2; c++) {
            const v = sh.rows[r][srcC] ?? '';
            list.push({ r, c, v: v.startsWith('=') ? shiftFormula(v, 0, c - srcC) : v });
        }
    }
    writeCells(ed, list, { select: false, visibleOnly: true });
}

// Ctrl+Enter: 선택 범위 모든 칸에 같은 값 (수식은 칸마다 주소를 옮김)
export function fillWith(ed, val) {
    const b = ed.bounds(), list = [];
    for (let r = b.r1; r <= b.r2; r++) for (let c = b.c1; c <= b.c2; c++) {
        list.push({ r, c, v: val.startsWith('=') ? shiftFormula(val, r - ed.sel.r, c - ed.sel.c) : timeInput(val, effStyle(ed, ed.sheet(), r, c).nf) ?? val });
    }
    writeCells(ed, list, { select: false, visibleOnly: true });
}

// 채우기 핸들로 src 범위를 dir 쪽으로 n 칸 늘림
export function applyFill(ed, src, dir, n) {
    if (n <= 0) return;
    const sh = ed.sheet(), list = [];
    const vert = dir === 'down' || dir === 'up';
    const lines = vert ? [src.c1, src.c2] : [src.r1, src.r2];
    for (let k = lines[0]; k <= lines[1]; k++) {
        let seed = vert ? sh.rows.slice(src.r1, src.r2 + 1).map(row => row[k] ?? '') : sh.rows[k].slice(src.c1, src.c2 + 1);
        if (dir === 'up' || dir === 'left') seed = seed.reverse();
        const step = { down: [1, 0], up: [-1, 0], right: [0, 1], left: [0, -1] }[dir];
        // 수식 주소는 원본 칸 바로 다음 칸부터 1, 2, … 칸 떨어짐 → fillSeries 가 seed 길이를 더해 셈
        const vals = fillSeries(seed, n, step);
        vals.forEach((v, i) => {
            const d = i + 1;
            if (dir === 'down') list.push({ r: src.r2 + d, c: k, v });
            else if (dir === 'up') list.push({ r: src.r1 - d, c: k, v });
            else if (dir === 'right') list.push({ r: k, c: src.c2 + d, v });
            else list.push({ r: k, c: src.c1 - d, v });
        });
    }
    const target = {
        down: [src.r1, src.c1, src.r2 + n, src.c2], up: [src.r1 - n, src.c1, src.r2, src.c2],
        right: [src.r1, src.c1, src.r2, src.c2 + n], left: [src.r1, src.c1 - n, src.r2, src.c2],
    }[dir];
    writeCells(ed, list, { select: false });
    {
        const [r1, c1, r2, c2] = target;
        ed.sel = { r: Math.max(0, r1), c: Math.max(0, c1) };
        ed.selEnd = { r: Math.min(ed.sheet().rows.length - 1, r2), c: Math.min(ed.sheet().rows[0].length - 1, c2) };
        ed.highlightSel(); ed.syncFx();
    }
}

// ── 채우기 핸들(선택 범위 오른쪽 아래 작은 네모) ──
export function setupGridExtras(ed) {
    ed.fillHandle = el('div.xlsx-fill-h', { title: '끌어서 채우기 · 두 번 누르면 옆 자료 끝까지' });
    ed.fillHandle.addEventListener('mousedown', e => startFillDrag(ed, e));
    ed.fillHandle.addEventListener('dblclick', e => { e.preventDefault(); fillToNeighbor(ed); });
    // 한글 바로 입력: 보이지 않는 입력칸이 늘 선택 칸 위에 있어 첫 글자(자모)부터 받음
    ed.keyIn = el('textarea.xlsx-keyin', { rows: 1, 'aria-label': '칸 입력', spellcheck: false, autocomplete: 'off' });
    ed.keyIn.addEventListener('compositionstart', () => {
        if (ed.editing) return;
        if (ed.viewing) { ed.viewHint(); return; }
        if (ed.isLocked(ed.sel.r, ed.sel.c)) { toast('이 칸은 엑셀에서 고쳐 주세요', 'error'); return; }
        ed.editing = true; ed.enterMode = true; ed.editInp = ed.keyIn; ed.editPos = { ...ed.sel };
        ed.keyIn.classList.add('typing');
    });
    ed.keyIn.addEventListener('compositionend', () => arrowAfterIme(ed));
    ed.keyIn.addEventListener('keydown', e => {
        if (!ed.editing || ed.editInp !== ed.keyIn) return;
        if ((e.isComposing || e.keyCode === 229) && !EDIT_ARROWS[e.code]) return;
        e.stopPropagation();
        editKeys(ed, e);
    });
    ed.keyIn.addEventListener('input', e => {
        if (ed.editing || e.isComposing || !ed.keyIn.value) return;
        const v = ed.keyIn.value; ed.keyIn.value = '';
        ed.startEdit(ed.sel.r, ed.sel.c, v);
    });
    ed.keyIn.addEventListener('blur', () => { if (ed.editing && ed.editInp === ed.keyIn) ed.finishEdit(true); });
    ed.gridWrap.addEventListener('focus', () => ed.keyIn.focus({ preventScroll: true }));
}

const EDIT_ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

// 한글 조합 중에 누른 화살표는 조합이 끝난 뒤 옮김 (조합 중 키는 'Process' 로 오므로 e.code 로 봄)
export function arrowAfterIme(ed) {
    const p = ed.pendingArrow;
    if (!p) return;
    ed.pendingArrow = null;
    setTimeout(() => { if (!ed.editing) return; ed.finishEdit(true); ed.moveSel(p[0], p[1], p[2]); ed.focusGrid(); }, 0);
}

// 칸 고치는 중 키 (보통 입력칸·한글 입력칸 같이 씀)
export function editKeys(ed, e) {
    const mod = e.ctrlKey || e.metaKey;
    const arrow = EDIT_ARROWS[e.code];
    if (arrow && ed.enterMode && !mod && !e.altKey) {   // 입력 모드: 화살표 = 입력 끝내고 그 방향 칸으로 (엑셀처럼)
        e.preventDefault();
        if (e.isComposing || e.keyCode === 229) { ed.pendingArrow = [...arrow, e.shiftKey]; return; }
        ed.finishEdit(true); ed.moveSel(arrow[0], arrow[1], e.shiftKey); ed.focusGrid();
        return;
    }
    if (e.key === 'F2') { e.preventDefault(); ed.enterMode = !ed.enterMode; return; }   // 엑셀처럼 F2 = 입력·고치기 모드 바꾸기
    if (e.key === 'Enter' && mod) {
        e.preventDefault();
        const val = ed.editInp?.value ?? '';
        ed.finishEdit(false); fillWith(ed, val); ed.focusGrid();
    } else if (e.key === 'Enter' && e.altKey) {   // 엑셀처럼 Alt+Enter = 칸 안 줄 바꿈
        e.preventDefault();
        const inp = ed.editInp;
        inp.setRangeText('\n', inp.selectionStart, inp.selectionEnd, 'end');
    } else if (e.key === 'Enter') { e.preventDefault(); ed.finishEdit(true); ed.moveSel(e.shiftKey ? -1 : 1, 0); ed.focusGrid(); }
    else if (e.key === 'Tab') { e.preventDefault(); ed.finishEdit(true); ed.moveSel(0, e.shiftKey ? -1 : 1); ed.focusGrid(); }
    else if (e.key === 'Escape') { e.preventDefault(); ed.finishEdit(false); ed.focusGrid(); }
    else if (mod && (e.code === 'Semicolon' || e.key === ';' || e.key === ':')) {
        e.preventDefault();
        const inp = ed.editInp, t = e.shiftKey ? nowTimeText() : todayText();
        inp.setRangeText(t, inp.selectionStart, inp.selectionEnd, 'end');
    }
}

export function resetKeyIn(ed) {
    if (!ed.keyIn) return;
    ed.keyIn.classList.remove('typing');
    ed.keyIn.value = '';
}

export function placeGridExtras(ed) {
    if (!ed.tbl || !ed.fillHandle) return;
    const b = ed.bounds(), wrap = ed.gridWrap;
    if (ed.fillHandle.parentNode !== wrap) wrap.append(ed.fillHandle);
    if (ed.keyIn.parentNode !== wrap) wrap.append(ed.keyIn);
    const corner = ed.cellMap.get(`${b.r2},${b.c2}`) || ed.cellMap.get(`${ed.sel.r},${ed.sel.c}`);
    const cur = ed.cellMap.get(`${ed.sel.r},${ed.sel.c}`);
    const wr = wrap.getBoundingClientRect();
    if (corner) {
        const cr = corner.getBoundingClientRect();
        ed.fillHandle.style.left = `${cr.right - wr.left + wrap.scrollLeft - 4}px`;
        ed.fillHandle.style.top = `${cr.bottom - wr.top + wrap.scrollTop - 4}px`;
    }
    ed.fillHandle.hidden = !corner || ed.viewing;
    if (cur && !(ed.editing && ed.editInp === ed.keyIn)) {
        const cr = cur.getBoundingClientRect();
        Object.assign(ed.keyIn.style, {
            left: `${cr.left - wr.left + wrap.scrollLeft}px`, top: `${cr.top - wr.top + wrap.scrollTop}px`,
            minWidth: `${cr.width}px`, height: `${cr.height}px`,
        });
    }
    CMT.draw(ed);   // AI 에게 단 댓글 표시
}

function cellAt(x, y) {
    const td = document.elementFromPoint(x, y)?.closest?.('td.xlsx-cell');
    return td ? { r: Number(td.dataset.r), c: Number(td.dataset.c) } : null;
}

function fillTarget(src, at) {
    const dr = at.r > src.r2 ? at.r - src.r2 : at.r < src.r1 ? at.r - src.r1 : 0;
    const dc = at.c > src.c2 ? at.c - src.c2 : at.c < src.c1 ? at.c - src.c1 : 0;
    if (!dr && !dc) return null;
    if (Math.abs(dr) >= Math.abs(dc)) return { dir: dr > 0 ? 'down' : 'up', n: Math.abs(dr) };
    return { dir: dc > 0 ? 'right' : 'left', n: Math.abs(dc) };
}

function startFillDrag(ed, e) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    if (ed.viewing) return ed.viewHint();
    if (ed.editing) ed.finishEdit(true);
    const src = ed.bounds();
    let tgt = null;
    const paint = () => {
        ed.tbl.querySelectorAll('.fill-prev').forEach(x => x.classList.remove('fill-prev'));
        if (!tgt) return;
        const { dir, n } = tgt;
        const r1 = dir === 'down' ? src.r2 + 1 : dir === 'up' ? src.r1 - n : src.r1;
        const r2 = dir === 'down' ? src.r2 + n : dir === 'up' ? src.r1 - 1 : src.r2;
        const c1 = dir === 'right' ? src.c2 + 1 : dir === 'left' ? src.c1 - n : src.c1;
        const c2 = dir === 'right' ? src.c2 + n : dir === 'left' ? src.c1 - 1 : src.c2;
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) ed.cellMap.get(`${r},${c}`)?.classList.add('fill-prev');
    };
    const onMove = ev => { const at = cellAt(ev.clientX, ev.clientY); if (at) { tgt = fillTarget(src, at); paint(); } };
    const onUp = () => {
        document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp);
        tgt = tgt && { ...tgt }; const t = tgt; tgt = null; paint();
        if (t) applyFill(ed, src, t.dir, t.n);
        ed.focusGrid();
    };
    document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
}

// 핸들 두 번 누르기: 왼쪽(없으면 오른쪽) 열의 자료가 끝나는 줄까지 아래로 채움
export function fillToNeighbor(ed) {
    const sh = ed.sheet(), b = ed.bounds();
    const has = (r, c) => c >= 0 && c < sh.rows[0].length && (sh.rows[r]?.[c] ?? '') !== '';
    let side = has(b.r2 + 1, b.c1 - 1) ? b.c1 - 1 : has(b.r2 + 1, b.c2 + 1) ? b.c2 + 1 : -1;
    if (side < 0) return toast('옆 열에 자료가 있어야 거기까지 채울 수 있어요');
    let end = b.r2 + 1;
    while (end + 1 < sh.rows.length && has(end + 1, side)) end++;
    applyFill(ed, b, 'down', end - b.r2);
}

// ── 칸을 고치지 않을 때의 키 (엑셀 기본 단축키) ──
export function onGridKey(ed, e) {
    if (ed.editing) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), sh = ed.sheet();
    if (!sh) return;
    const last = { r: sh.rows.length - 1, c: sh.rows[0].length - 1 };
    const go = (r, c, extend = e.shiftKey) => {
        ed.select(r, c, extend);
        scrollToCell(ed, r, c);
    };
    const arrows = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const edit = fn => { e.preventDefault(); if (ed.viewing) return ed.viewHint(); fn(); };

    if (mod && k === 's') { e.preventDefault(); ed.save(); return; }
    if (e.key === 'F12' && !mod && !e.altKey) { e.preventDefault(); saveAsXlsx(ed); return; }   // 엑셀: F12 다른 이름으로 저장
    if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) return edit(() => historyStep(ed, true));
    if (mod && k === 'z') return edit(() => historyStep(ed, false));
    if (mod && k === 'c') { e.preventDefault(); copyRange(ed); return; }
    if (mod && k === 'x') return edit(() => cutRange(ed));
    if (mod && (k === 'f' || k === 'h')) { e.preventDefault(); openFind(ed, k === 'h'); return; }   // X4 찾기·바꾸기
    if (mod && k === 'a') { e.preventDefault(); ed.selectRange(0, 0, last.r, last.c); return; }
    // 서식 단축키 (엑셀과 같음): Ctrl+B/I/U, Ctrl+1 셀 서식, Ctrl+Shift+1/3/5 = 숫자·날짜·백분율
    if (mod && !e.shiftKey && ['b', 'i', 'u'].includes(k)) return edit(() => toggleProp(ed, k));
    if (mod && e.shiftKey && FMT_KEYS[e.code]) return edit(() => setProp(ed, { nf: FMT_KEYS[e.code] }));
    if (mod && !e.shiftKey && (k === '1' || e.code === 'Digit1')) return edit(() => openFormatDialog(ed));
    // X3 숨기기 (엑셀과 같음): Ctrl+9 줄 · Ctrl+0 열, Shift 같이 누르면 숨기기 취소
    if (mod && (e.code === 'Digit9' || e.code === 'Digit0')) return edit(() => hideSel(ed, e.code === 'Digit9' ? 'row' : 'col', !e.shiftKey));
    // X6 줄·열 넣기/지우기 (엑셀과 같음): Ctrl++ (Ctrl+Shift+=) · Ctrl+-
    if (mod && (e.key === '+' || e.code === 'NumpadAdd' || (e.shiftKey && e.code === 'Equal'))) return edit(() => structKey(ed, false));
    if (mod && (e.key === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus')) return edit(() => structKey(ed, true));
    if (mod && k === 'd') return edit(() => fillCopy(ed, true));
    if (mod && k === 'r') return edit(() => fillCopy(ed, false));
    if (mod && (e.code === 'Semicolon' || k === ';' || k === ':')) {
        return edit(() => writeCells(ed, [{ r: ed.sel.r, c: ed.sel.c, v: e.shiftKey ? nowTimeText() : todayText() }], { select: false }));
    }
    if (e.altKey && (k === '=' || e.code === 'Equal')) return edit(() => autoFunc(ed, 'SUM'));
    if (mod && k === 'home') { e.preventDefault(); go(0, 0); return; }
    if (mod && k === 'end') { e.preventDefault(); const u = lastUsed(sh.rows); go(u.r, u.c); return; }
    if (arrows[e.key]) {
        e.preventDefault();
        const [dr, dc] = arrows[e.key];
        if (mod) { const base = e.shiftKey ? ed.selEnd : ed.sel, t = dataEdge(sh.rows, base.r, base.c, dr, dc); go(t.r, t.c); }
        else ed.moveSel(dr, dc, e.shiftKey);
        return;
    }
    if (e.key === 'Home') { e.preventDefault(); go((e.shiftKey ? ed.selEnd : ed.sel).r, 0); return; }
    if (e.key === 'PageDown' || e.key === 'PageUp') {
        e.preventDefault();
        const base = e.shiftKey ? ed.selEnd : ed.sel, d = e.key === 'PageDown' ? PAGE_ROWS : -PAGE_ROWS;
        go(Math.max(0, Math.min(last.r, base.r + d)), base.c); return;
    }
    if (e.key === ' ' && e.shiftKey && !mod) { e.preventDefault(); ed.selectRange(ed.sel.r, 0, ed.selEnd.r, last.c); return; }
    if (e.key === ' ' && mod) { e.preventDefault(); ed.selectRange(0, ed.sel.c, last.r, ed.selEnd.c); return; }
    if (e.key === 'Tab') { e.preventDefault(); ed.moveSel(0, e.shiftKey ? -1 : 1); return; }
    // 엑셀처럼 Enter 는 아래 칸으로(Shift+Enter 는 위), 고치기는 F2·두 번 누르기·바로 입력
    if (e.key === 'Enter') { e.preventDefault(); ed.moveSel(e.shiftKey ? -1 : 1, 0); return; }
    if (e.key === 'F2') { e.preventDefault(); ed.startEdit(ed.sel.r, ed.sel.c); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); ed.clearRange(); return; }
    if (!mod && !e.altKey && e.key.length === 1) { e.preventDefault(); ed.startEdit(ed.sel.r, ed.sel.c, e.key); }
}
