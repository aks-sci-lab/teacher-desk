// 교과서 그림 잘라 넣기: 화면 없이 되는 계산(쪽·이름표 찾기, 둘레 다듬기, 상자, 글자 크기). node 시험이 그대로 부름. 칸은 crop.js.
// 상자 box 는 쪽 안의 [왼, 위, 오른, 아래] 0~1.

const bare = s => String(s || '').normalize('NFKC').replace(/[\s.·]/g, '');
const noPart = s => s.replace(/\([가-힣a-z]\)$/i, '');

export const isHole = (x, pic) => x.t === 'fig' && !(x.src && pic(x.src.slice(4)));

// 그림 자리 → 열 쪽(PDF). 고른 쪽 안에서 찍힌 번호로 찾고, 모르면 고른 첫 쪽
export function pageFor(fig, picked, nos) {
    if (fig.cut && picked.includes(fig.cut.p)) return fig.cut.p;
    return picked.find(p => fig.page != null && nos[p - 1] === fig.page) ?? picked[0];
}

// 그림 설명 줄 찾기: 이름으로 시작하는 줄 가운데 글자가 가장 작은 것(본문 문장은 글자가 큼). items: pageItems. → [왼, 위, 오른, 아래](pt) 또는 null
export function captionAt(items, ref) {
    const want = noPart(bare(ref));
    if (!/\d/.test(want)) return null;
    const lines = [];
    for (const x of items) {
        if (!x.str.trim()) continue;
        const line = lines.find(n => Math.abs(n.b - x.b) < 2 && x.l >= n.r - 2 && x.l - n.r < 3 * (x.b - x.t));
        if (!line) lines.push({ ...x });
        else Object.assign(line, { str: line.str + x.str, r: Math.max(line.r, x.r), t: Math.min(line.t, x.t) });
    }
    const hit = lines.filter(n => { const s = bare(n.str); return s.startsWith(want) && !/^\d/.test(s.slice(want.length)); }).sort((a, b) => (a.b - a.t) - (b.b - b.t))[0];
    return hit ? [hit.l, hit.t, hit.r, hit.b] : null;
}

// 같은 그림의 다른 빈 자리들(함께 채움). '그림 1-8' 과 '그림 1-8(가)' 는 다른 것
export const twins = (figs, fig, pic) => (/\d/.test(fig.ref || '') ? figs.filter(x => x !== fig && x.id !== fig.id && isHole(x, pic) && bare(x.ref) === bare(fig.ref) && x.page === fig.page) : []);

// 두 점 → 상자. 아주 작으면 그냥 누른 것이라 null
export function boxOf([x, y], [u, v]) {
    const box = [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
    return box[2] - box[0] < 0.02 || box[3] - box[1] < 0.015 ? null : box;
}

// 모서리 끌기. corner: 'lt'·'rt'·'lb'·'rb'
export function pull(box, corner, [x, y]) {
    const [l, t, r, b] = box, min = 0.02;
    return [corner[0] === 'l' ? Math.min(x, r - min) : l, corner[1] === 't' ? Math.min(y, b - min) : t, corner[0] === 'r' ? Math.max(x, l + min) : r, corner[1] === 'b' ? Math.max(y, t + min) : b];
}

// 둘레의 흰 줄을 버리고 조금(1.5%)만 남긴 상자. px: 그 상자를 그린 { data, width, height }. 모두 희거나 바탕이 색이면 그대로
export function trim(box, { data, width: w, height: h }) {
    const ink = i => data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240;
    const row = y => { for (let x = 0; x < w; x++) if (ink((y * w + x) * 4)) return true; return false; };
    let t = 0, b = h - 1, l = w, r = -1;
    while (t < h && !row(t)) t++;
    if (t === h) return box;
    while (!row(b)) b--;
    for (let y = t; y <= b; y++) {
        for (let x = 0; x < l; x++) if (ink((y * w + x) * 4)) { l = x; break; }
        for (let x = w - 1; x > r; x--) if (ink((y * w + x) * 4)) { r = x; break; }
    }
    const pad = Math.round(Math.max(w, h) * 0.015), bw = box[2] - box[0], bh = box[3] - box[1];
    return [box[0] + bw * Math.max(0, l - pad) / w, box[1] + bh * Math.max(0, t - pad) / h, box[0] + bw * Math.min(w, r + 1 + pad) / w, box[1] + bh * Math.min(h, b + 1 + pad) / h];
}

// 자른 자리 안 글자가 슬라이드(1920×1080)에서 몇 px 로 보일지. shown: 놓인 그림의 너비(px). 글자가 없으면 0
export function letterSize({ width, height, items }, [l, t, r, b], shown) {
    const inside = items.filter(x => x.str.trim() && x.l >= l * width - 1 && x.r <= r * width + 1 && x.t >= t * height - 1 && x.b <= b * height + 1).map(x => x.b - x.t).sort((p, q) => p - q);
    return inside.length ? Math.round(inside[inside.length >> 1] * shown / ((r - l) * width)) : 0;
}

// 가린 문제(수행평가에 낼 것)를 하얗게 덮음. view: canvas 가 쪽의 어느 자리를 그린 것인지
export function whiteOut(canvas, boxes, view = [0, 0, 1, 1]) {
    const c = canvas.getContext('2d'), kx = canvas.width / (view[2] - view[0]), ky = canvas.height / (view[3] - view[1]);
    c.fillStyle = '#fff';
    for (const [l, t, r, b] of boxes) c.fillRect((l - view[0]) * kx, (t - view[1]) * ky, (r - l) * kx, (b - t) * ky);
    return canvas;
}
