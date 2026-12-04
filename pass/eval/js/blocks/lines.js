import { h } from '../dom.js';
import { countChars } from '../sheet.js';
import { guardPaste, noticeBar } from '../guard.js';

export function mount(item, ctx) {
    const ta = h('textarea', {
        class: 'lines-ta', rows: item.n, maxlength: item.max, placeholder: item.ph || '여기에 쓰세요', 'aria-label': item.ask || '서술 칸',
        spellcheck: 'false', value: ctx.get(item.id) || '',
    });
    const cnt = h('span', { class: 'lines-cnt' });
    const hint = item.min ? `${item.min}자 이상 쓰세요` : '';
    const paint = () => {
        const n = countChars(ta.value);
        cnt.textContent = `${n}자${hint ? ` · ${hint}` : ''}`;
        cnt.classList.toggle('ok', !!item.min && n >= item.min);
    };
    const note = noticeBar();
    if (item.noPaste) guardPaste(ta, { onPaste: () => ctx.noteTrace('pa'), onBig: () => ctx.noteTrace('big'), notice: note.show });
    ta.addEventListener('input', () => { paint(); ctx.set(item.id, ta.value); });
    paint();
    return h('div', { class: 'lines' }, item.ex ? h('p', { class: 'ex' }, `예) ${item.ex}`) : null, ta,
        h('div', { class: 'lines-foot' }, note.el, cnt));
}
