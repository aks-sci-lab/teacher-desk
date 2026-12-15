// 한글 편집기 문자표 (K2, 한컴 Ctrl+F10): 공문에 자주 쓰는 기호를 묶음별로, 맨 앞은 최근 쓴 것. 누르면 커서 자리에 넣고 닫힘.
import { el, toast } from '../ui.js';
import { editDialog } from '../edkit/dialog.js';
import { GROUPS } from '../hwp/symbols.js';

const RECENT_KEY = 'desk.hwp.symbols';

export function recent() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(x => typeof x === 'string').slice(0, 16); } catch { return []; }
}
export function remember(ch) {
    const list = [ch, ...recent().filter(x => x !== ch)].slice(0, 16);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* 이번만 */ }
    return list;
}

export function open(ed) {
    if (ed.viewing) return toast('미리보기에서는 글을 넣을 수 없어요.');
    if (!ed.caret) return toast('기호를 넣을 자리를 먼저 누르세요.');
    let m = null;
    const put = ch => { remember(ch); m.close(); ed.typeText(ch); };
    const groups = recent().length ? [['최근', recent()], ...GROUPS] : GROUPS;
    const grid = el('div.hwp-sym-grid', { role: 'grid' });
    const show = i => {
        chips.forEach((c, k) => c.classList.toggle('on', k === i));
        grid.replaceChildren(...groups[i][1].map(ch => el('button.hwp-sym-ch', { type: 'button', title: `${ch} 넣기`, onclick: () => put(ch) }, ch)));
    };
    const chips = groups.map(([name], i) => el('button.hwp-sym-tab', { type: 'button', onclick: () => show(i) }, name));
    const keys = e => {
        const cells = [...grid.children], at = cells.indexOf(document.activeElement);
        const cols = Math.max(1, Math.round(grid.clientWidth / (cells[0]?.offsetWidth || 36)));
        const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
        if (d && at >= 0) { e.preventDefault(); cells[Math.max(0, Math.min(cells.length - 1, at + d))]?.focus(); return true; }
        return false;
    };
    show(0);
    // D3: 편집기 공통 창(../edkit/dialog.js)
    m = editDialog({ title: '문자표', body: [el('div.hwp-sym-tabs', ...chips), grid], note: 'Ctrl+F10 · 누르면 커서 자리에 넣어요', cancelLabel: '닫기',
        focus: grid.querySelector('button'), keys, cls: 'hwp-sym', back: () => ed.ime });
}
