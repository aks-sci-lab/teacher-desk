// 디자인을 입힌 장: 원고의 디자인 조각(slide.design.html)을 장에 얹음. 조각에는 글이 없고 자리표 <x-i> 만 있어, 글·식·그림은 늘 원고에서 가져옴.
// 조각은 서버가 정해 둔 태그·속성만으로 새로 쓴 것(desk/slideclean.py). 색과 글자 단계는 theme.js 의 .dz.
import { partsOf } from './follow.js';
import { drawTex } from './math.js';

const NS = 'http://www.w3.org/2000/svg';
const SPOT = ['part', 'n', 'r', 'c'];

// 디자인으로 보일 장인지. off: 원고와 어긋남(서버), over: 글이 디자인 자리보다 김(gauge.js 가 재어 window.js 가 적음)
export const dressed = slide => !!slide.design?.html && !slide.design.off && !slide.design.over;

// 원고 전체의 색 분위기를 장마다 적어 둠(tone 은 디자인을 안 입힌 장의 색. 고른 적이 없으면 처음 색 그대로) → 그리는 쪽은 장 하나만 받아도 됨
export function withLook(slides, look) {
    for (const s of slides) {
        if (look) s.tone = look;
        if (s.design) s.design.look = look || 'lesson';
    }
    return slides;
}

// 자리표가 가리키는 글. 항목 전체를 그대로 놓을 것은 undefined
export function wordsAt(slide, x, id, at) {
    if (id === 'title') return slide.title;
    if (id === 'eye') return slide.eye || slide.sec;
    if (at.part) return x[at.part];
    if (at.n != null) return x.items[+at.n];
    if (at.r != null) return (at.r === 'head' ? x.head : x.rows[+at.r])[+at.c];
    return x.t === 'text' || x.t === 'label' ? x.text : undefined;
}

// 크기를 견주는 막대·화살표·칸 → 도형 [태그, 속성]. AI 는 값만 적고 길이는 여기서 셈하므로 비율이 틀릴 수 없음. w·h: 놓을 상자의 px
export function barShapes({ kind, v, from = 0, max, dir, cell }, w, h) {
    const top = +max || +v + +from || 1;
    if (kind === 'cells') {   // 칸 하나의 자리에 틈까지 넣음 → 너비 = 칸×2 면 꼭 두 칸이 들어감. 상자를 넘으면 칸을 줄임
        let c = +cell || 60;
        const per = q => Math.max(1, Math.floor((w + .5) / q));
        while (c > 8 && (c > w + .5 || Math.ceil(v / per(c)) * c > h + .5)) c -= 1;
        const side = c - Math.max(2, Math.round(c / 12)), row = per(c);
        return Array.from({ length: +v }, (_, i) => ['rect', { x: (i % row) * c, y: Math.floor(i / row) * c, width: side, height: side }]);
    }
    if (kind === 'arrow') {   // 오른쪽으로. 화살촉 끝까지가 값
        const l = w * v / top, t = Math.min(h * .75, l), y = h / 2, b = h * .22;
        return [['path', { d: `M0 ${y - b}H${l - t}V0L${l} ${y}L${l - t} ${h}V${y + b}H0Z` }]];
    }
    const long = v / top, start = from / top;
    return [['rect', dir === 'right' ? { x: w * start, y: 0, width: w * long, height: h } : { x: 0, y: h - h * (start + long), width: w, height: h * long }]];
}

function drawBar(q) {
    const w = parseFloat(q.style.width), h = parseFloat(q.style.height), at = Object.fromEntries([...q.attributes].map(a => [a.name, a.value]));
    const svg = document.createElementNS(NS, 'svg'), put = (n, attrs) => { Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v)); return n; };
    put(svg, { width: w, height: h, viewBox: `0 0 ${w} ${h}` });
    svg.append(...barShapes(at, w, h).map(([tag, attrs]) => put(document.createElementNS(NS, tag), { ...attrs, fill: `var(--${at.color || 'main'})` })));
    q.append(svg);
}

// sheet: 지금 틀로 그려 둔 장. 그 안의 항목을 디자인의 자리로 옮기고 틀(.in)과 바꿈
export function dress(slide, sheet, { rich, tag, ids }) {
    const dz = document.createElement('div'), items = new Map(slide.cols.flat().map(x => [x.id, x]));
    const nodes = [...sheet.querySelectorAll('.it')], whole = new Map(slide.cols.flat().map((x, i) => [x.id, nodes[i]]));
    dz.className = `dz t-${slide.design.look || 'lesson'}`;
    dz.innerHTML = slide.design.html;
    sheet.parts = partsOf(dz);
    for (const n of dz.querySelectorAll('[data-with]')) {
        n.dataset.s = items.get(n.dataset.with)?.step ?? 0;
        n.removeAttribute('data-with');
    }
    Object.entries(slide.design.tie || {}).forEach(([i, s]) => { sheet.parts[i].dataset.s = s; });   // AI 가 빠뜨린 차례(follow.js, window.js 가 적음)
    for (const q of dz.querySelectorAll('x-m')) {
        const tex = q.textContent, got = drawTex(tex, false);
        if (got.bad) { q.className += ' raw'; continue; }
        q.innerHTML = `<span class="m">${got.html}</span>`;
        q.firstChild.dataset.tex = tex;
    }
    dz.querySelectorAll('x-bar').forEach(drawBar);
    const tagged = new Set();
    for (const q of dz.querySelectorAll('x-i')) {
        const id = q.getAttribute('id'), x = items.get(id), at = {};
        for (const k of SPOT) if (q.hasAttribute(k)) at[k] = q.getAttribute(k);
        ['id', ...SPOT].forEach(k => q.removeAttribute(k));
        const words = wordsAt(slide, x, id, at);
        if (words === undefined && x) {
            const n = whole.get(id);
            n.classList.remove('free');   // 손으로 놓은 자리는 기본 모양의 것
            n.removeAttribute('style');
            n.querySelectorAll('.bub.free').forEach(b => { b.classList.remove('free'); b.removeAttribute('style'); });
            q.append(n);
            if (x.t === 'fig' && !q.style.height) q.style.height = '420px';   // 그림은 칸에 맞춰 커지므로 높이가 꼭 있어야 보임
            continue;
        }
        q.append(...rich(words || ''));
        if (!x) { q.classList.add(id === 'title' ? 'tt' : 'eye'); continue; }
        if (x.extra && !tagged.has(id)) q.prepend(tag(x));
        tagged.add(id);
        q.classList.add('it');
        if (x.answer) q.classList.add('w7');
        q.dataset.s = x.step;
        if (ids) q.dataset.id = id;
    }
    sheet.querySelector('.in').replaceWith(dz);
}
