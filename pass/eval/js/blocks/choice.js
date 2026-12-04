import { h } from '../dom.js';

export function mount(item, ctx) {
    const list = h('div', { class: `choice${item.multi ? ' multi' : ''}`, role: item.multi ? 'group' : 'radiogroup' });
    const paint = () => {
        const sel = ctx.get(item.id) || [];
        [...list.children].forEach((b, i) => {
            const on = sel.includes(i);
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    };
    item.opts.forEach((o, i) => {
        list.appendChild(h('button', {
            type: 'button', class: 'choice-opt', 'data-i': i,
            onClick: () => {
                const cur = ctx.get(item.id) || [];
                let next;
                if (item.multi) next = cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i].sort((a, b) => a - b);
                else next = cur.includes(i) ? [] : [i];
                ctx.set(item.id, next);
                paint();
            },
        }, h('span', { class: 'choice-mark' }), h('span', { class: 'choice-txt' }, o)));
    });
    paint();
    return h('div', null, item.multi ? h('p', { class: 'ex' }, '여러 개를 고를 수 있어요.') : null, list);
}
