import { h } from '../dom.js';
import { guardPaste, noticeBar } from '../guard.js';

export function mount(item, ctx) {
    const note = noticeBar();
    const hasLabel = item.rows.some((r) => r);
    const cur = () => ctx.get(item.id);
    const head = h('tr', null, hasLabel ? h('th', { class: 'corner' }) : null, item.cols.map((c) => h('th', null, c)));
    const body = item.rows.map((label, r) => h('tr', null,
        hasLabel ? h('th', { class: 'rowh', scope: 'row' }, label) : null,
        item.cols.map((_c, c) => {
            const given = item.given[r] && item.given[r][c];
            if (given) return h('td', { class: 'given' }, given);
            const inp = h('input', {
                type: 'text', class: 'cell', maxlength: 300, 'aria-label': `${label || r + 1}행 ${item.cols[c]}`,
                value: (cur()[r] && cur()[r][c]) || '', autocomplete: 'off',
            });
            if (item.noPaste) guardPaste(inp, { onPaste: () => ctx.noteTrace('pa'), onBig: () => ctx.noteTrace('big'), notice: note.show });
            inp.addEventListener('input', () => {
                const a = cur().map((row) => row.slice());
                a[r][c] = inp.value;
                ctx.set(item.id, a);
            });
            return h('td', null, inp);
        })));
    return h('div', { class: 'table-wrap' }, item.ex ? h('p', { class: 'ex' }, `예) ${item.ex}`) : null,
        h('table', { class: 'fill' }, h('thead', null, head), h('tbody', null, body)), note.el);
}
