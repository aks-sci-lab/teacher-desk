// 차시 슬라이드 글꼴(Noto Sans KR 400·700, jsdelivr). 앱 화면과 교실용 파일이 같은 글꼴 조각을 써야 잰 크기가 어긋나지 않음.
// 이 글꼴은 124조각으로 나뉘어 있어 쓰인 글자가 든 조각만 받음.
import { FONT } from './theme.js';

const BASE = 'https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-kr@5.3.2/';
const SRI = {
    400: 'sha384-nQyA+RiZLm5dIoII5WNdqiAd7A+WXyZlOeB0ZzJcWwf48JdjNSzhUj6mqQJk+j2A',
    700: 'sha384-PR5an4VAV9b0yNLgCZ66s8C9yP1gGKF2i6gkAnJXh0ZBj9VbtNw+Z8tpEqf9nzte',
};

let linked = null;
function linkFonts() {
    linked ??= Promise.all(Object.keys(SRI).map(w => new Promise(ok => {
        const l = document.createElement('link');
        Object.assign(l, { rel: 'stylesheet', href: `${BASE}${w}.css`, integrity: SRI[w], crossOrigin: 'anonymous', onload: () => ok(true),
            onerror: () => { l.remove(); linked = null; ok(false); } });
        document.head.append(l);
    })));
    return linked;
}

const BOLD = '.w7, .dz .title, .dz .huge, .dz .big';   // 디자인의 큰 글자는 늘 굵음(theme.js)

// 그려 둔 장들이 쓰는 글자를 굵기별로 모음 (식은 SVG 라 글꼴이 필요 없음)
export function usedChars(sheets) {
    const out = { 400: new Set(), 700: new Set() };
    for (const s of sheets) {
        const walk = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
        for (let n; (n = walk.nextNode());) {
            const p = n.parentElement;
            if (p.closest('style')) continue;
            for (const c of n.data) if (c.trim()) (p.closest(BOLD) ? out[700] : out[400]).add(c);
        }
        if (s.querySelector('.pic svg text')) for (const c of s.querySelector('.pic svg').textContent) if (c.trim()) out[700].add(c);   // 그림 속 굵은 글자
    }
    return out;
}

// 화면에 쓸 글꼴 받기. 못 받으면 false (컴퓨터 글꼴로 보임 → 잰 값이 조금 다를 수 있음)
export async function loadFonts(sheets) {
    if ((await linkFonts()).includes(false)) return false;
    const used = usedChars(sheets);
    try {
        const got = await Promise.all(Object.entries(used).map(([w, set]) => set.size ? document.fonts.load(`${w} 34px "${FONT}"`, [...set].join('')) : [1]));
        return got.every(x => x.length > 0);
    } catch (e) {
        return false;
    }
}

export function parseFaces(css) {
    return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => ({
        file: body.match(/url\(\.?\/?(files\/[\w.-]+\.woff2)\)/)?.[1],
        range: body.match(/unicode-range:\s*([^;]+)/)?.[1].trim() || '',
    })).filter(f => f.file && f.range);
}

export function inRange(range, code) {
    return range.split(',').some(r => {
        const [a, b] = r.trim().replace(/^U\+/i, '').split('-').map(x => parseInt(x, 16));
        return code >= a && code <= (b ?? a);
    });
}

const base64 = async blob => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result.split(',')[1]);
    r.onerror = no;
    r.readAsDataURL(blob);
});

// 교실용 파일에 넣을 @font-face 글(글꼴 조각을 글 안에 담음)
export async function embedFonts(sheets) {
    const used = usedChars(sheets), out = [];
    for (const [w, set] of Object.entries(used)) {
        if (!set.size) continue;
        const res = await fetch(`${BASE}${w}.css`, { integrity: SRI[w] });
        if (!res.ok) throw new Error('글꼴을 받지 못했어요');
        const codes = [...set].map(c => c.codePointAt(0));
        const faces = parseFaces(await res.text()).filter(f => codes.some(c => inRange(f.range, c)));
        out.push(...await Promise.all(faces.map(async f => {
            const r = await fetch(BASE + f.file);
            if (!r.ok) throw new Error('글꼴을 받지 못했어요');
            return `@font-face{font-family:'${FONT}';font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${await base64(await r.blob())}) format('woff2');unicode-range:${f.range}}`;
        })));
    }
    return out.join('\n');
}
