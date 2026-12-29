// 문서에 그려진 수식 글자를 수식 글꼴 없이도 읽히게 (2026-12-29). 엔진은 쪽을 그릴 때 한컴 수식 글꼴(HYhwpEQ·HancomEQN)에만 있는
// 사용자 영역 글자(v → U+E0FA)로 적음 → 그 글꼴이 이 PC(브라우저)에 없으면 'å' 같은 엉뚱한 글자로 보임.
// 글꼴이 있으면 그대로(한컴과 같은 모양), 없으면 누구나 있는 수학 글자로 바꿔 그림. 화면·인쇄만이고 문서 내용은 그대로. 시험 tests/hwp_equation.test.mjs
const FAMILY = "'Latin Modern Math', 'STIX Two Math', 'Cambria Math', 'Times New Roman', 'Times', serif";   // 엔진이 미리 보기에 쓰는 차례
const MAP = new Map();
const span = (from, chars) => [...chars].forEach((c, i) => MAP.set(String.fromCharCode(from + i), c));
const run = (cp, n, skip = -1) => Array.from({ length: n }, (_, i) => String.fromCodePoint(cp + i + (skip >= 0 && i >= skip ? 1 : 0))).join('');
span(0xE000, run(0x1D434, 26));                                            // A–Z (기울임)
span(0xE0E5, run(0x1D44E, 7) + 'ℎ' + run(0x1D456, 18));                    // a–z (h 는 ℎ)
span(0xE034, '1234567890');
span(0xE085, run(0x1D6E2, 24, 17));                                        // Α–Ω (𝛳 하나 건너뜀)
span(0xE09D, run(0x1D6FC, 24, 17));                                        // α–ω (끝 시그마 건너뜀)
for (const [cp, c] of [[0xE042, '%'], [0xE044, '('], [0xE045, ')'], [0xE046, '−'], [0xE047, '='], [0xE048, '+'], [0xE04F, ':'], [0xE052, ','], [0xE055, '&lt;'], [0xE056, '&gt;']]) MAP.set(String.fromCharCode(cp), c);

const TEXT = /<text ([^>]*)font-family="(HYhwpEQ|HancomEQN)\b[^"]*"([^>]*)>([^<]*)<\/text>/gi;
const seen = new Map();
// 이 브라우저에 그 글꼴이 있는지: 사용자 영역 글자의 너비가 바탕 글꼴 둘과 모두 다르면 있음
function installed(family) {
    if (typeof document === 'undefined') return false;
    if (!seen.has(family)) {
        const g = document.createElement('canvas').getContext('2d'), text = '\uE0FA\uE000\uE047\uE00C';
        const wide = f => { g.font = `100px ${f}`; return g.measureText(text).width; };
        seen.set(family, ['monospace', 'serif'].every(b => wide(`"${family}", ${b}`) !== wide(b)));
    }
    return seen.get(family);
}
// 기울인 수학 글자(𝑣)는 그 글자가 든 글꼴이 PC 마다 달라 너비가 들쭉날쭉(겹쳐 보임) → 보통 글자를 기울여 그림
export const slanted = text => text.replace(/[\u{1D434}-\u{1D467}\u{1D6E2}-\u{1D71B}ℎ]+/gu, t => `<tspan font-style="italic">${t.normalize('NFKC')}</tspan>`);
export function readableEq(svg, has = installed) {
    if (!/font-family="(HYhwpEQ|HancomEQN)\b/i.test(svg)) return svg;
    return svg.replace(TEXT, (all, a, family, b, text) => {
        if (has(family)) return all;
        const plain = [...text].map(c => MAP.get(c) ?? c).join(''), tilted = /matrix\(1 0 -0\.[1-9]/.test(a);   // 대문자는 엔진이 이미 기울여 놓음
        return `<text ${a}font-family="${FAMILY}"${b}>${tilted ? plain.normalize('NFKC') : slanted(plain)}</text>`;
    });
}
