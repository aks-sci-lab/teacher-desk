import { h, clear } from '../dom.js';
import { enableDrag } from '../drag.js';

// 카드 idx 를 칸 bin(-1 = 카드 모음)으로 옮긴 새 답
export function placeCard(ans, idx, bin) {
    const next = ans.slice();
    if (idx < 0 || idx >= next.length) return next;
    next[idx] = bin;
    return next;
}

// 카드 selected 를 고른 채 카드 i 를 누름 → 놓을 칸(놓지 않으면 null). 다른 칸에 이미 놓인 카드 위도 그 칸으로 봄
export function tapTarget(ans, selected, i) {
    return selected >= 0 && selected !== i && ans[i] >= 0 && ans[i] !== ans[selected] ? ans[i] : null;
}

export function mount(item, ctx) {
    let selected = -1;
    const pool = h('div', { class: 'sort-pool bin', 'data-bin': '-1', 'aria-label': '카드 모음' });
    const bins = item.bins.map((name, b) => h('div', { class: 'sort-bin bin', 'data-bin': String(b) },
        h('div', { class: 'sort-bin-h' }, name), h('div', { class: 'sort-bin-list' })));
    const root = h('div', { class: 'sort' },
        h('p', { class: 'ex' }, '카드를 끌어서 알맞은 칸에 놓으세요. 카드를 누른 뒤 칸을 눌러도 돼요.'),
        pool, h('div', { class: 'sort-bins' }, bins));

    const move = (idx, bin) => {
        selected = -1;
        const a = placeCard(ctx.get(item.id), idx, bin);
        ctx.set(item.id, a);
        paint();
    };
    const tap = (i) => {
        const ans = ctx.get(item.id);
        const to = tapTarget(ans, selected, i);
        if (to !== null) { move(selected, to); return; }
        selected = selected === i ? -1 : i;
        paint();
    };
    const binOf = (el) => {
        const b = el && el.closest ? el.closest('.bin') : null;
        return b && root.contains(b) ? b : null;
    };
    const paint = () => {
        const ans = ctx.get(item.id);
        clear(pool);
        bins.forEach((b) => clear(b.lastChild));
        item.cards.forEach((txt, i) => {
            const card = h('button', { type: 'button', class: `sort-card${selected === i ? ' sel' : ''}`, 'data-card': i }, txt);
            enableDrag(card, {
                targetAt: binOf,
                onHover: (t) => [pool, ...bins].forEach((x) => x.classList.toggle('hot', x === t)),
                onDrop: (t) => move(i, Number(t.getAttribute('data-bin'))),
                onTap: () => tap(i),
            });
            card.addEventListener('click', (e) => { if (e.detail === 0) tap(i); }); // 키보드
            (ans[i] >= 0 ? bins[ans[i]].lastChild : pool).appendChild(card);
        });
        if (!pool.firstChild) pool.appendChild(h('span', { class: 'sort-empty' }, '모든 카드를 놓았어요'));
        root.classList.toggle('picking', selected >= 0);
    };
    root.addEventListener('click', (e) => {
        if (selected < 0 || e.target.closest('.sort-card')) return;
        const b = binOf(e.target);
        if (b) move(selected, Number(b.getAttribute('data-bin')));
    });
    paint();
    return root;
}
