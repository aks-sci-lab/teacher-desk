// 슬라이드 직접 고치기: 화면 없이 되는 계산(누르는 차례 옮기기, 끌어 놓을 자리, 바뀐 칸). node 시험이 그대로 부름. 화면은 edit.js, 저장은 desk/slideedit.py.
export const MAX_COLS = 3;

// 항목 id 가 나오는 차례를 한 칸 앞(-1)·뒤(+1)로. 다른 항목과 함께 나오던 것이면 먼저 혼자 떨어지고, 혼자면 옆 차례에 붙음.
// → 바뀐 것만 { 번호: 새 차례 }. 더 갈 곳이 없으면 빈 것
export function stepMove(slide, id, d) {
    const items = slide.cols.flat(), me = items.find(x => x.id === id), now = {}, was = Object.fromEntries(items.map(x => [x.id, x.step]));
    const last = Math.max(...items.map(x => x.step));
    if (items.some(x => x !== me && x.step === me.step)) {
        for (const x of items) now[x.id] = d > 0 ? (x.step > me.step ? x.step + 1 : x.step) : (x.step >= me.step ? x.step + 1 : x.step);
        now[id] = d > 0 ? me.step + 1 : me.step;
    } else if (me.step + d >= 0 && me.step + d <= last) {
        for (const x of items) now[x.id] = x.step > me.step ? x.step - 1 : x.step;
        now[id] = d > 0 ? me.step : me.step - 1;
    }
    return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k]));
}

// 끌고 있는 항목이 들어갈 자리. cols: [{ l, r, t, items: [{ id, t, b }] }](끌고 있는 것과 손으로 놓은 것은 뺌), all: 지금 장의 단 모두
// → { col, before, line: { x, y, w, h } }. 맨 오른쪽 끝에 놓으면 새 단
export function dropSpot(cols, [x, y], { right = 1792, top = 128, height = 824 } = {}) {
    if (!cols.length) return { col: 0, before: null, line: { x: 128, y: top, w: right - 128, h: 8 } };
    const end = cols[cols.length - 1];
    if (cols.length < MAX_COLS && x > right - (cols.length === 1 ? 180 : 60) && end.items.length) return { col: cols.length, before: null, line: { x: right - 4, y: top, w: 8, h: height } };
    let col = cols.findIndex((c, i) => i === cols.length - 1 || x < (c.r + cols[i + 1].l) / 2);
    if (col < 0) col = 0;
    const c = cols[col], i = c.items.findIndex(n => y < (n.t + n.b) / 2), next = c.items[i], prev = i < 0 ? c.items[c.items.length - 1] : c.items[i - 1];
    const at = next ? (prev ? (prev.b + next.t) / 2 : next.t - 14) : prev ? prev.b + 12 : c.t;
    return { col, before: next?.id || null, line: { x: c.l, y: Math.round(at) - 4, w: c.r - c.l, h: 8 } };
}

// 고친 항목에서 바뀐 칸만 { 칸: 값 }. 없어진 칸은 null
export function changed(was, now) {
    const out = {};
    for (const k of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (JSON.stringify(was[k]) !== JSON.stringify(now[k])) out[k] = now[k] === undefined || now[k] === '' ? null : now[k];
    }
    return Object.fromEntries(Object.entries(out).filter(([k, v]) => !(v === null && (was[k] === undefined || was[k] === ''))));
}

// (가)와 (나)가 나란한 그림 하나를 자리 둘로 → 고칠 것(desk/slideedit.py ops). 이미 (가)·(나)가 붙은 이름이면 null
// 글 옆의 그림이면 아래로 쌓아 너비를 다 쓰고, 장에 단이 하나뿐이면 옆 단에
export function halveFig(slide, id) {
    const c = slide.cols.findIndex(col => col.some(x => x.id === id)), col = slide.cols[c], i = col.findIndex(x => x.id === id), x = col[i];
    if (!/\d$/.test((x.ref || '').trim())) return null;
    const ref = x.ref.trim(), side = slide.cols.length === 1;
    return [{ op: 'set', slide: slide.id, id, value: { ref: `${ref}(가)`, at: null } },
        { op: 'add', slide: slide.id, col: side ? 1 : c, before: side ? null : col[i + 1]?.id || null, value: { t: 'fig', ref: `${ref}(나)`, step: x.step, ...(x.page != null ? { page: x.page } : {}) } }];
}

// 끈 자리를 화면 안으로
export function inside({ x, y, w }) {
    const width = Math.min(Math.max(w, 80), 1920);
    return { x: Math.round(Math.min(Math.max(x, 0), 1920 - width)), y: Math.round(Math.min(Math.max(y, 0), 1040)), w: Math.round(width) };
}

const flat = s => String(s || '').replace(/[\s{}$\\]/g, '');
const wordsOf = s => [s.title, s.eye, s.note, ...s.cols.flat().flatMap(x => [x.text, x.tex, x.say, x.ref, x.no, x.bubble?.text, ...(x.items || []), ...[x.head].flat(), ...(x.rows || []).flat()])].filter(Boolean).map(flat).join('\n');
// 낱말이나 기호가 든 장들(교과서 밖 장은 빼고)
export const pagesWith = (slides, word) => (flat(word) ? slides.filter(s => !s.beyond && wordsOf(s).includes(flat(word))).map(s => s.id) : []);

// 디자인을 입힌 장에 적는 의견이 모양 이야기인지(그림·색·크기·자리). 적는 동안 [내용 | 모양] 을 저절로 고름. 틀리면 선생님이 눌러 바꿈
const LOOK = /크게|작게|키워|굵게|얇게|진하게|연하게|옅게|흐리|색|칠해|글씨|글자 ?크기|위치|배치|정렬|가운데로|왼쪽|오른쪽|위로|아래로|옮겨|띄워|간격|여백|겹치|겹쳐|그림|도형|화살표|막대|그래프|배경|바탕|디자인|모양/;
const WORDS = /문장|낱말|말투|맞춤법|오타|단위|문구/;
export const wantsLook = text => LOOK.test(text) && !WORDS.test(text);
