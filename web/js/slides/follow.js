// 차례가 빠진 그림에 차례 물려주기: 디자인을 입힌 장에서 AI 가 차례를 달지 않은 도형·이름표가 누르기 전부터 떠 있는 것을 막음(12-28 학교 PC: AI 에게 다시 말해도 그대로였음).
// 그려 놓은 자리로만 봄 → ① 차례에 나오는 색 상자 위에 얹힌 것은 그 상자와 함께 ② 글 옆이나 줄 사이의 작은 화살표는 그 글과 함께. 뜻은 모르므로 이 둘이 아니면 그대로 둠.
const PARTS = 'rect, circle, ellipse, line, path, x-bar, p, x-m';
const EDGE = 6, SIDE = 60, GAP = 80, LONG = 320, THICK = 90, THIN = 8;

// 디자인 조각에 AI 가 그린 것들(막대·식을 그려 넣기 전에 불러야 차례가 늘 같음)
export const partsOf = dz => [...dz.querySelectorAll(PARTS)];

const inside = (a, b) => a.l >= b.l - EDGE && a.t >= b.t - EDGE && a.r <= b.r + EDGE && a.b <= b.b + EDGE;
const cross = (a, b, lo, hi) => Math.min(a[hi], b[hi]) - Math.max(a[lo], b[lo]);
const join = (a, b) => ({ l: Math.min(a.l, b.l), t: Math.min(a.t, b.t), r: Math.max(a.r, b.r), b: Math.max(a.b, b.b) });

// parts: [{ i, l, t, r, b, at: 그린 차례, line: 선으로 그린 것 }] 차례가 없는 것들
// boxes: [{ l, t, r, b, at, step }] 바탕이 칠해진 상자, words: [{ l, t, r, b, step }] 글·식 → { 번호: 차례 }
export function follow(parts, boxes, words) {
    const out = {}, left = [];
    for (const p of parts) {
        const home = boxes.filter(b => b.step && b.at < p.at && inside(p, b) && !words.some(w => !w.step && inside(w, b)))   // 처음부터 있는 글이 놓인 상자는 나중에 까는 바탕(강조)
            .sort((a, b) => (a.r - a.l) * (a.b - a.t) - (b.r - b.l) * (b.b - b.t))[0];
        if (home) out[p.i] = home.step; else left.push(p);
    }
    const groups = [];   // 닿아 있는 것끼리 한 덩어리(화살표의 줄기와 촉)
    for (const p of left) {
        const near = groups.filter(g => cross(g, p, 'l', 'r') > -EDGE && cross(g, p, 't', 'b') > -EDGE);
        near.forEach(g => groups.splice(groups.indexOf(g), 1));
        groups.push(near.reduce((a, g) => ({ ...join(a, g), all: [...a.all, ...g.all] }), { ...join(p, p), all: [p] }));
    }
    for (const g of groups) {
        const [thin, long] = [g.r - g.l, g.b - g.t].sort((a, b) => a - b);
        if (!g.all.every(p => p.line) || thin < THIN || thin > THICK || long > LONG) continue;
        const others = [...boxes, ...words].filter(o => !inside(g, o));
        const next = (side, across) => {   // 양쪽에서 가장 가까운 것들의 차례
            const [lo, hi, a, z, far] = across ? ['l', 'r', 't', 'b', SIDE] : ['t', 'b', 'l', 'r', GAP];
            const near = others.filter(o => cross(o, g, a, z) >= Math.min(o[z] - o[a], g[z] - g[a]) / 2).map(o => [side ? o[lo] - g[hi] : g[lo] - o[hi], o.step]).filter(([d]) => d > -EDGE && d <= far);
            return near.length ? [near.sort((x, y) => x[0] - y[0])[0][1]] : [];
        };
        const beside = [...next(0, true), ...next(1, true)], step = Math.max(0, ...(beside.length ? beside : [...next(0, false), ...next(1, false)]));
        if (step) g.all.forEach(p => { out[p.i] = step; });
    }
    return out;
}

// 화면에 놓인 장(dress.js 가 그림)을 읽어 follow 에 넘김 → { 번호: 차례 }
export function followers(sheet) {
    const dz = sheet.querySelector('.dz'), parts = sheet.parts || [];
    if (!dz || !dz.querySelector('[data-s]:not([data-s="0"])')) return {};
    const base = sheet.getBoundingClientRect(), all = [...dz.querySelectorAll('*')], at = new Map(all.map((n, i) => [n, i]));
    const area = r => ({ l: r.left - base.left, t: r.top - base.top, r: r.right - base.left, b: r.bottom - base.top });
    const step = n => { let s = 0; for (let q = n; q && q !== sheet; q = q.parentElement) s = Math.max(s, +(q.dataset.s || 0)); return s; };
    const painted = n => !/^(transparent|rgba\(.*, 0\))$/.test(getComputedStyle(n).backgroundColor);
    const boxes = [...[...dz.querySelectorAll('div, x-i')].filter(painted), ...parts.filter(n => n.tagName === 'rect' && getComputedStyle(n).fill !== 'none')]
        .map(n => ({ ...area(n.getBoundingClientRect()), at: at.get(n), step: step(n) }));
    const words = [...dz.querySelectorAll('x-i')].flatMap(n => {   // 칸이 아니라 글이 실제로 놓인 자리
        const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), got = [...n.querySelectorAll('svg, img')].map(q => q.getBoundingClientRect()), g = document.createRange();
        while (w.nextNode()) { g.selectNodeContents(w.currentNode); got.push(...g.getClientRects()); }
        const real = got.filter(r => r.width > 1 && r.height > 1).map(area);
        return real.length ? [{ ...real.reduce(join), step: step(n) }] : [];
    });
    return follow(parts.flatMap((n, i) => (n.closest('[data-s]') ? [] : [{ i, ...area(n.getBoundingClientRect()), at: at.get(n), line: n.tagName === 'path' || n.tagName === 'line' }])), boxes, words);
}
