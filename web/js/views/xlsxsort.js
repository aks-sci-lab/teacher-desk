// 📊 엑셀 편집기 X4 — 정렬·필터
// 정렬: 값과 칸 서식을 줄째로 옮김(서식은 X2 서식 차이 길, 바탕 서식 번호 xf 를 같이 보냄). 병합·잘린 시트·숨긴 줄·잠긴 칸이 있으면 막음(12-11 검토 9).
// 수식은 막지 않고 엑셀처럼 옮긴 줄 수만큼 주소를 옮김(성적표 합계 열이 있어도 정렬되게, $ 붙은 주소는 그대로).
// 한글은 localeCompare('ko'), 숫자가 글보다 앞, 빈칸은 늘 맨 뒤(검토 6). 필터는 보기만 하고 저장하지 않음.
import { el, toast } from '../ui.js';
import { editDialog } from '../edkit/dialog.js';
import { colLetter, keepsText } from './xlsxcalc.js';
import { baseXf } from './xlsxfmt.js';
import { shiftFormula } from './xlsxref.js';
import { compareCells, sortOrder, currentRegion, looksLikeHeader, sortBlocker, dropTail } from './xlsxsortcalc.js';

// ── 정렬 하기 ───────────────────────────────────────────────────────────
function sortRange(ed, b, keyCol, desc, header, tail = 0) {
    ed.focusGrid?.({ preventScroll: true });   // 왼쪽 막대에서 눌러도 바로 Ctrl+Z 가 되게
    const sh = ed.sheet(), why = sortBlocker(sh, b, (r, c) => ed.isLocked(r, c));
    if (why) return toast(why, 'error', 4000);
    const top = header ? b.r1 + 1 : b.r1;
    if (top >= b.r2) return toast('정렬할 줄이 두 줄 이상이어야 해요');
    const src = [];
    for (let r = top; r <= b.r2; r++) src.push(r);
    // 수식 열은 수식 글이 아니라 셈한 값으로 (12-24: 합계 열로 정렬하면 순서가 섞였음)
    const keys = new Map(ed.withCalc(() => src.map(r => [r, keepsText(sh, r, keyCol) ? sh.rows[r][keyCol] : ed.displayValue(sh, r, keyCol)])));
    if ([...keys.values()].some(v => String(v).startsWith('='))) return toast(`${colLetter(keyCol)}열에 앱이 계산하지 못하는 수식이 있어요. 이 정렬은 엑셀에서 해 주세요`, 'error', 4000);
    const order = sortOrder(src, r => keys.get(r), desc);
    if (order.every((r, i) => r === src[i])) return toast('이미 그 차례예요');
    sh.fmt = sh.fmt || {};
    const vals = [], fmts = [];
    order.forEach((from, i) => {
        const to = src[i];
        for (let c = b.c1; c <= b.c2; c++) {
            const v = sh.rows[from][c];
            vals.push({ to, c, v: v.startsWith('=') ? shiftFormula(v, to - from, 0) : v });   // 수식은 엑셀처럼 옮긴 줄만큼 주소를 옮김
            // 칸 서식도 줄째로: 옮겨 오는 칸의 바탕 서식 번호(xf)와 바꾼 서식을 함께
            const own = sh.fmt[`${from},${c}`] || {};
            fmts.push({ k: `${to},${c}`, f: { ...own, xf: own.xf ?? baseXf(sh, from, c) } });
        }
    });
    const cells = [], prev = [];
    for (const { to, c, v } of vals) { if (sh.rows[to][c] !== v) cells.push({ r: to, c, prev: sh.rows[to][c] }); }
    for (const { k, f } of fmts) prev.push({ k, f: sh.fmt[k] });
    for (const { to, c, v } of vals) sh.rows[to][c] = v;
    for (const { k, f } of fmts) {
        const [r, c] = k.split(',').map(Number);
        const same = f.xf === (sh.xf?.[k] ?? sh.rowXf?.[r] ?? sh.colXf?.[c] ?? 0) && Object.keys(f).length === 1;
        if (same) delete sh.fmt[k]; else sh.fmt[k] = f;   // 원래 서식 그대로면 차이를 남기지 않음
    }
    ed.pushUndo({ kind: 'multi', items: [{ kind: 'cells', entries: cells }, { kind: 'fmt', prev }] });
    ed.renderGrid(); ed.refreshFormulaCells(); ed.markDirty();
    ed.selectRange(b.r1, b.c1, b.r2, b.c2);
    toast(`${colLetter(keyCol)}열 ${desc ? '내림차순' : '오름차순'}으로 ${order.length}줄을 정렬했어요 (Ctrl+Z 로 되돌리기)${tail ? `. 아래 합계·평균 ${tail}줄은 그대로 두었어요` : ''}`);
}

// 범위: 여러 칸을 골랐으면 그대로, 한 칸이면 이어진 자료 덩어리. 덩어리 위쪽의 병합된 제목 줄('성적 일람표')은 뺌
function rangeFor(ed) {
    const sh = ed.sheet(), b = ed.bounds();
    if (b.r1 !== b.r2 || b.c1 !== b.c2) return b;
    const g = currentRegion(sh, b.r1, b.c1);
    const merged = r => (sh.merges || []).some(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && !(c2 < g.c1 || c1 > g.c2));
    while (g.r1 < b.r1 && merged(g.r1)) g.r1++;
    return g;
}

// 왼쪽 막대 [↑ 오름차순]·[↓ 내림차순]: 고른 칸의 열을 기준으로 이어진 자료 전체(머리글은 알아서)
export function quickSort(ed, desc) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), all = rangeFor(ed), b = dropTail(sh, all);
    sortRange(ed, b, Math.min(Math.max(ed.sel.c, b.c1), b.c2), desc, looksLikeHeader(sh, b), all.r2 - b.r2);
}

export function openSort(ed) {
    if (ed.viewing) return ed.viewHint();
    const sh = ed.sheet(), whole = rangeFor(ed), b = dropTail(sh, whole), tail = whole.r2 - b.r2;
    const head = el('input', { type: 'checkbox', checked: looksLikeHeader(sh, b) });
    const keySel = el('select');
    const fill = () => {
        keySel.replaceChildren(...Array.from({ length: b.c2 - b.c1 + 1 }, (_, i) => {
            const c = b.c1 + i, name = head.checked && sh.rows[b.r1][c] ? `${sh.rows[b.r1][c]} (${colLetter(c)}열)` : `${colLetter(c)}열`;
            return el('option', { value: c, selected: c === ed.sel.c }, name);
        }));
    };
    head.addEventListener('change', fill); fill();
    const desc = el('select', el('option', { value: '' }, '오름차순 (가나다·작은 수부터)'), el('option', { value: '1' }, '내림차순 (큰 수부터)'));
    const row = (label, x) => el('label.xlsx-dlg-row', el('span.xlsx-dlg-lbl', label), x);
    // D3: 한글 편집기와 같은 공통 창 (아래 [취소][정렬하기])
    editDialog({ title: '정렬', okLabel: '정렬하기', back: () => ed.keyIn || ed.gridWrap, focus: keySel,
        body: [el('p.small.muted', `범위 ${colLetter(b.c1)}${b.r1 + 1}:${colLetter(b.c2)}${b.r2 + 1} (${b.r2 - b.r1 + 1}줄) — 줄째로 옮겨요${tail ? `. 아래 합계·평균 ${tail}줄은 그대로 둬요` : ''}`),
            row('기준', keySel), row('차례', desc), el('label', head, ' 첫 줄은 머리글 (정렬하지 않음)')],
        ok: () => { sortRange(ed, b, Number(keySel.value), !!desc.value, head.checked, tail); } });
}

// ── 필터 (보기만, 저장 안 함) ───────────────────────────────────────────
export function openFilter(ed) {
    const sh = ed.sheet();
    if (sh.filter) { clearFilter(ed); return; }
    const b = rangeFor(ed);
    if (b.r2 <= b.r1) return toast('필터할 자료 덩어리 안의 칸을 골라 주세요');
    const c = Math.min(Math.max(ed.sel.c, b.c1), b.c2), top = b.r1 + 1;   // 필터는 엑셀처럼 첫 줄을 머리글로
    const counts = new Map();
    for (let r = top; r <= b.r2; r++) { const v = ed.displayValue(sh, r, c) || '(빈칸)'; counts.set(v, (counts.get(v) || 0) + 1); }
    const vals = [...counts.keys()].sort((x, y) => compareCells(x === '(빈칸)' ? '' : x, y === '(빈칸)' ? '' : y));
    const boxes = vals.map(v => ({ v, box: el('input', { type: 'checkbox', checked: true }) }));
    const search = el('input', { type: 'search', placeholder: '값 찾기' });
    const list = el('div', { style: 'max-height:280px;overflow:auto;display:grid;gap:2px' },
        boxes.map(({ v, box }) => el('label.xlsx-flt-item', box, ` ${v} `, el('span.small.muted', `${counts.get(v)}`))));
    search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        boxes.forEach(({ v, box }, i) => { const on = !q || v.toLowerCase().includes(q); list.children[i].hidden = !on; box.checked = on; });
    });
    const all = el('button.btn.small', { type: 'button', onclick: () => { const on = !boxes.every(x => x.box.checked); boxes.forEach(x => { x.box.checked = on; }); } }, '모두 고르기/풀기');
    editDialog({ title: `필터 — ${sh.rows[b.r1][c] || colLetter(c) + '열'}`, okLabel: '거르기', back: () => ed.keyIn || ed.gridWrap, focus: search,
        body: [el('p.small.muted', '고른 값이 있는 줄만 보여요. 화면에서만 거르고 파일에는 저장하지 않아요.'), search, all, list],
        ok: () => {
            const keep = new Set(boxes.filter(x => x.box.checked).map(x => x.v));
            if (!keep.size) { toast('보일 값을 하나 이상 골라 주세요'); return false; }
            const hide = new Set();
            for (let r = top; r <= b.r2; r++) if (!keep.has(ed.displayValue(sh, r, c) || '(빈칸)')) hide.add(r);
            sh.filterHidden = hide;
            sh.filter = { c, label: sh.rows[b.r1][c] || `${colLetter(c)}열`, shown: b.r2 - top + 1 - hide.size, total: b.r2 - top + 1 };
            ed.renderGrid(); showFilterBar(ed);
        } });
}

export function clearFilter(ed) {
    const sh = ed.sheet();
    sh.filter = null; sh.filterHidden = new Set();
    ed.renderGrid(); showFilterBar(ed);
}

// 표 위 한 줄: 무엇으로 걸렀는지·몇 줄 보이는지·[필터 풀기]
export function showFilterBar(ed) {
    const f = ed.sheet()?.filter, bar = ed.filterBar;
    if (!bar) return;
    bar.hidden = !f;
    if (!f) return;
    bar.replaceChildren(el('span', `필터: ${f.label} · ${f.total}줄 가운데 ${f.shown}줄 보임`),
        el('button.btn.small', { type: 'button', onclick: () => clearFilter(ed) }, '필터 풀기'));
}
