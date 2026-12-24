// 차시 슬라이드 재기: 화면에 그려 둔 한 장(모두 펼친 채)에서 상자 자리를 읽어 split.js judge 에 넘김. 줄여 그린 것도 1920×1080 값으로 되돌려 잼.
import { judge } from './split.js';

export function measure(sheet, kind) {
    const base = sheet.getBoundingClientRect(), k = base.width / 1920;
    if (!k) return null;   // 안 보이는 칸
    const conv = r => ({ l: (r.left - base.left) / k, t: (r.top - base.top) / k, r: (r.right - base.left) / k, b: (r.bottom - base.top) / k });
    const join = list => list.reduce((a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) }));
    const items = [], cols = [];
    const inked = root => {   // 글 줄 + 상자·그림이 실제로 차지한 자리
        const out = [...root.querySelectorAll('.bx, .no, .bub, .pic, table, .tag')].map(n => conv(n.getBoundingClientRect()));
        if (root.classList.contains('card')) out.push(conv(root.getBoundingClientRect()));
        const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
            if (!n.data.trim() || n.parentElement.closest('svg, style')) continue;
            const r = document.createRange();
            r.selectNodeContents(n);
            out.push(...[...r.getClientRects()].filter(x => x.width > 1).map(conv));
        }
        return out;
    };
    for (const n of sheet.querySelectorAll('.it')) {
        const ink = inked(n);
        if (!ink.length) continue;
        const col = conv(n.parentElement.getBoundingClientRect());
        items.push({ id: n.dataset.id, t: n.classList[1], box: join(ink), col, free: n.classList.contains('free') });
    }
    for (const n of sheet.querySelectorAll('.col')) cols.push(conv(n.getBoundingClientRect()));
    return judge({ kind, items, cols, bad: sheet.querySelectorAll('.raw').length });
}
