// 차시 슬라이드 한 장 그리기 (1920×1080). 목록 작은 그림·보기·발표·교실용 파일·메모 인쇄가 모두 이 함수 하나로 그림 → 어디서나 같은 모양.
// 원고(desk/lessonslides.py '원고 모양 v1')의 글은 글자로만 넣음(HTML 로 읽지 않음). 모양은 theme.js.
import { drawTex } from './math.js';
import { dress, dressed } from './dress.js';
import { richParts, blanks, halves, eqGroups } from './split.js';

const SVG_MARK = /tdsvg-/g;   // desk/slidesvg.py PRE
let svgNo = 0;

function h(cls, ...kids) {
    const [tag, ...names] = cls.split('.');
    const n = document.createElement(tag);
    if (names.length) n.className = names.join(' ');
    n.append(...kids.filter(k => k != null && k !== false && k !== ''));
    return n;
}

function mathNode(tex, block, cls = 'span.m') {
    const got = drawTex(tex, block);
    if (got.bad) return h('span.raw', tex);
    const n = h(cls);
    n.innerHTML = got.html;   // 식 도구가 만든 SVG
    n.dataset.tex = tex;      // 파워포인트로 옮길 때 씀(scene.js)
    return n;
}

// 10^8·cm^2 처럼 적힌 지수를 위 첨자로 (교과서 밖 추천의 글은 식이 아니라 글자로 옴)
export const raise = text => String(text ?? '').split(/(?<=[\w)\]])\^([-+]?\w+)/).map((t, i) => (i % 2 ? h('sup', t) : t)).filter(t => t !== '');

// 글 속 $식$ 을 그림. 식과 바로 붙은 글자, 뒤따르는 짧은 조사('를'·'에서')는 줄이 갈리지 않게 묶음
export function rich(text) {
    const parts = richParts(text).map(p => (p.text ? { text: blanks(p.text) } : p)), out = [];
    parts.forEach((p, i) => {
        if (!p.tex) { if (p.text) out.push(p.text); return; }
        const box = h('span.nb');
        const prev = out[out.length - 1];
        const head = typeof prev === 'string' ? prev.match(/[^\s]*$/)[0] : '';
        if (head) { out[out.length - 1] = prev.slice(0, prev.length - head.length); box.append(head); }
        box.append(mathNode(p.tex, false, /\\d?frac/.test(p.tex) ? 'span.m.fr' : 'span.m'));
        const next = parts[i + 1];
        const tail = next?.text?.match(/^(?:[^\s]+| [가-힣]{1,2}(?=[\s,.]|$)[,.]?)/)?.[0];
        if (tail) { box.append(tail.replace(/^ /, '\u00a0')); next.text = next.text.slice(tail.length); }
        out.push(box);
    });
    return out.flatMap(x => (typeof x === 'string' ? raise(x) : x));
}

const tag = x => x.extra && h('span.tag', '보충');

function eqLine(x, leftEm) {
    const two = halves(x.tex);
    const parts = two && two.map(t => t && drawTex(t, true));
    const box = h('span.bx');
    if (two && !parts.some(p => p && p.bad)) {   // '=' 앞뒤를 나눠 그려 묶음의 '=' 를 한 줄에
        const l = h('span.l');
        if (leftEm) l.style.width = `${leftEm.toFixed(4)}em`;
        if (two[0]) l.innerHTML = parts[0].html;
        const r = h('span.r');
        r.innerHTML = parts[1].html;
        box.append(l, r);
    } else box.append(mathNode(x.tex, true, 'span.r'));
    return h('div.ln', box, x.no && h('span.no', x.no));
}

function place(n, at) {
    n.classList.add('free');
    Object.assign(n.style, { left: `${at.x - 128}px`, top: `${at.y - 128}px`, width: `${at.w}px` });   // 기준은 .in(여백 안쪽) 왼쪽 위
}

const BODY = {
    text: x => [h('p', tag(x), ...rich(x.text))],
    label: x => [h('p', tag(x), ...rich(x.text))],
    list: x => [tag(x), h('ul', ...x.items.map(t => h('li', ...rich(t))))],
    card: x => [x.head && h('p.ch.w7', tag(x), ...rich(x.head)), x.text && h('p', !x.head && tag(x), ...rich(x.text))],
    eq(x, ctx) {
        const bub = x.bubble && h('span.bub', ...rich(x.bubble.text));
        if (bub && x.bubble.at) place(bub, x.bubble.at);
        return [tag(x), eqLine(x, ctx.left.get(x)), bub];
    },
    table: x => [tag(x), h('table', x.head.length ? h('thead', h('tr', ...x.head.map(c => h('th.w7', ...rich(c))))) : null,
        h('tbody', ...x.rows.map(r => h('tr', ...r.map(c => h('td', ...rich(c)))))))],
    fig(x, ctx) {
        const pic = x.src && ctx.img(x.src.slice(4));
        const say = x.say && h('p.say', ...rich(x.say));
        if (!pic) {
            const where = [x.page != null && !x.ref?.startsWith(`${x.page}쪽`) && `교과서 ${x.page}쪽`, x.ref].filter(Boolean).join(' ');
            return [h('div.pic.hole', h('p.w7', where || '그림 자리'), say)];
        }
        const box = h(x.cut ? 'div.pic.cut' : 'div.pic');
        if (pic.svg) box.innerHTML = pic.svg.replace(SVG_MARK, `g${++svgNo}-`);   // 서버가 허용한 태그만 남긴 SVG. 이름표가 그림끼리 겹치지 않게
        else box.append(Object.assign(document.createElement('img'), { src: pic.data, alt: x.alt || x.say || '' }));
        return [box, say, x.cut && h('p.org', [x.cut.name, x.page != null && !x.ref?.startsWith(`${x.page}쪽`) && `${x.page}쪽`, x.ref].filter(Boolean).join(' '))];   // 교과서 그림에는 출처를 늘 붙임
    },
};

const edged = x => x.t === 'eq' && !!(x.hl || (x.bubble && !x.bubble.at));   // 식 밖으로 테두리가 나오는 것

function itemNode(x, ctx) {
    const n = h(`div.it.${x.t}`, ...BODY[x.t](x, ctx));
    if (x.t === 'eq') {
        if (x.hl) n.classList.add('hl');
        if (x.bubble) n.classList.add('pt');
        if (x.answer) n.classList.add('key');
        if (x.again && !ctx.sum) n.classList.add('again');
    }
    else if (x.answer) n.classList.add('w7');
    if (x.t === 'fig' && x.at) place(n, x.at);
    n.dataset.s = x.step;
    if (ctx.ids) n.dataset.id = x.id;
    return n;
}

// slide: 원고의 장 하나, img(name) → { svg } | { data } | null, ids: 화면에서 고르기용 번호와 식의 원문을 붙일지(저장 파일에는 안 붙임)
export function drawSlide(slide, { img = () => null, ids = true } = {}) {
    const ctx = { img, ids, left: new Map(), sum: slide.kind === 'summary' };   // 정리 장의 식은 다시 적은 것이라도 흐리지 않게
    const cols = slide.cols.map(col => {
        for (const g of eqGroups(col)) {   // 묶음마다 '=' 앞 너비를 가장 넓은 것에 맞춤
            const w = g.map(x => { const two = halves(x.tex); return two?.[0] ? drawTex(two[0], true).w : 0; });
            if (g.length > 1) g.forEach(x => ctx.left.set(x, Math.max(...w)));
        }
        const c = h('div.col');
        let prev = null;
        for (const x of col) {
            const free = x.t === 'fig' && x.at;
            if (prev && !free) c.append(h(`i.sp${prev.t === 'label' && x.t === 'eq' ? '.near' : ''}${edged(x) || edged(prev) ? '.edge' : ''}`));
            c.append(itemNode(x, ctx));
            if (!free) prev = x;
        }
        return c;
    });
    const isFig = col => col.length && col.every(x => x.t === 'fig' || x.t === 'label') && col.some(x => x.t === 'fig');
    const two = slide.cols.length === 2 && slide.cols.map(isFig);
    const shape = two && two[0] !== two[1] ? (two[0] ? '.figl' : '.figr') : '';
    const eye = slide.eye || slide.sec;
    const sheet = h(`div.sheet.${slide.kind}`, h('div.in',
        h('div.hd', eye && h('p.eye.w7', ...rich(eye)), slide.title && h('h2.tt.w7', ...rich(slide.title))),
        cols.length ? h(`div.cols${shape}`, ...cols) : null),
    slide.beyond && h('p.src', `출처: ${slide.beyond.sources.map(s => [s.org, s.title, s.date].filter(Boolean).join(', ')).join(' / ')}${slide.beyond.edited ? ' · 선생님이 고침' : ''}`));   // 글자까지만. 주소·근거 문장은 창에서
    if (slide.tone) sheet.classList.add('tone', `t-${slide.tone}`);
    if (dressed(slide)) dress(slide, sheet, { rich, tag, ids });   // AI 가 입힌 디자인(원고와 맞을 때만)
    if (!ids) sheet.querySelectorAll('.m, .r').forEach(n => n.removeAttribute('data-tex'));
    return sheet;
}
