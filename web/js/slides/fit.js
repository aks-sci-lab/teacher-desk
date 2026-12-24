// AI 가 쓴 장이 넘칠 때: 앱이 먼저 둘로 나눠 보고, 안 되면 그 장만 다시 묻게 고름. 화면 없이 되는 계산이라 node 시험이 그대로 부름.
// 맨 아래 textOutside 는 가린 문제의 글을 빼는 계산(make.js 가 씀). 재기는 measure.js, 다시 묻기와 저장은 desk/slidedraft.py.
import { eqAt } from './split.js';

const LOW = 0.25;   // 나눈 한쪽이 이만큼도 안 차면 거의 빈 장이라, 나누지 않고 먼저 다시 물음
const GAP = 26, FIG = 260;   // 항목 사이 가장 좁은 간격(테두리 있는 것까지), 그림의 기본 높이(그림은 줄어듦) — theme.js 와 맞춤

const left = tex => { const i = eqAt(tex); return i < 0 ? '' : tex.slice(0, i).trim(); };
const tall = (col, sizes) => col.reduce((n, x) => n + (x.t === 'fig' ? Math.min(sizes[x.id] || FIG, FIG) : sizes[x.id] || 0) + GAP, -GAP);

function titles(title) {
    const t = String(title || '');
    if (/\(\d+\/\d+\)\s*$/.test(t)) return [t, `${t} 이어서`];
    if (/이어서$/.test(t)) return [t, t];
    return t ? [`${t} (1/2)`, `${t} (2/2)`] : ['', ''];
}

// 누르는 차례(step) k 부터를 새 장으로 → [앞 장, 뒤 장, 식 하나를 도중에 잘랐는지]. 메모는 앞 장에만(두 번 나오지 않게)
function cutAt(slide, k) {
    const a = slide.cols.map(c => c.filter(x => x.step < k)), b = slide.cols.map(c => c.filter(x => x.step >= k).map(x => ({ ...x })));
    let cut = false;
    const rows = c => c.filter(x => x.t === 'eq');
    a.forEach((ca, i) => {
        const last = rows(ca).at(-1), first = rows(b[i])[0];
        if (!last || !first) return;
        const same = !last.no && ((last.of && last.of === first.of) || eqAt(first.tex) === 0);
        if (same) cut = true;
        if (eqAt(first.tex) === 0) {   // '=' 로 시작하는 줄은 왼쪽 변을 다시 씀
            const l = [...rows(ca)].reverse().map(x => left(x.tex)).find(Boolean);
            if (l) first.tex = `${l} ${first.tex}`;
        }
        if (same || slide.kind === 'derive' || slide.kind === 'example') {   // 바로 앞 식을 흐리게 다시 보임
            const { no, of, hl, bubble, answer, calc, unit, ...bare } = last;
            const l = eqAt(bare.tex) === 0 ? [...rows(ca)].reverse().map(x => left(x.tex)).find(Boolean) : '';
            b[i].unshift({ ...bare, id: `${last.id}r`, tex: l ? `${l} ${bare.tex}` : bare.tex, step: 0, again: true });
        }
    });
    slide.cols.forEach((c, i) => {   // 처음부터 있던 그림은 뒤 장에도 둠
        const fig = c.find(x => x.t === 'fig' && x.step < k && !x.at);
        if (fig && !b[i].some(x => x.t === 'fig')) b[i].unshift({ ...fig, id: `${fig.id}r`, step: 0 });
    });
    const [ta, tb] = titles(slide.title);
    return [{ ...slide, title: ta, cols: a.filter(c => c.length) }, { ...slide, title: tb, note: '', cols: b.filter(c => c.length) }, cut];
}

// 선생님이 고른 항목부터 새 장으로 → [앞 장, 뒤 장]. 그 항목이 나오는 차례부터 뒤가 넘어감. 처음부터 보이는 것이면 자리(그 아래와 오른쪽 단)로 나눔. 못 나누면 null
export function splitHere(slide, id) {
    const x = slide.cols.flat().find(n => n.id === id);
    let [a, b] = x.step > 0 ? cutAt(slide, x.step) : [{ cols: [] }, { cols: [] }];
    if (!a.cols.length) {
        const c = slide.cols.findIndex(col => col.includes(x)), i = slide.cols[c].indexOf(x), [ta, tb] = titles(slide.title);
        a = { ...slide, title: ta, cols: [...slide.cols.slice(0, c), slide.cols[c].slice(0, i)].filter(n => n.length) };
        b = { ...slide, title: tb, note: '', cols: [slide.cols[c].slice(i), ...slide.cols.slice(c + 1)] };
    }
    return a.cols.length && b.cols.length ? [a, b] : null;
}

// 넘친 장 → [앞 장, 뒤 장]. 나눠도 안 들어가면 null. sizes: { 항목 번호: 높이 }, room: 단 높이, low: 양쪽이 적어도 찰 비율
export function splitSlide(slide, sizes, room, low = 0) {
    const items = slide.cols.flat();
    if (items.some(x => x.at)) return null;   // 손으로 놓은 그림은 자리가 어긋남
    const know = { ...sizes };
    for (const x of items) know[`${x.id}r`] = sizes[x.id];
    let best = null;
    for (const k of [...new Set(items.map(x => x.step))].sort((p, q) => p - q).slice(1)) {
        const [a, b, cut] = cutAt(slide, k);
        const [ha, hb] = [a, b].map(s => Math.max(0, ...s.cols.map(c => tall(c, know))));
        if (ha > room || hb > room || !b.cols.flat().some(x => !x.again && !x.id.endsWith('r'))) continue;
        const own = [a, b].map(s => Math.max(0, ...s.cols.map(c => tall(c.filter(x => !x.id.endsWith('r')), know))));   // 다시 적은 것은 빼고
        if (Math.min(...own) < room * low) continue;
        const cost = Math.abs(ha - hb) + (cut ? room : 0);
        if (!best || cost < best.cost) best = { cost, pair: [a, b] };
    }
    return best?.pair || null;
}

// 잰 결과로 할 일 고르기. fresh: { 장 번호: 다시 물은 횟수 }, checks: 장마다 measure() 결과
// → { ok: [번호], swap: { 번호: [장, 장] }, asks: [{ slide, say, sizes, room }] }
export function sortOut(slides, checks, fresh) {
    const out = { ok: [], swap: {}, asks: [] };
    slides.forEach((s, i) => {
        const c = checks[i];
        if (!(s.id in fresh) || !c) return;
        const down = c.over.down > 3, other = c.over.right > 3 || c.wide.length || c.bad;
        const pair = down && !other && splitSlide(s, c.sizes, c.room, fresh[s.id] ? 0 : LOW);
        if (pair) out.swap[s.id] = pair;
        else if ((down || other) && !fresh[s.id]) out.asks.push({ slide: s.id, say: [...c.say, ...c.wide.map(id => `단보다 넓은 식: ${id}`)], sizes: c.sizes, room: c.room });
        else out.ok.push(s.id);
    });
    return out;
}

// 가린 자리와 조금이라도 겹치는 글은 빼고 뽑음. boxes: [[왼, 위, 오른, 아래]] 0~1
export function textOutside(items, width, height, boxes) {
    let out = '';
    for (const x of items) {
        const hid = boxes.some(([l, t, r, b]) => x.l < r * width && x.r > l * width && x.t < b * height && x.b > t * height);
        if (!hid) out += x.str;
        if (x.eol) out += '\n';
    }
    return out.replace(/\n{3,}/g, '\n\n').trim();
}
