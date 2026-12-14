// 📊 엑셀 편집기 X3 — 열 너비·줄 높이, 줄·열 숨기기, 틀 고정, 칸 병합(기존 파일도)
// 바꾸기 전 모양을 되돌리기 기록(kind 'layout')에 남기고, 저장 때는 '마지막으로 저장한 모양'과 비교한 차이만 보냄.
// 읽을 때 화면에 맞게 자른 열 너비(56~360px)는 사람이 바꾼 열만 저장하므로 안 건드린 열은 원래 값 그대로(12-11 검토 5).
import { el, toast, modal, askConfirm } from '../ui.js';
import { colLetter } from './xlsxcalc.js';

const PX_PER_CH = 8, PAD = 14;   // xlsxcalc normalizeSheet 와 같은 환산 (글자 너비 ↔ px)
const DEFAULT_COL_PX = 96;
export const chToPx = ch => Math.round(ch * PX_PER_CH + PAD);
export const pxToCh = px => Math.max(0.5, Math.round(((px - PAD) / PX_PER_CH) * 100) / 100);
const pxToPt = px => Math.round(px * 0.75 * 4) / 4;
const EMPTY = { colWidths: {}, rowHt: {}, hiddenRows: [], hiddenCols: [], merges: [], freeze: [0, 0] };

export function layoutSnap(sh) {
    return {
        colWidths: { ...sh.colWidths }, rowHt: { ...sh.rowHt },
        hiddenRows: [...sh.hiddenRows], hiddenCols: [...sh.hiddenCols],
        merges: sh.merges.map(m => [...m]), freeze: [...(sh.freeze || [0, 0])],
    };
}

function restore(sh, s) {
    sh.colWidths = { ...s.colWidths }; sh.rowHt = { ...s.rowHt };
    sh.hiddenRows = new Set(s.hiddenRows); sh.hiddenCols = new Set(s.hiddenCols);
    sh.merges = s.merges.map(m => [...m]); sh.freeze = [...s.freeze];
}

// 되돌리기: 기록해 둔 모양으로 돌리고 지금 모양을 반대 기록으로 (xlsxkeys.js UNDO_KINDS.layout)
export function layoutUndo(ed, item) {
    const sh = ed.sheet(), cur = layoutSnap(sh);
    restore(sh, item.snap);
    return { ...item, snap: cur };
}

export function snapshotLayout(sheets) { for (const sh of sheets) sh.layoutSaved = layoutSnap(sh); }

function flipped(a, b) {
    const sa = new Set(a), sb = new Set(b), out = [];
    for (const x of new Set([...sa, ...sb])) if (sa.has(x) !== sb.has(x)) out.push([x, sb.has(x)]);
    return out;
}

// 저장할 차이 [{part, cols?, rows?, freeze?, merges?}]. 새 엑셀(isNew)은 늘 빈 파일에서 다시 만들므로 빈 모양과 비교하고,
// 열 너비·병합은 시트 자료(cols·merges)로 따로 보내므로 뺌
export function layoutDiffs(sheets, partOf, isNew) {
    const out = [];
    sheets.forEach((sh, i) => {
        const a = isNew || !sh.layoutSaved ? EMPTY : sh.layoutSaved, b = layoutSnap(sh), d = {}, cols = {}, rows = {};
        if (!isNew) {
            for (const k of new Set([...Object.keys(a.colWidths), ...Object.keys(b.colWidths)])) {
                if (a.colWidths[k] !== b.colWidths[k] && b.colWidths[k]) (cols[k] ||= {}).w = pxToCh(b.colWidths[k]);
            }
        }
        for (const [c, h] of flipped(a.hiddenCols, b.hiddenCols)) (cols[c] ||= {}).hidden = h;
        for (const k of new Set([...Object.keys(a.rowHt), ...Object.keys(b.rowHt)])) {
            if (a.rowHt[k] !== b.rowHt[k]) (rows[k] ||= {}).ht = b.rowHt[k] ? pxToPt(b.rowHt[k]) : null;
        }
        for (const [r, h] of flipped(a.hiddenRows, b.hiddenRows)) (rows[r] ||= {}).hidden = h;
        if (Object.keys(cols).length) d.cols = cols;
        if (Object.keys(rows).length) d.rows = rows;
        if (String(a.freeze) !== String(b.freeze)) d.freeze = b.freeze;
        if (!isNew) {
            const ka = new Set(a.merges.map(String)), kb = new Set(b.merges.map(String));
            const remove = a.merges.filter(m => !kb.has(String(m))).map(m => [m[0], m[1]]);
            const add = b.merges.filter(m => !ka.has(String(m)));
            if (remove.length || add.length) d.merges = { add, remove };
        }
        if (Object.keys(d).length) out.push({ part: partOf(sh, i), ...d });
    });
    return out;
}

// 모양 바꾸기 한 번 = 되돌리기 한 번
function change(ed, fn, extraUndo = null) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), snap = layoutSnap(sh);
    if (fn(sh) === false) return;
    const lay = { kind: 'layout', snap };
    ed.pushUndo(extraUndo ? { kind: 'multi', items: [extraUndo, lay] } : lay);
    ed.renderGrid(); ed.markDirty();
    ed.focusGrid?.({ preventScroll: true });   // 왼쪽 막대·팝업에서 눌러도 바로 Ctrl+Z·화살표가 되게
}

// 열 너비 끌기가 끝났을 때 (끌기 전 모양을 받아 되돌리기에 남김)
export function afterResize(ed, snap) {
    ed.pushUndo({ kind: 'layout', snap });
    ed.markDirty();
}

// ── 숨기기 ──────────────────────────────────────────────────────────────
const AX = {
    row: { set: 'hiddenRows', name: '줄', span: (b, sh) => [b.r1, b.r2, sh.rows.length] },
    col: { set: 'hiddenCols', name: '열', span: (b, sh) => [b.c1, b.c2, sh.rows[0].length] },
};

export function hideSel(ed, axis, hide) {
    const sh = ed.sheet(), A = AX[axis], [lo, hi, n] = A.span(ed.bounds(), sh);
    if (hide && hi - lo + 1 >= n) return toast(`모든 ${A.name}을 숨길 수는 없어요`);
    if (!hide && ![...sh[A.set]].some(x => x >= lo && x <= hi)) {
        return toast(`숨긴 ${A.name}(가는 띠) 양옆을 함께 끌어 고른 뒤 누르거나, 가는 띠를 두 번 누르세요`, '', 4000);
    }
    change(ed, s => { for (let x = lo; x <= hi; x++) { if (hide) s[A.set].add(x); else s[A.set].delete(x); } });
    toast(hide ? `${A.name} ${hi - lo + 1}개를 숨겼어요 (Ctrl+Z 로 되돌리기)` : `숨긴 ${A.name}을 다시 보이게 했어요`);
}

// 고른 범위 안 숨긴 줄·열 모두 보이기 (왼쪽 막대 [숨기기 취소], 되돌리기 한 번)
export function unhideSel(ed) {
    const sh = ed.sheet(), b = ed.bounds();
    const rows = [...sh.hiddenRows].filter(r => r >= b.r1 && r <= b.r2), cols = [...sh.hiddenCols].filter(c => c >= b.c1 && c <= b.c2);
    if (!rows.length && !cols.length) return toast('숨긴 줄·열(가는 띠) 양옆을 함께 끌어 고른 뒤 누르거나, 가는 띠를 두 번 누르세요', '', 4000);
    change(ed, s => { rows.forEach(r => s.hiddenRows.delete(r)); cols.forEach(c => s.hiddenCols.delete(c)); });
    toast(`숨긴 ${rows.length ? `줄 ${rows.length}개` : ''}${rows.length && cols.length ? '·' : ''}${cols.length ? `열 ${cols.length}개` : ''}를 다시 보이게 했어요`);
}

export function unhideOne(ed, axis, idx) {
    change(ed, s => { s[AX[axis].set].delete(idx); });
}

// ── 너비·높이 창 ────────────────────────────────────────────────────────
export function sizeDialog(ed, axis) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), b = ed.bounds(), isCol = axis === 'col';
    const [lo, hi] = isCol ? [b.c1, b.c2] : [b.r1, b.r2];
    const cur = isCol ? pxToCh(sh.colWidths[lo] || DEFAULT_COL_PX) : pxToPt(sh.rowHt[lo] || ed.rowH);
    const inp = el('input', { type: 'number', min: isCol ? 1 : 5, max: isCol ? 120 : 400, step: isCol ? 0.5 : 0.75, value: cur, style: 'width:100px' });
    const label = isCol ? `${colLetter(lo)}${hi > lo ? `~${colLetter(hi)}` : ''} 열 너비 (글자 수)` : `${lo + 1}${hi > lo ? `~${hi + 1}` : ''}줄 높이 (pt)`;
    const apply = () => {
        const v = Number(inp.value);
        if (!(v > 0)) return toast('숫자를 넣어 주세요');
        m.close();
        change(ed, s => {
            for (let x = lo; x <= hi; x++) {
                if (isCol) s.colWidths[x] = chToPx(Math.min(v, 120));
                else s.rowHt[x] = Math.round(Math.min(v, 400) * 4 / 3);
            }
        });
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
    const m = modal({
        title: isCol ? '열 너비' : '줄 높이', size: 'small',
        body: el('label', { style: 'display:flex;gap:8px;align-items:center;padding:6px 22px 16px' }, label, inp),
        actions: [el('button.btn.small.primary', { type: 'button', onclick: apply }, '바꾸기')],
    });
    inp.focus(); inp.select();
}

// ── 틀 고정 ─────────────────────────────────────────────────────────────
// 엑셀처럼: 고른 칸의 위 줄·왼쪽 열을 고정. A1 을 고르고 누르면 첫 줄만. 고정돼 있으면 풂.
export function toggleFreeze(ed) {
    const cur = ed.sheet().freeze || [0, 0];
    if (cur[0] || cur[1]) {
        change(ed, s => { s.freeze = [0, 0]; });
        return toast('틀 고정을 풀었어요');
    }
    freezeAt(ed, ed.sel.r || (ed.sel.c ? 0 : 1), ed.sel.c);
}

export function freezeAt(ed, fr, fc) {
    const sh = ed.sheet();
    fr = Math.min(fr, sh.rows.length - 1); fc = Math.min(fc, sh.rows[0].length - 1);
    change(ed, s => { s.freeze = [fr, fc]; });
    toast(fr && fc ? `${fr}줄·${colLetter(fc - 1)}열까지 고정했어요` : fr ? `위 ${fr}줄을 고정했어요` : `왼쪽 ${fc}열을 고정했어요`);
}

// ── 병합 ────────────────────────────────────────────────────────────────
export async function toggleMerge(ed) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), b = ed.bounds();
    const hits = sh.merges.filter(([r1, c1, r2, c2]) => !(r2 < b.r1 || r1 > b.r2 || c2 < b.c1 || c1 > b.c2));
    if (hits.length) {
        change(ed, s => { s.merges = s.merges.filter(m => !hits.includes(m)); });
        return toast(hits.length > 1 ? `병합 ${hits.length}개를 풀었어요` : '칸 병합을 풀었어요');
    }
    if (b.r1 === b.r2 && b.c1 === b.c2) return toast('병합할 여러 칸을 끌어서 골라 주세요');
    const lost = [];
    for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
            if ((r !== b.r1 || c !== b.c1) && sh.rows[r][c] !== '') lost.push({ r, c, prev: sh.rows[r][c] });
        }
    }
    if (lost.some(x => ed.isLocked(x.r, x.c))) return toast('배열 수식 칸이 들어 있어 병합할 수 없어요 (엑셀에서 해 주세요)');
    if (lost.length && !(await askConfirm({
        title: '칸 병합', message: `병합하면 왼쪽 위 칸(${colLetter(b.c1)}${b.r1 + 1}) 값만 남고 다른 칸 ${lost.length}개의 값은 지워져요.`,
        ok: '병합하기', cancel: '그만두기',
    }))) return;
    for (const x of lost) sh.rows[x.r][x.c] = '';
    change(ed, s => { s.merges.push([b.r1, b.c1, b.r2, b.c2]); }, lost.length ? { kind: 'cells', entries: lost } : null);
    if (lost.length) ed.refreshFormulaCells();
    ed.select(b.r1, b.c1);
}

// 줄·열 머리 오른쪽 클릭 메뉴 항목 (xlsxtools.showHeadMenu 가 씀)
export function headMenuItems(ed, axis) {
    const name = AX[axis].name, fz = ed.sheet().freeze || [0, 0], frozen = fz[0] || fz[1];
    return [
        { label: `${name} 숨기기`, keys: `Ctrl+${axis === 'row' ? 9 : 0}`, onclick: () => hideSel(ed, axis, true) },
        { label: `${name} 숨기기 취소`, keys: `Ctrl+Shift+${axis === 'row' ? 9 : 0}`, onclick: () => hideSel(ed, axis, false) },
        { label: axis === 'row' ? '줄 높이…' : '열 너비…', onclick: () => sizeDialog(ed, axis) },
        '-',
        frozen ? { label: '틀 고정 풀기', onclick: () => toggleFreeze(ed) }
            : { label: axis === 'row' ? '여기까지 줄 고정 (틀 고정)' : '여기까지 열 고정 (틀 고정)',
                onclick: () => { const b = ed.bounds(); if (axis === 'row') freezeAt(ed, b.r2 + 1, 0); else freezeAt(ed, 0, b.c2 + 1); } },
    ];
}
