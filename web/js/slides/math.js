// 차시 슬라이드의 식: LaTeX → SVG (MathJax 3.2.2, jsdelivr, 지문 확인). 처음 슬라이드를 열 때 한 번만 받음.
// SVG 로 그리므로 저장한 파일에 글꼴이 따로 필요 없고, 크기를 em 으로 적어 두는 글자 크기를 그대로 따라감.
const SRC = 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-svg-full.js';
const SRI = 'sha384-4kE/rQ11E8xT9QgrCBTyvenkuPfQo8rXYQvJZuMgxyPOoUfpatjQPlgdv6V5yhUK';
// 쓸 수 있는 묶음만 적음: 링크·묶음 부르기(\href·\require)와 모르는 명령을 빨간 글자로 얼버무리는 묶음(noundefined·noerrors)은 뺌
const PACKAGES = ['base', 'ams', 'bbox', 'boldsymbol', 'braket', 'cancel', 'cases', 'centernot', 'color', 'enclose', 'extpfeil', 'gensymb', 'mathtools', 'mhchem', 'upgreek'];

let loading = null;
export function loadMath() {
    loading ??= new Promise((ok, no) => {
        window.MathJax = {
            startup: { typeset: false },
            options: { enableMenu: false, enableAssistiveMml: false },
            tex: { packages: PACKAGES },
            svg: { fontCache: 'none' },
        };
        const s = document.createElement('script');
        Object.assign(s, { src: SRC, integrity: SRI, crossOrigin: 'anonymous',
            onload: () => window.MathJax.startup.promise.then(ok, no),
            onerror: () => { s.remove(); no(new Error('식 그리는 도구를 받지 못했어요. 인터넷 연결을 확인해 주세요')); } });
        document.head.append(s);
    });
    loading.catch(() => { loading = null; });   // 다음에 열 때 다시 받음
    return loading;
}

const cache = new Map();
const em = v => `${+(v / 1000).toFixed(4)}em`;

// → { html, w(em) , bad } . bad 면 식 글을 그대로 보임(html 은 null)
export function drawTex(tex, block = false) {
    const src = block ? tex : tex.replace(/\\dfrac/g, '\\frac');   // 글 속 식이 줄 높이를 키우지 않게
    const key = `${block ? 1 : 0}${src}`;
    let got = cache.get(key);
    if (got) return got;
    try {
        const svg = window.MathJax.tex2svg(src, { display: block }).querySelector('svg');
        if (!svg || svg.querySelector('[data-mml-node="merror"]')) throw new Error('식 오류');
        const [, y, w, h] = svg.getAttribute('viewBox').split(/\s+/).map(Number);
        for (const n of [svg, ...svg.querySelectorAll('*')]) {
            for (const a of [...n.attributes]) if (a.name.startsWith('data-') || ['role', 'focusable', 'style'].includes(a.name)) n.removeAttribute(a.name);
        }
        svg.setAttribute('width', em(w));
        svg.setAttribute('height', em(h));
        svg.setAttribute('style', `vertical-align:${em(-(y + h))}`);
        got = { html: svg.outerHTML, w: w / 1000, bad: false };
    } catch (e) {
        got = { html: null, w: 0, bad: true };
    }
    if (window.MathJax?.tex2svg) cache.set(key, got);   // 도구를 못 받았을 때의 결과는 기억하지 않음
    return got;
}
