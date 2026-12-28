// 그려진 한 장(1920×1080)을 읽어 파워포인트에 옮길 조각 목록으로 바꿈. 지금 틀(.sheet > .in)과 디자인을 입힌 장(.dz) 둘 다 이 함수 하나로.
// 조각: shape(도형) · text(글상자·카드·말풍선·목록) · eq(식) · table(표) · pic(그림).
// lost: 화면에 있는데 못 옮긴 글·식. 비어 있어야 하고, 남으면 저장하기 전에 알림.
import { drawTex } from './math.js';

const nums = c => (c || '').match(/[\d.]+/g)?.map(Number);
const hex2 = v => Math.round(v).toString(16).padStart(2, '0').toUpperCase();
const b64 = text => btoa(unescape(encodeURIComponent(text)));
const px = v => parseFloat(v) || 0;
const flat = s => s.replace(/\s+/g, '');

async function toPng(src, w, h, scale, wait = 0) {
    const im = new Image();
    im.src = src;
    await im.decode();
    if (wait) await new Promise(ok => setTimeout(ok, wait));   // 그림에 담은 글꼴이 먹을 때까지
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/png').split(',')[1];
}
const svgUrl = text => `data:image/svg+xml;base64,${b64(text)}`;

// dry: 자리만 재고 그림·파워포인트용 식은 만들지 않음(gauge.js). fontCss: 그림 속 글자용 글꼴(@font-face 글, fonts.js embedFonts). SVG 를 그림으로 바꿀 때는 쪽에 받아 둔 글꼴이 안 먹음
export async function scene(sheet, slide, { fontCss = '', dry = false } = {}) {
    const root = sheet.querySelector('.dz') || sheet, base = sheet.getBoundingClientRect();
    const items = [], seenText = [], seenEq = new Set(), lost = [];
    const byId = new Map(slide.cols.flat().map(x => [x.id, x]));
    const mml = (tex, display) => (dry ? '' : window.MathJax.tex2mml(tex, { display }));
    const css = e => getComputedStyle(e);
    const rect = r => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height });
    const box = e => rect(e.getBoundingClientRect());
    const paper = nums(css(root).backgroundColor);
    const steps = e => { const out = []; for (let n = e; n && n !== sheet; n = n.parentElement) if (n.dataset.s) out.push(+n.dataset.s); return out; };   // 묶음이 더 늦게 나오면 안의 것도 그때
    const step = e => Math.max(0, ...steps(e));
    const shown = e => { const s = css(e); return s.display !== 'none' && s.visibility !== 'hidden'; };
    const alpha = e => { let a = 1; for (let n = e; n && n !== sheet; n = n.parentElement) a *= +css(n).opacity; return a; };
    // 색 → RRGGBB. 비치는 색·흐린 항목(.again)은 바탕과 섞은 색으로
    const color = (c, e) => {
        const v = nums(c);
        if (!v || c === 'none' || v[3] === 0) return null;
        const a = (v[3] ?? 1) * (e ? alpha(e) : 1);
        return v.slice(0, 3).map((x, i) => hex2(x * a + paper[i] * (1 - a))).join('');
    };
    const skin = e => {   // 바탕·테두리
        const s = css(e), sw = px(s.borderTopWidth), fill = color(s.backgroundColor, e);
        return fill || sw ? { f: fill, s: sw ? color(s.borderTopColor, e) : null, sw, dash: s.borderTopStyle === 'dashed', r: px(s.borderTopLeftRadius) } : null;
    };

    // ---- 글 한 문단 ----
    function para(n) {
        const s = css(n), fs = px(s.fontSize), lh = px(s.lineHeight) || fs * 1.45, runs = [], tops = [], math = [], pre = s.whiteSpace.startsWith('pre');
        let l = 1e9, r = 0;
        const wide = q => { l = Math.min(l, q.left - base.left); r = Math.max(r, q.right - base.left); };
        const say = (t, e) => {
            const c = css(e), one = { t, b: +c.fontWeight >= 600, c: color(c.color, e) }, size = px(c.fontSize);
            if (e.tagName === 'SUP') one.sup = 1;
            else if (Math.abs(size - fs) > .5) one.fs = size;
            const mark = e.closest('.tag');
            if (mark && mark !== n) one.hl = color(css(mark).backgroundColor, mark);
            runs.push(one);
        };
        const go = e => {
            for (const c of e.childNodes) {
                if (c.nodeType === 3) {
                    if (!c.data) continue;
                    const g = document.createRange();
                    g.selectNodeContents(c);
                    for (const q of g.getClientRects()) if (q.width > .5) { wide(q); if (Math.abs(px(css(e).fontSize) - fs) < .5) tops.push(q.top - base.top); }
                    seenText.push(c);
                    (pre ? c.data.split('\n') : [c.data]).forEach((t, i) => {
                        if (i) runs.push({ br: 1 });
                        t = t.replace(/[ \t\r\n]+/g, ' ');
                        if (!runs.length || runs.at(-1).br) t = t.replace(/^ /, '');
                        if (t) say(t, e);
                    });
                } else if (c.nodeType !== 1 || !shown(c)) continue;
                else if (c.tagName === 'BR') runs.push({ br: 1 });
                else if (c.classList.contains('m')) {
                    if (!c.dataset.tex) continue;   // 못 옮긴 식은 끝에서 lost 로
                    wide(c.getBoundingClientRect());
                    for (const q of c.querySelectorAll('svg')) if (q.parentElement.closest('svg') === null) math.push(box(q));
                    seenEq.add(c);
                    runs.push({ tex: c.dataset.tex, mml: mml(c.dataset.tex, false), c: color(css(c).color, c) });
                } else if (c.classList.contains('tag')) { go(c); runs.push({ t: ' ', b: false }); } else if (c.tagName.toLowerCase() !== 'svg') go(c);
            }
        };
        go(n);
        while (runs.length && (runs.at(-1).br || runs.at(-1).t?.trim() === '')) runs.pop();
        if (!runs.length) return null;
        const b = box(n), cx = b.x + px(s.paddingLeft) + px(s.borderLeftWidth), cy = b.y + px(s.paddingTop) + px(s.borderTopWidth);
        const cw = b.w - px(s.paddingLeft) - px(s.paddingRight) - 2 * px(s.borderLeftWidth);
        const lines = tops.sort((a, z) => a - z).filter((t, i) => !i || t - tops[i - 1] > lh * .5);   // 같은 줄의 글자는 하나로
        const over = n.scrollWidth - n.clientWidth > 1 && s.overflow === 'hidden' ? n.clientWidth / n.scrollWidth : 1;   // 말줄임표로 잘린 줄은 글자를 줄여 다 담음
        return { runs, fs: fs * Math.max(.7, over), n: Math.max(1, lines.length), lh: lines.length > 1 ? (lines.at(-1) - lines[0]) / (lines.length - 1) : lh,
            y: lines[0] ?? cy + (lh - fs * 1.448) / 2, x: cx, w: cw, ix: l, iw: r - l, al: { center: 'ctr', right: 'r' }[s.textAlign] || 'l', c: color(s.color, n),
            ...(math.length ? { mt: Math.min(...math.map(q => q.y)), mb: Math.max(...math.map(q => q.y + q.h)) } : {}) };   // 글 속 식의 위·아래 끝: 분수는 줄보다 큼
    }
    const joined = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.max(a.x + a.w, b.x + b.w) - Math.min(a.x, b.x), h: Math.max(a.y + a.h, b.y + b.h) - Math.min(a.y, b.y) });
    const text = (paras, e, more = {}) => { paras = paras.filter(Boolean); if (paras.length) items.push({ k: 'text', paras, step: step(e), ...more }); };

    // ---- 식 한 줄 ----
    async function eq(tex, node, block, bold) {
        const drawn = [...node.querySelectorAll('svg')].filter(q => q.getBoundingClientRect().width);
        if (!drawn.length) return;
        const r = drawn.map(box).reduce(joined), s = css(node), c = color(s.color, node);
        let one = drawTex(tex, block).html.replace(/^<svg(?![^>]*xmlns=)/, '<svg xmlns="http://www.w3.org/2000/svg"').replace(/currentColor/g, `#${c}`)
            .replace(/width="[^"]*"/, `width="${r.w}"`).replace(/height="[^"]*"/, `height="${r.h}"`);
        if (bold) one = one.replace(/stroke-width="0"/g, 'stroke-width="26"');
        drawn.forEach(q => seenEq.add(q.closest('.m') || q));
        items.push({ k: 'eq', tex, mml: mml(tex, block), ...r, fs: px(s.fontSize), c, b: !!bold, step: step(node), png: dry ? '' : await toPng(svgUrl(one), r.w, r.h, 3) });
    }

    // ---- 도형(디자인 장의 SVG) ----
    const at = (m, x, y) => new DOMPoint(x, y).matrixTransform(m);
    async function shape(n) {
        const s = css(n), m = n.getScreenCTM(), t = n.tagName.toLowerCase(), k = Math.hypot(m.a, m.b), g = a => n[a].baseVal.value;
        const it = { k: 'shape', f: s.fill === 'none' ? null : color(s.fill, n), s: s.stroke === 'none' ? null : color(s.stroke, n), sw: px(s.strokeWidth) * k,
            dash: s.strokeDasharray !== 'none', cap: s.strokeLinecap, step: step(n), rot: Math.atan2(m.b, m.a) * 180 / Math.PI };
        const even = Math.abs(m.a * m.c + m.b * m.d) < 1e-3 && Math.abs(Math.hypot(m.c, m.d) - k) < 1e-3 && m.a * m.d - m.b * m.c > 0;   // 돌리기·같은 비율로 키우기만 한 것
        const put = (cx, cy, w, h, more) => { const p = at(m, cx, cy); items.push({ ...it, ...more, x: p.x - w * k / 2 - base.left, y: p.y - h * k / 2 - base.top, w: w * k, h: h * k }); return true; };
        const trail = d => { items.push({ ...it, g: 'path', d, ...(dry ? { b: box(n) } : {}), m: [m.a, m.b, m.c, m.d, m.e - base.left, m.f - base.top] }); return true; };
        if (t === 'rect' && even) return put(g('x') + g('width') / 2, g('y') + g('height') / 2, g('width'), g('height'), { g: 'rect', r: g('rx') * k });
        if (t === 'circle' && even) return put(g('cx'), g('cy'), 2 * g('r'), 2 * g('r'), { g: 'ellipse', rot: 0 });
        if (t === 'ellipse' && even) return put(g('cx'), g('cy'), 2 * g('rx'), 2 * g('ry'), { g: 'ellipse' });
        if (t === 'line') return trail(`M${g('x1')} ${g('y1')}L${g('x2')} ${g('y2')}`);
        if (t === 'path' && !/[^MLHVCSQTAZmlhvcsqtaz\d\s,.eE+-]/.test(n.getAttribute('d'))) return trail(n.getAttribute('d'));
        return picture(n.ownerSVGElement, n);   // 못 옮기는 도형은 그것만 그림으로
    }
    async function picture(svg, only) {   // only: 이 도형만 남기고 그림으로 (자리는 그 도형이 차지한 네모)
        const r = box(only || svg), pad = only ? px(css(only).strokeWidth) + 2 : 0;
        if (dry) { items.push({ k: 'pic', svg: !!only, ...r }); return true; }
        const c = svg.cloneNode(true);
        if (only) {
            const all = [...svg.querySelectorAll('*')], i = all.indexOf(only), copies = [...c.querySelectorAll('*')];
            copies.forEach((q, j) => { if (j !== i && !q.contains(copies[i]) && !['defs', 'linearGradient', 'marker', 'clipPath'].includes(q.tagName)) q.setAttribute('visibility', 'hidden'); });
        }
        const look = (a, b) => { const s = css(a); for (const p of ['fill', 'stroke', 'color', 'font-size', 'font-family', 'font-weight']) b.style.setProperty(p, s.getPropertyValue(p)); };
        look(svg, c);
        [...svg.querySelectorAll('*')].forEach((q, i) => look(q, c.querySelectorAll('*')[i]));
        const whole = box(svg), x = r.x - pad, y = r.y - pad, w = r.w + 2 * pad, h = r.h + 2 * pad;
        c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        Object.entries({ x: whole.x - x, y: whole.y - y, width: whole.w, height: whole.h }).forEach(([k, v]) => c.setAttribute(k, v));
        c.style.overflow = 'visible';
        const out = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><style>${fontCss}</style>${new XMLSerializer().serializeToString(c)}</svg>`;
        items.push({ k: 'pic', data: await toPng(svgUrl(out), w, h, 2, c.querySelector('text') ? 250 : 0), x, y, w, h, alt: '', step: step(only || svg) });
        return true;
    }
    async function photo(im) {   // object-fit: contain 으로 실제 그려진 자리
        await im.decode().catch(() => {});
        const b = box(im), k = Math.min(b.w / im.naturalWidth, b.h / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k;
        const name = byId.get(im.closest('[data-id]')?.dataset.id)?.src?.slice(4) || '';   // 저장해 둔 그림은 이름만 보내고 서버가 넣음. 파워포인트가 모르는 형식만 PNG 로 바꿔 보냄
        items.push({ k: 'pic', ...(dry || /\.(png|jpg)$/.test(name) ? { src: name } : { data: await toPng(im.src, im.naturalWidth, im.naturalHeight, Math.min(1, 1920 / im.naturalWidth)) }), x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h,
            alt: im.alt || '', step: step(im) });
    }

    // ---- 표 ----
    function table(t) {
        const rows = [...t.rows], edge = e => { const s = css(e); return px(s.borderBottomWidth) ? { c: color(s.borderBottomColor, e), w: px(s.borderBottomWidth) } : null; };
        items.push({ k: 'table', ...box(t), cols: [...rows[0].cells].map(c => box(c).w), step: step(t),
            rows: rows.map(r => ({ h: box(r).h, cells: [...r.cells].map(c => ({ ...para(c), f: color(css(c).backgroundColor, c), line: edge(c), pad: [px(css(c).paddingLeft), px(css(c).paddingTop)] })) })) });
    }

    // ---- 화면을 위에서 아래로 훑음 ----
    const isText = e => ['P', 'H2', 'LI'].includes(e.tagName) || e.matches('.no, .bub, .tag') || (e.tagName === 'X-I' && !e.querySelector('.it, .ln'));
    // 글만 든 상자(카드·말풍선·빈 그림 자리)는 도형 하나에 글을 담음 → 파워포인트에서 옮기면 글도 따라감
    function plainBox(e) {
        if (isText(e)) return [e];
        if (e.querySelector('svg:not(.m svg), img, table, ul, .ln, x-m')) return null;
        const own = [], go = q => { for (const c of q.children) if (isText(c)) own.push(c); else if (skin(c)) own.push(null); else go(c); };
        go(e);
        const same = own.length && own.every(c => c && !(c !== e && skin(c)) && step(c) === step(e));
        if (!same) return null;
        const b = own.map(box);
        return b.every((q, i) => !i || (q.y >= b[i - 1].y + b[i - 1].h - 1 && Math.abs(q.x - b[0].x) < 2)) ? own : null;   // 위아래로만 쌓인 것
    }
    async function walk(e) {
        if (!shown(e)) return;
        const tag = e.tagName.toLowerCase();
        if (tag === 'svg') {
            if (e.closest('.pic')) await picture(e);
            else for (const q of e.querySelectorAll('rect, circle, ellipse, line, path, polygon, polyline, text')) await shape(q);
            return;
        }
        if (tag === 'img') return photo(e);
        if (tag === 'table') return table(e);
        if (tag === 'x-m') return e.firstElementChild ? eq(e.firstElementChild.dataset.tex, e, false, false) : text([para(e)], e);
        if (tag === 'ul') {
            const dot = getComputedStyle(e.firstElementChild, '::before').backgroundColor;
            return text([...e.children].map(para).map(p => p && { ...p, dot: color(dot, e) }), e, { name: '목록' });
        }
        if (e.classList.contains('ln')) {
            const x = byId.get(e.closest('[data-id]')?.dataset.id), bx = e.querySelector('.bx'), it = e.closest('.it');
            const s = css(bx), hl = px(s.outlineWidth), sk = skin(bx);
            if (sk) {
                const b = box(bx);
                if (s.outlineStyle !== 'none' && hl) items.push({ k: 'shape', g: 'rect', x: b.x - hl, y: b.y - hl, w: b.w + 2 * hl, h: b.h + 2 * hl, r: sk.r, f: color(s.outlineColor, bx), s: null, rot: 0, step: step(e) });
                if (sk.sw) items.push({ k: 'shape', g: 'rect', ...b, ...sk, f: null, rot: 0, inset: 1, step: step(e) });
            }
            if (x?.tex) await eq(x.tex, bx, true, it?.classList.contains('key'));
            const no = e.querySelector('.no');
            if (no) text([para(no)], no, { name: '식 번호' });
            return;
        }
        const sk = e !== root && skin(e), own = (sk || isText(e)) && plainBox(e);
        const hole = e.parentElement?.closest('.hole'), lim = hole && box(hole);
        if (own) return text(own.map(para), e, { ...(lim ? { lim: [lim.x + 12, lim.x + lim.w - 12] } : {}), ...(sk ? { box: { ...box(e), ...sk } } : {}), ...(e.matches('h2.tt, x-i.tt') ? { title: 1 } : {}), name: sk ? '카드' : '글' });
        if (sk) items.push({ k: 'shape', g: 'rect', ...box(e), ...sk, rot: 0, inset: 1, step: step(e) });
        for (const c of e.children) await walk(c);
    }
    await walk(root);

    // ---- 빠진 것 찾기 ----
    const seen = new Set(seenText), w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (flat(n.data) && !n.parentElement.closest('svg, style, x-m') && shown(n.parentElement) && !seen.has(n)) lost.push(`글: ${n.data.trim().slice(0, 40)}`);
    for (const n of root.querySelectorAll('.m, .ln .bx > *')) if (shown(n) && n.querySelector('svg') && !seenEq.has(n) && !seenEq.has(n.querySelector('svg')) && ![...n.querySelectorAll('.m')].some(q => seenEq.has(q))) lost.push(`식: ${n.dataset.tex || n.closest('.it')?.dataset.id || ''}`);
    return { id: slide.id, title: slide.title || '', kind: slide.kind, bg: color(css(root).backgroundColor), note: slide.note || '', items, lost };
}

// 메모의 $식$ 을 pptx 쪽에서 읽을 수 있는 글자로 바꾸게 MathML 로 넘김
export const noteParts = (note, richParts) => note.split('\n').map(line => richParts(line).map(p => (p.tex ? { mml: window.MathJax.tex2mml(p.tex, { display: false }) } : { t: p.text })));
