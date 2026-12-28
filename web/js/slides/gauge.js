// 디자인을 입힌 장 재기: 글이 밖으로 나감·겹침·작은 글자·흐린 글자·가려진 글을 찾음. 문제가 있으면 그 장은 기본 모양으로 보이고(window.js), 말은 AI 가 고칠 때 그대로 돌려줌.
import { isolated } from './present.js';
import { scene } from './scene.js';
import { SHEET_CSS } from './theme.js';

const SAFE = { l: 96, t: 56, r: 1824, b: 1024 }, SMALL = 28;
const light = c => { const v = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16) / 255).map(x => (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };

// sc: scene.js 가 읽은 조각들 → 문제 목록(없으면 []). 글자 칸의 위아래 빈 곳(약 .22·.17)은 빼고 잼
export function gauge(sc) {
    const say = [], marks = [], under = [];
    const words = p => p.runs.map(r => r.t ?? (r.tex ? `$${r.tex}$` : '')).join('').trim().slice(0, 18);
    sc.items.forEach((it, i) => {
        const b = it.k === 'text' ? it.box : it.k === 'shape' && it.g !== 'path' ? it : null;
        if (b?.f) under.push({ i, l: b.x, t: b.y, r: b.x + b.w, b: b.y + b.h, f: b.f });
        if (it.k === 'shape' && it.g === 'path' && it.f) under.push({ i, path: 1, f: it.f });
        const area = it.k === 'shape' && (it.b || it);
        if (area && (area.x < -4 || area.y < -4 || area.x + area.w > 1924 || area.y + area.h > 1084)) say.push(`도형(왼쪽 ${Math.round(area.x)}, 위 ${Math.round(area.y)}, 너비 ${Math.round(area.w)}, 높이 ${Math.round(area.h)})이 화면 밖으로 나감`);
        if (it.k === 'text') for (const p of it.paras) marks.push({ i, name: words(p), l: p.ix, t: Math.min(p.y + p.fs * .22, p.mt ?? 1e9), r: p.ix + p.iw, b: Math.max(p.y + p.fs * 1.28 + (p.n - 1) * p.lh, p.mb ?? 0), fs: p.fs, c: p.c, math: p.mb !== undefined });
        if (it.k === 'eq') marks.push({ i, name: `$${it.tex.slice(0, 18)}$`, l: it.x, t: it.y, r: it.x + it.w, b: it.y + it.h, fs: it.fs, c: it.c });
        if (it.k === 'pic' && !it.svg && (it.w < 120 || it.h < 90)) say.push(`그림이 ${Math.round(it.w)}×${Math.round(it.h)} 로 너무 작음 (그림 자리의 width·height 를 키우세요)`);
        if (it.k === 'table' || (it.k === 'pic' && !it.svg)) marks.push({ i, name: it.k === 'table' ? '표' : '그림', l: it.x, t: it.y, r: it.x + it.w, b: it.y + it.h, fs: 34, c: null });
    });
    const hit = (a, b) => [Math.min(a.r, b.r) - Math.max(a.l, b.l), Math.min(a.b, b.b) - Math.max(a.t, b.t)];
    for (const m of marks) {
        const out = [[SAFE.l - m.l, '왼쪽으로'], [SAFE.t - m.t, '위로'], [m.r - SAFE.r, '오른쪽으로'], [m.b - SAFE.b, '아래로']].filter(([v]) => v > 1);
        out.forEach(([v, side]) => say.push(`'${m.name}' 이 화면 ${side} ${Math.round(v)}px 나감`));
        if (m.fs < SMALL - .5) say.push(`'${m.name}' 글자가 ${Math.round(m.fs)}px (28px 이상으로)`);
        const cx = (m.l + m.r) / 2, cy = (m.t + m.b) / 2, floor = under.filter(u => !u.path && u.i <= m.i && u.l <= cx && u.r >= cx && u.t <= cy && u.b >= cy).at(-1);
        if (m.c && !under.some(u => u.path && u.i < m.i && !floor) && contrast(m.c, floor?.f || sc.bg) < 3) say.push(`'${m.name}' 글자색과 바탕색이 비슷함`);
        for (const u of under.filter(x => !x.path)) {
            const [w, h] = hit(m, u);
            if (u.i > m.i && w > 4 && h > (m.math ? 2 : m.fs * .3)) say.push(`'${m.name}' 위를 도형이 가림`);
            else if (u.i <= m.i && u.l <= m.l && u.t <= m.t + 4 && u.r > m.l + 20 && u.b > m.t + 20 && (m.r > u.r + 4 || m.b > u.b + 6) && u.r - u.l > 100 && u.b - u.t > 60) {
                say.push(`'${m.name}' 이 바탕 칸 밖으로 ${Math.round(Math.max(m.r - u.r, m.b - u.b))}px 나감`);
            }
        }
    }
    marks.forEach((a, i) => marks.slice(i + 1).forEach(b => {
        const [w, h] = hit(a, b);
        if (w > 4 && h > 4) say.push(`'${a.name}' 와 '${b.name}' 이 겹침`);
    }));
    say.push(...sc.lost.map(t => `화면에 나오지 않는 ${t}`));
    return [...new Set(say)];
}

// 장들을 화면 밖에 1920×1080 으로 하나씩 놓고 run(장, 번호). 파워포인트로 옮길 때(pptx.js)도 씀
export async function offstage(sheets, run) {
    const host = document.createElement('div'), out = [];
    host.style.cssText = 'position: fixed; left: -4000px; top: 0; width: 1920px; height: 1080px; pointer-events: none;';
    host.setAttribute('aria-hidden', 'true');
    const root = isolated(host, SHEET_CSS);
    document.body.append(host);
    try {
        for (const [i, sheet] of sheets.entries()) {
            root.append(sheet);
            out.push(await run(sheet, i));
            sheet.remove();
        }
    } finally {
        host.remove();
    }
    return out;
}

// 디자인을 입혀 그린 장들 → 장마다 문제 목록. slides 와 sheets 는 같은 차례
export const gaugeSheets = (slides, sheets) => offstage(sheets, async (sheet, i) => {
    await Promise.all([...sheet.querySelectorAll('img')].map(n => n.decode().catch(() => {})));
    const bad = sheet.querySelectorAll('.raw').length;
    return [...gauge(await scene(sheet, slides[i], { dry: true })), ...(bad ? [`그리지 못한 식 ${bad}개`] : [])];
});
