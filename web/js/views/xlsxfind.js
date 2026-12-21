// 📊 엑셀 편집기 X4 — 찾기·바꾸기 창 (Ctrl+F · Ctrl+H)
// 12-11 검토 6: 기본은 '보이는 값'에서 찾고 바꾸기는 값 칸만(수식 안 글은 고를 때만), 잠긴 칸은 건너뛰고 건너뛴 수를 알림.
import { toast } from '../ui.js';
import { findBar } from '../edkit/findbar.js';
import { colLetter } from './xlsxcalc.js';
import { scrollToCell } from './xlsxgrid.js';
import { writeCells } from './xlsxkeys.js';
import { makeMatcher, cellText, replaceIn } from './xlsxsortcalc.js';

function allHits(ed, rx, formulas) {
    const sh = ed.sheet(), out = [];
    sh.rows.forEach((row, r) => {
        if (sh.filterHidden?.has(r)) return;
        row.forEach((raw, c) => {
            if (raw === '') return;
            rx.lastIndex = 0;
            if (rx.test(cellText(raw, ed.displayValue(sh, r, c), formulas))) out.push({ r, c });
        });
    });
    return out;
}

// D3: 한글 편집기와 같은 떠 있는 찾기 창(../edkit/findbar.js) — 표를 가리지 않고 띄운 채 계속 고침. 표(gridWrap) 밖에 붙임(표 글쇠가 칸 고치기로 받지 않게)
export function openFind(ed, replaceMode = false) {
    if (ed.finder?.box.isConnected) { ed.finder.focus(replaceMode || ed.finder.isRep()); return ed.finder; }
    const host = ed.gridWrap.parentElement;
    const f = ed.finder = findBar(host, { title: '찾기 · 바꾸기', hint: 'Ctrl+F · Ctrl+H', replace: replaceMode, value: ed.findLast || '',
        opts: [{ key: 'whole', label: '칸 전체가 같을 때만' }, { key: 'formulas', label: '수식 안 글도' }],
        next, one: replaceOne, all: replaceAll, onClose: () => { ed.finder = null; ed.focusGrid?.(); } });
    const { q, r, say } = f;
    const opts = () => ({ rx: makeMatcher(q.value, { whole: f.on('whole') }), formulas: f.on('formulas') });

    function next(forward = true) {
        const { rx, formulas } = opts();
        if (!rx) { q.focus(); return say('찾을 글을 쓰세요.'); }
        ed.findLast = q.value;
        const hits = allHits(ed, rx, formulas);
        if (!hits.length) { say(`'${q.value}' 가 없어요`); return null; }
        const { r: sr, c: sc } = ed.sel, ncols = ed.sheet().rows[0].length, here = sr * ncols + sc;
        let i = forward ? hits.findIndex(x => x.r * ncols + x.c > here) : hits.findLastIndex(x => x.r * ncols + x.c < here);
        if (i < 0) i = forward ? 0 : hits.length - 1;   // 끝까지 가면 처음부터 (앞으로는 끝부터)
        const h = hits[i];
        ed.select(h.r, h.c); scrollToCell(ed, h.r, h.c, 'center');
        say(`${hits.length}개 가운데 ${i + 1}번째 · ${colLetter(h.c)}${h.r + 1}`);
        return h;
    }
    function replaceOne() {
        const { rx, formulas } = opts();
        if (!rx) return q.focus();
        const sh = ed.sheet(), { r: cr, c } = ed.sel, raw = sh.rows[cr]?.[c] ?? '';
        const out = !sh.filterHidden?.has(cr) && !ed.isLocked(cr, c) ? replaceIn(raw, rx, r.value, formulas) : null;
        if (out !== null) writeCells(ed, [{ r: cr, c, v: out }], { select: false });
        next();
        r.focus({ preventScroll: true });
    }
    function replaceAll() {
        const { rx, formulas } = opts();
        if (!rx) return q.focus();
        if (ed.viewing) return ed.viewHint();
        const sh = ed.sheet(), list = [];
        let locked = 0, formula = 0;
        sh.rows.forEach((row, rr) => {
            if (sh.filterHidden?.has(rr)) return;
            row.forEach((raw, c) => {
                if (raw === '') return;
                const out = replaceIn(raw, rx, r.value, formulas);
                if (out === null) { rx.lastIndex = 0; if (raw.startsWith('=') && rx.test(ed.displayValue(sh, rr, c))) formula++; return; }
                if (ed.isLocked(rr, c)) { locked++; return; }
                list.push({ r: rr, c, v: out });
            });
        });
        const n = list.length ? writeCells(ed, list, { select: false }) : 0;
        const skip = [locked && `잠긴 칸 ${locked}개`, formula && `수식 칸 ${formula}개('수식 안 글도' 를 고르면 바꿈)`].filter(Boolean).join(', ');
        say(`${n}개를 바꿨어요${skip ? ` · 건너뜀: ${skip}` : ''} (Ctrl+Z 로 한 번에 되돌리기)`);
        if (n) toast(`${n}개를 바꿨어요`, 'ok');
    }
    f.focus(replaceMode);
    return f;
}
