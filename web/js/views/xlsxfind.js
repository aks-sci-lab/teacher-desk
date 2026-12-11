// 📊 엑셀 편집기 X4 — 찾기·바꾸기 팝업 (Ctrl+F · Ctrl+H)
// 12-11 검토 6: 기본은 '보이는 값'에서 찾고 바꾸기는 값 칸만(수식 안 글은 고를 때만), 잠긴 칸은 건너뛰고 건너뛴 수를 알림.
import { el, toast, modal } from '../ui.js';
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

export function openFind(ed, replaceMode = false) {
    if (ed.findModal) { ed.findModal.focus(replaceMode); return; }
    const findInp = el('input', { type: 'search', placeholder: '찾을 글', value: ed.findLast || '' });
    const repInp = el('input', { type: 'text', placeholder: '바꿀 글 (비우면 지움)' });
    const whole = el('input', { type: 'checkbox' }), formulas = el('input', { type: 'checkbox' });
    const status = el('p.small.muted', { style: 'margin:0;min-height:1.4em' }, '');
    const opts = () => ({ rx: makeMatcher(findInp.value, { whole: whole.checked }), formulas: formulas.checked });

    const next = () => {
        const { rx, formulas: f } = opts();
        if (!rx) return findInp.focus();
        ed.findLast = findInp.value;
        const hits = allHits(ed, rx, f);
        if (!hits.length) { status.textContent = `'${findInp.value}' 가 없어요`; return null; }
        const { r: sr, c: sc } = ed.sel, ncols = ed.sheet().rows[0].length;
        let i = hits.findIndex(x => x.r * ncols + x.c > sr * ncols + sc);
        if (i < 0) i = 0;   // 끝까지 가면 처음부터
        const h = hits[i];
        ed.select(h.r, h.c); scrollToCell(ed, h.r, h.c, 'center');
        status.textContent = `${hits.length}개 가운데 ${i + 1}번째 · ${colLetter(h.c)}${h.r + 1}`;
        return h;
    };
    const replaceOne = () => {
        const { rx, formulas: f } = opts();
        if (!rx) return findInp.focus();
        const sh = ed.sheet(), { r, c } = ed.sel, raw = sh.rows[r]?.[c] ?? '';
        const out = !sh.filterHidden?.has(r) && !ed.isLocked(r, c) ? replaceIn(raw, rx, repInp.value, f) : null;
        if (out !== null) writeCells(ed, [{ r, c, v: out }], { select: false });
        next();
    };
    const replaceAll = () => {
        const { rx, formulas: f } = opts();
        if (!rx) return findInp.focus();
        if (ed.viewing) return ed.viewHint();
        const sh = ed.sheet(), list = [];
        let locked = 0, formula = 0;
        sh.rows.forEach((row, r) => {
            if (sh.filterHidden?.has(r)) return;
            row.forEach((raw, c) => {
                if (raw === '') return;
                const out = replaceIn(raw, rx, repInp.value, f);
                if (out === null) { rx.lastIndex = 0; if (raw.startsWith('=') && rx.test(ed.displayValue(sh, r, c))) formula++; return; }
                if (ed.isLocked(r, c)) { locked++; return; }
                list.push({ r, c, v: out });
            });
        });
        const n = list.length ? writeCells(ed, list, { select: false }) : 0;
        const skip = [locked && `잠긴 칸 ${locked}개`, formula && `수식 칸 ${formula}개('수식 안 글도' 를 고르면 바꿈)`].filter(Boolean).join(', ');
        status.textContent = `${n}개를 바꿨어요${skip ? ` · 건너뜀: ${skip}` : ''} (Ctrl+Z 로 한 번에 되돌리기)`;
        if (n) toast(`${n}개를 바꿨어요`, 'ok');
    };

    findInp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); next(); } });
    repInp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); replaceOne(); } });
    const row = (label, inp) => el('label', { style: 'display:grid;grid-template-columns:64px 1fr;gap:8px;align-items:center' }, label, inp);
    const body = el('div', { style: 'display:grid;gap:8px;padding:8px 22px 16px;min-width:360px', 'data-autosave': '1' },
        row('찾기', findInp), row('바꾸기', repInp),
        el('div', { style: 'display:flex;gap:16px;flex-wrap:wrap' },
            el('label', whole, ' 칸 전체가 같을 때만'), el('label', formulas, ' 수식 안 글도')),
        status);
    const m = modal({
        title: '찾기 · 바꾸기', body, backdropClose: true,
        actions: [
            el('button.btn.small', { type: 'button', onclick: replaceOne }, '바꾸기'),
            el('button.btn.small', { type: 'button', onclick: replaceAll }, '모두 바꾸기'),
            el('button.btn.small.primary', { type: 'button', onclick: next }, '다음 찾기'),
        ],
        onClose: () => { ed.findModal = null; ed.focusGrid?.({ preventScroll: true }); },
    });
    // 팝업을 오른쪽 위로 비켜 둬서 찾은 칸이 가려지지 않게
    m.box.closest('.modal-back')?.classList.add('xlsx-find-back');
    ed.findModal = { focus: rep => { (rep ? repInp : findInp).focus(); (rep ? repInp : findInp).select?.(); }, close: m.close };
    ed.findModal.focus(replaceMode && findInp.value);
    if (replaceMode && !findInp.value) findInp.focus();
}
