// 수식 창의 LaTeX 쓰기 (2026-12-29, 선생님 "latex 표기법도 아닌거 같아" → 창에서는 LaTeX, 파일에는 한컴 수식). DOM 없음 — tests/hwp_equation.test.mjs
// LaTeX → 한컴은 latex.js. 여기는 ① LaTeX 틀·기호 ② 문서에 있던 한컴 수식 → LaTeX(toLatex) ③ 여러 줄·살피기. 고르는 화면은 views/hwpeq.js
import { BLANK, GREEK as G, SIGNS as S, putFrame, putWord } from './eqscript.js';
import { toScript, NAMES, known } from './latex.js';

const R = String.raw;
export const FRAMES = [
    ['분수', R`\frac{@}{□}`], ['위 첨자', '^{□}', true], ['아래 첨자', '_{□}', true], ['위아래 첨자', '_{□}^{□}', true],
    ['근호', R`\sqrt{@}`], ['n제곱근', R`\sqrt[□]{@}`], ['벡터', R`\vec{@}`], ['윗줄', R`\bar{@}`], ['단위 벡터', R`\hat{@}`], ['시간 미분(점)', R`\dot{@}`],
    ['큰 괄호', R`\left( @ \right)`], ['절댓값·크기', R`\left| @ \right|`],
];
export const MORE = [
    ['여러 줄 풀이 (= 맞춤)', R`\begin{aligned} @ &= □ \\ &= □ \end{aligned}`], ['연립·경우 나누기', R`\begin{cases} @ \\ □ \end{cases}`], ['적분', R`\int_{□}^{□} @ \,d□`], ['닫힌 적분', R`\oint @`],
    ['합', R`\sum_{□}^{□} @`], ['극한', R`\lim_{□ \to □} @`], ['행렬 2×2', R`\begin{pmatrix} □ & □ \\ □ & □ \end{pmatrix}`], ['원소 (질량수·원자 번호)', R`{}_{□}^{□}\mathrm{@}`],
];
const SIGN = { '×': 'times', '·': 'cdot', '÷': 'div', '±': 'pm', '≠': 'neq', '≤': 'leq', '≥': 'geq', '≈': 'approx', '∝': 'propto', '∞': 'infty', '°': '^\\circ', '→': 'to', '⇒': 'Rightarrow', '⊥': 'perp', '∠': 'angle', '∴': 'therefore',
    '∵': 'because', '∂': 'partial', '∇': 'nabla', 'ℏ': 'hbar', '′': 'prime', '…': 'ldots' };
export const GREEK = G.map(([ch, w]) => [ch, `\\${w}`]);
export const SIGNS = S.map(([ch]) => [ch, SIGN[ch][0] === '^' ? SIGN[ch] : `\\${SIGN[ch]}`]);
export const UNITS = [['m/s', 'm/s'], ['m/s²', 'm/s^2'], ['m', 'm'], ['cm', 'cm'], ['s', 's'], ['kg', 'kg'], ['kg·m/s', R`kg \cdot m/s`], ['N', 'N'], ['N·m', R`N \cdot m`], ['J', 'J'], ['W', 'W'],
    ['Pa', 'Pa'], ['K', 'K'], ['C', 'C'], ['V', 'V'], ['A', 'A'], ['Ω', R`\Omega`], ['F', 'F'], ['T', 'T'], ['Hz', 'Hz'], ['eV', 'eV'], ['nm', 'nm'], ['V/m', 'V/m'], ['직접 쓰기', '□']].map(([n, s]) => [n, R`\,\mathrm{${s}}`, true]);
export { putFrame, putWord };

/** 답을 붙여 넣을 때 딸려 온 $…$ · \[…\] 는 뺌 */
export const bare = text => text.trim().replace(/^(\$\$?|\\\[|\\\()\s*([\s\S]*?)\s*(\$\$?|\\\]|\\\))$/, '$2');
export const script = text => toScript(bare(text));

// ---- 여러 줄 ----
export function rowsAt(text, at) {
    const open = [];
    for (const m of text.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/g)) {
        if (m[1] === 'begin') { if (m.index + m[0].length <= at) open.push({ name: m[2], open: m.index + m[0].length }); else if (open.length) open.push(null); } else if (open.length) {
            const o = open.pop();
            if (o && m.index >= at) return { ...o, close: m.index };
        }
    }
    return null;
}
export function addRow(text, at) {
    const r = rowsAt(text, at);
    if (!r) return null;
    let d = 0, end = r.close, cols = 0, first = true;
    for (let i = r.open; i < r.close; i++) {
        if (text.startsWith('\\begin', i)) d++;
        else if (text.startsWith('\\end', i)) d--;
        if (text[i] === '\\') {
            if (text[i + 1] === '\\' && !d) { first = false; if (i >= at) { end = i; break; } }
            i++;
        } else if (text[i] === '{') d++;
        else if (text[i] === '}') d--;
        else if (!d && text[i] === '&' && first) cols++;
    }
    const row = R` \\ ` + (/^(align|eqn|split|gather)/.test(r.name) ? '&= □' : Array(cols + 1).fill(BLANK).join(' & '));
    const head = text.slice(0, end).trimEnd(), i = head.length + row.indexOf(BLANK);
    return { text: `${head}${row} ${text.slice(end)}`, start: i, end: i + 1 };
}

/** 넣기 전에 살피기: 알릴 말 (괜찮으면 '') */
export function problem(text) {
    const t = text.replace(/\\[\\{}]/g, '  '), n = re => (t.match(re) || []).length;
    let d = 0;
    for (const c of t) if (c === '{') d++; else if (c === '}' && --d < 0) return '닫는 중괄호 } 가 하나 많아요.';
    if (d) return '여는 중괄호 { 의 짝 } 가 없어요.';
    if (n(/\\left(?![a-z])/g) !== n(/\\right(?![a-z])/g)) return '\\left 와 \\right 는 짝이 있어야 해요.';
    return n(/\\begin\b/g) !== n(/\\end\b/g) ? '\\begin 과 \\end 는 짝이 있어야 해요.' : '';
}
/** 넣을 수는 있지만 알려 줄 것 */
export function advice(text) {
    const m = [...text.replace(/\\\\/g, ' ').matchAll(/\\([A-Za-z]+)/g)].find(x => !known(x[1]));
    if (m) return `\\${m[1]} 는 모르는 명령이라 글자로 들어가요.`;
    return !text.includes('\\') && /\b(over|sqrt|root|LEFT|eqalign|pmatrix)\b/.test(text) ? '한컴 수식 글 같아요. 아래 [한컴 수식]을 고르세요.' : '';
}

// ---- 한컴 수식 글 → LaTeX ----
const BACK = new Map(Object.entries(NAMES).filter(([k, v]) => /^[A-Za-z]{2,}$/.test(k) && v.trim() && v !== '□').reverse().map(([k, v]) => [v, k]));
for (const [w, k] of Object.entries({ LEQ: 'leq', GEQ: 'geq', neq: 'neq', rarrow: 'to', inf: 'infty', RARROW: 'Rightarrow', larrow: 'leftarrow', epsilon: 'epsilon', rho: 'rho', '+-': 'pm', BOT: 'perp', DEG: 'degree' })) BACK.set(w, k);
const DECO = { vec: 'vec', bar: 'bar', hat: 'hat', dot: 'dot', ddot: 'ddot', tilde: 'tilde', under: 'underline', box: 'boxed' };
const ENV = { eqalign: 'aligned', cases: 'cases', matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', dmatrix: 'vmatrix' };
const CAPS = new Set(G.map(x => x[1]).filter(w => /^[A-Z]/.test(w)).concat('Xi', 'Pi', 'Upsilon'));
const word = w => {   // 한컴 이름 (앱이 전에 쓰던 DELTA 도 Delta 로)
    if (BACK.has(w)) return BACK.get(w);
    const cap = w[0] + w.slice(1).toLowerCase();
    if (/^[A-Z]{2,}$/.test(w)) return CAPS.has(cap) ? cap : BACK.get(w.toLowerCase()) || null;
    return BACK.get(w.toLowerCase()) && /^[A-Z][a-z]+$/.test(w) && !CAPS.has(w) ? BACK.get(w.toLowerCase()) : null;
};

/** 바꾼 뒤 같은 모양인지는 부르는 쪽이 엔진으로 그려 견줌 (모르는 말은 글자로 나옴) */
export function toLatex(src) {
    const toks = String(src).match(/"[^"]*"|[A-Za-z]+|\d+(?:\.\d+)?|\+-|-\+|\s+|[\s\S]/g) || [];
    let i = 0;
    const space = () => { while (/^\s/.test(toks[i] || '')) i++; };
    const inner = t => t.trim();
    function atom() {   // 하나: 묶음·낱말·글자
        space();
        const t = toks[i++];
        if (t === undefined) return '';
        const low = t.toLowerCase();
        if (t === '{') { const r = seq(x => x === '}'); i++; return `{${r}}`; }
        if (t[0] === '"') return R`\text{${t.slice(1, -1)}}`;
        if (t === '`') return R`\,`;
        if (t === '~') return R`\;`;
        if (t === '%' || t === '$') return `\\${t}`;
        if (/^[A-Za-z]{2,}$/.test(t)) {
            if (low === 'sqrt') return R`\sqrt{${open(atom())}}`;
            if (low === 'root') { const n = open(atom()); space(); if (toks[i]?.toLowerCase() === 'of') i++; return R`\sqrt[${n}]{${open(atom())}}`; }
            if (low === 'rm' || low === 'bold' || low === 'it') { const a = open(atom()); return low === 'it' ? `{${a}}` : `\\${low === 'rm' ? 'mathrm' : 'mathbf'}{${a}}`; }
            if (DECO[low]) return `\\${DECO[low]}{${open(atom())}}`;
            if (ENV[low]) return rows(ENV[low]);
            if (low === 'left') { space(); const a = fence(toks[i++]), r = seq(x => x.toLowerCase() === 'right'); i++; space(); return R`\left${a} ${r} \right${fence(toks[i++])}`; }
            const w = word(t);
            return w ? `\\${w} ` : t;
        }
        return BACK.has(t) && t.length > 1 ? `\\${BACK.get(t)} ` : t;
    }
    const fence = c => (c === '{' || c === '}' ? `\\${c}` : c === '<' ? '\\langle ' : c === '>' ? '\\rangle ' : c || '.');
    const open = a => (/^\{[\s\S]*\}$/.test(a) && whole(a) ? inner(a.slice(1, -1)) : inner(a));
    const whole = a => { let d = 0; for (let k = 0; k < a.length; k++) { if (a[k] === '\\') k++; else if (a[k] === '{') d++; else if (a[k] === '}' && !--d) return k === a.length - 1; } return false; };
    function rows(name) {
        space();
        if (toks[i] !== '{') return name;
        i++;
        let out = '';
        for (;;) {
            out += seq(x => x === '}' || x === '#' || x === '&').trim();
            const t = toks[i++];
            if (t === '#') out += R` \\ `; else if (t === '&') out += ' & '; else break;
        }
        return R`\begin{${name}} ${out.replace(/ {2,}/g, ' ').trim()} \end{${name}}`;
    }
    function seq(stop) {
        const out = [];
        while (i < toks.length && !stop(toks[i])) {
            const t = toks[i];
            if (/^\s/.test(t)) { i++; continue; }
            if (/^over$/i.test(t)) { i++; const a = out.pop() || '', b = atom(); out.push(R`\frac{${open(a)}}{${open(b)}}`); continue; }
            if (t === '^' || t === '_' || /^su[bp]$/i.test(t)) { i++; out.push(`${t === '^' || /^sup$/i.test(t) ? '^' : '_'}{${open(atom())}}`); continue; }
            out.push(atom());
        }
        // 군더더기 묶음 {\frac…}·{\vec…} 는 풀기, 명령 뒤에 글자가 붙지 않게
        return out.map((x, k) => (/^\{\\(frac|sqrt|vec|bar|hat|dot|ddot|tilde|mathrm|mathbf|left|begin)[\s\S]*\}$/.test(x) && whole(x) && !/^[\^_]/.test(out[k + 1] || '') ? inner(x.slice(1, -1)) : x))
            .reduce((a, x) => a + (/\\[A-Za-z]+$/.test(a) && /^[A-Za-z]/.test(x) ? ' ' : '') + x, '').replace(/ {2,}/g, ' ').replace(/ (?=[\^_}])/g, '');
    }
    return seq(() => false).trim();
}
