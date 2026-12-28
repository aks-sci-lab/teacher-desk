// 차시 슬라이드 재기: 화면에 그려 둔 한 장(모두 펼친 채)에서 상자 자리를 읽어 split.js judge 에 넘김. 줄여 그린 것도 1920×1080 값으로 되돌려 잼.
import { judge } from './split.js';

export function measure(sheet, kind) {
    const base = sheet.getBoundingClientRect(), k = base.width / 1920;
    if (!k) return null;   // 안 보이는 칸
    if (sheet.querySelector('.dz')) return { over: { down: 0, right: 0 }, wide: [], clash: [], fill: 1, bad: 0, sparse: false, say: [], sizes: {}, room: 0 };   // 디자인을 입힌 장은 gauge.js 가 잼
    const conv = r => ({ l: (r.left - base.left) / k, t: (r.top - base.top) / k, r: (r.right - base.left) / k, b: (r.bottom - base.top) / k });
    const join = list => list.reduce((a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) }));
    const items = [], cols = [], sizes = {};
    const inked = root => {   // 글 줄 + 상자·그림이 실제로 차지한 자리
        const out = [...root.querySelectorAll('.bx, .no, .bub:not(.free), .pic, table, .tag')].map(n => conv(n.getBoundingClientRect()));
        if (root.classList.contains('card')) out.push(conv(root.getBoundingClientRect()));
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
            if (!n.data.trim() || n.parentElement.closest(root.classList.contains('bub') ? 'svg, style' : 'svg, style, .bub.free')) continue;
            const r = document.createRange();
            r.selectNodeContents(n);
            out.push(...[...r.getClientRects()].filter(x => x.width > 1).map(conv));
        }
        return out;
    };
    for (const n of sheet.querySelectorAll('.it')) {
        const own = n.getBoundingClientRect();
        if (!n.classList.contains('free')) sizes[n.dataset.id] = Math.round(own.height / k);
        const ink = inked(n);
        if (!ink.length) continue;
        const col = conv(n.parentElement.getBoundingClientRect());
        items.push({ id: n.dataset.id, t: n.classList[1], box: join(ink), col, free: n.classList.contains('free') });
        const bub = n.querySelector('.bub.free');   // 손으로 놓은 말풍선은 식과 따로 잼
        if (bub) items.push({ id: n.dataset.id, t: 'bub', box: conv(bub.getBoundingClientRect()), col, free: true });
    }
    for (const n of sheet.querySelectorAll('.col')) cols.push(conv(n.getBoundingClientRect()));
    const body = sheet.querySelector('.cols');
    // sizes·room: 넘친 장을 나눌 때 쓰는 항목 높이와 단 높이(fit.js)
    return { ...judge({ kind, items, cols, bad: sheet.querySelectorAll('.raw').length }), sizes, room: body ? Math.round(body.getBoundingClientRect().height / k) : 0 };
}
