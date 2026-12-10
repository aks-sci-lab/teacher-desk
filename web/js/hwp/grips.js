// 한글 편집기 표 경계선 끌기 손잡이: 세로선은 칸 너비, 가로선은 줄 높이 (2026-12-10 "셀 높이 변경이 안되" 로 가로선 더함)
import { el, guarded } from '../ui.js';
import { TABLE } from './core.js';

// 고른 칸이 든 표의 경계선마다 끌 손잡이
export function drawGrips(ed) {
    for (const g of ed.pane.querySelectorAll('.hwp-colgrip, .hwp-rowgrip')) g.remove();
    const s = ed.doc && ed.curSlot();
    if (!s || s.table == null) return;
    const [a, b, c] = s.table.split('|').map(Number);
    let cells;
    try { cells = JSON.parse(ed.doc.getTableCellBboxesAtPage(a, b, c, s.page)); } catch { return; }
    if (!cells.length) return;
    const inner = ed.pane.querySelectorAll('.hwp-inner')[s.page];
    const x1 = Math.min(...cells.map(k => k.x)), y1 = Math.min(...cells.map(k => k.y)), y2 = Math.max(...cells.map(k => k.y + k.h));
    const x2 = Math.max(...cells.map(k => k.x + k.w));
    const uniq = list => [...new Set(list.map(v => Math.round(v * 10) / 10))].sort((p, q) => p - q);
    for (const x of uniq(cells.map(k => k.x + k.w)).filter(x => x > x1 + 1)) {
        grip(ed, inner, s, 'col', x, `left:${x - 4}px;top:${y1}px;height:${y2 - y1}px`, '끌어서 칸 너비 바꾸기');
    }
    for (const y of uniq(cells.map(k => k.y + k.h)).filter(y => y > y1 + 1)) {
        grip(ed, inner, s, 'row', y, `left:${x1}px;top:${y - 3}px;width:${x2 - x1}px`, '끌어서 줄 높이 바꾸기');
    }
}

function grip(ed, inner, s, kind, at, style, title) {
    const col = kind === 'col';
    const g = el(`div.hwp-${kind}grip`, { title, style });
    const prop = col ? 'left' : 'top';
    g.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation();
        g.setPointerCapture(e.pointerId);
        const start = col ? e.clientX : e.clientY;
        const move = ev => { g.style[prop] = `${at - (col ? 4 : 3) + ((col ? ev.clientX : ev.clientY) - start) / ed.scale}px`; g.classList.add('drag'); if (col) ed.guide(ev.clientX); };
        const up = ev => {
            g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up);
            if (col) ed.guide(null);
            const d = ((col ? ev.clientX : ev.clientY) - start) / ed.scale;
            if (Math.abs(d) < 1) { g.style[prop] = `${at - (col ? 4 : 3)}px`; g.classList.remove('drag'); return; }
            guarded(() => ed.tool(() => (col ? TABLE.resizeBorder : TABLE.resizeRowBorder)(ed.doc, s.table, at, d)))();
        };
        g.addEventListener('pointermove', move); g.addEventListener('pointerup', up);
    });
    inner.append(g);
}
