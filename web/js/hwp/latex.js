// AI 가 쓴 수식(LaTeX) → 한글 수식 글 (2026-12-29, 선생님 "Ai도 수식 쓸수있게"). DOM 없음 — tests/hwp_mathtext.test.mjs
// AI 는 LaTeX 를 가장 잘 쓰므로 그대로 받고, 문서에 넣기 직전에 여기서 바꿈. 모르는 명령은 이름만 바로 선 글자로 남김(글이 사라지지 않게).
const words = s => Object.fromEntries(s.trim().split(/\s+/).map(x => { const i = x.indexOf(':'); return i < 0 ? [x, x] : [x.slice(0, i), x.slice(i + 1)]; }));
export const NAMES = {
    ...words(`alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega varepsilon:epsilon varphi vartheta varsigma varrho:rho omicron
        Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega hbar ell:ℓ
        times cdot div pm:+- mp:-+ ne:neq neq le:LEQ leq:LEQ leqslant:LEQ ge:GEQ geq:GEQ geqslant:GEQ approx:APPROX simeq:≃ sim:∼ equiv:≡ cong:≅ propto:PROPTO infty:inf ll:≪ gg:≫
        to:rarrow rightarrow:rarrow longrightarrow:rarrow xrightarrow:rarrow leftarrow:larrow gets:larrow leftrightarrow:↔ Rightarrow:RARROW implies:RARROW Leftarrow:LARROW Leftrightarrow:⇔ iff:⇔ rightleftharpoons:⇌ uparrow:↑ downarrow:↓ mapsto:↦
        perp:BOT parallel:∥ angle:ANGLE triangle:△ therefore:THEREFORE because:BECAUSE partial nabla prime degree:DEG circ:∘ bullet:• star:⋆ ast:*
        ldots cdots dots:ldots vdots ddots in:∈ notin:∉ subset:⊂ subseteq:⊆ cup:∪ cap:∩ emptyset:∅ varnothing:∅ forall:∀ exists:∃ oplus:⊕ otimes:⊗ mid:| vert:| lvert:| rvert:| Vert:∥ lVert:∥ rVert:∥
        sum prod int iint:∬ iiint:∭ oint lim sin cos tan cot sec csc sinh cosh tanh arcsin arccos arctan log ln exp max min det gcd lg langle:〈 rangle:〉 lbrack:[ rbrack:] AA:Å square:□`),
    ',': '`', ':': '`', ';': '~', ' ': '~', quad: '~~', qquad: '~~~~', '!': '', '%': '%', '$': '$', '_': '"_"', '#': '"#"', '&': '"&"', '|': '∥', '{': '"{"', '}': '"}"', lbrace: '"{"', rbrace: '"}"', '-': '',
};
const DROP = new Set('displaystyle textstyle scriptstyle limits nolimits nonumber notag middle big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr Biggl Biggr allowbreak hline'.split(' '));
const DECO = { vec: 'vec', overrightarrow: 'vec', bar: 'bar', overline: 'bar', hat: 'hat', widehat: 'hat', dot: 'dot', ddot: 'ddot', tilde: 'tilde', widetilde: 'tilde', underline: 'under', boxed: 'box' };
const ROMAN = new Set(['mathrm', 'text', 'textrm', 'operatorname', 'mathsf', 'textnormal', 'mbox', 'rm', 'unit', 'ce']);
const PASS = new Set(['mathit', 'mathnormal', 'mathcal', 'mathbb', 'overbrace', 'underbrace', 'cancel', 'textit', 'ensuremath', 'substack']);
const MATRIX = { matrix: 'matrix', pmatrix: 'pmatrix', bmatrix: 'bmatrix', vmatrix: 'dmatrix', smallmatrix: 'matrix', array: 'matrix' };
// 글자만 이어 썼는데 한글 수식에서는 명령인 낱말 (mu = 질량 × 속도인데 μ 가 됨) → 한 글자씩 띄움
const TAKEN = new Set(`alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega omicron over atop sqrt root of sum prod int dint tint oint inter union lim
    vec bar hat dot ddot tilde acute grave check arch under box rm it bold left right matrix pmatrix bmatrix dmatrix cases pile lpile rpile eqalign col lcol rcol sup sub from to times div cdot inf deg prime
    partial nabla hbar in notin ast star bot top angle therefore because ldots cdots vdots ddots sin cos tan cot sec csc log ln exp max min det gcd arc mod if for and hom ker dim neq leq geq approx propto larrow rarrow image real aleph liter ohm mho bigg size color not rel buildrel choose binom ssum lsum`.split(/\s+/));

const plainWord = w => (TAKEN.has(w.toLowerCase()) ? [...w].join(' ') : w);

/** 아는 명령인지 (수식 창에서 모르는 것을 알려 줌) */
export const known = n => NAMES[n] !== undefined || DROP.has(n) || !!DECO[n] || ROMAN.has(n) || PASS.has(n)
    || /^([dtc]?frac|sqrt|mathbf|boldsymbol|bm|textbf|overset|stackrel|underset|binom|left|right|begin|end|hspace|vspace|label|tag|lfloor|rfloor)$/.test(n);

export function toScript(latex) {
    const s = String(latex || '').replace(/\s+/g, ' ').trim();
    let i = 0;
    const space = () => { while (s[i] === ' ') i++; };
    const name = () => { const m = /^[A-Za-z]+\*?/.exec(s.slice(i)); const n = m ? m[0] : s[i] || ''; i += n.length; return n; };
    // 묶음 하나: {…}·명령 하나·글자 하나
    function arg() {
        space();
        if (s[i] === '{') { i++; const r = run('}'); i++; return r; }
        if (s[i] === '\\') { i++; return command(name()); }
        return i < s.length ? one(s[i++]) : '';
    }
    const raw = () => {   // {글자 그대로}
        space();
        if (s[i] !== '{') return s[i++] || '';
        let n = 1, a = ++i;
        for (; i < s.length && n; i++) if (s[i] === '\\') i++; else if (s[i] === '{') n++; else if (s[i] === '}') n--;
        return s.slice(a, i - (n ? 0 : 1));
    };
    const opt = () => { space(); if (s[i] !== '[') return ''; const e = s.indexOf(']', i); if (e < 0) return ''; const r = s.slice(i + 1, e); i = e + 1; return r; };
    const one = c => (c === "'" ? ' prime ' : c === '~' ? '~' : c === '&' ? '&' : c === '#' ? '"#"' : c === '"' || c === '`' ? '' : c);
    function roman(t) {   // \text{ m/s^2 } — 띄어쓰기는 ~, 한글은 따옴표로 그대로
        const lead = /^ /.test(t) ? '~' : '', tail = /. $/.test(t) ? '~' : '';
        const inner = /[\\^_]/.test(t) ? toScript(t.trim()) : t.trim().split(' ').map(w => (/[가-힣ㄱ-ㅎ"{}#&]/.test(w) || TAKEN.has(w.toLowerCase()) ? `"${w.replace(/"/g, '')}"` : w)).join('~');
        return `${lead}{rm {${inner}}}${tail}`;
    }
    const fence = () => {   // \left 다음 괄호
        space();
        if (s[i] === '\\') { i++; const n = name(); return { '{': '{', '}': '}', lbrace: '{', rbrace: '}', langle: '<', rangle: '>', '|': '|', vert: '|', lvert: '|', rvert: '|', Vert: '|', lfloor: '[', rfloor: ']' }[n] || '.'; }
        return s[i++] || '.';
    };
    function rows() {   // \begin{…} 안: 줄(\\)과 칸(&)
        const out = [['']], put = t => { const r = out[out.length - 1]; r[r.length - 1] += t; };
        for (;;) {
            put(run('', true));
            if (i >= s.length) break;
            if (s[i] === '&') { i++; out[out.length - 1].push(''); continue; }
            if (s.startsWith('\\\\', i)) { i += 2; opt(); out.push(['']); continue; }
            if (s.startsWith('\\end', i)) { i += 4; raw(); break; }
            i++;
        }
        return out.map(r => r.map(c => c.trim())).filter((r, k, all) => r.some(Boolean) || k < all.length - 1);
    }
    function env(n) {
        if (n === 'array' || /^alignat/.test(n)) { opt(); raw(); }
        const r = rows();
        if (n === 'cases') return `cases {${r.map(x => x.join('~~')).join('#')}}`;
        if (MATRIX[n]) return `${MATRIX[n]} {${r.map(x => x.join('&')).join('#')}}`;
        return lines(r);
    }
    const lines = r => (r.length < 2 ? r.map(x => x.join(' ')).join('') : `eqalign {${r.map(x => (x.length > 1 ? `${x[0]}&${x.slice(1).join(' ')}` : `&${x[0]}`)).join('#')}}`);
    function command(n) {
        if (/^(d|t|c)?frac$/.test(n)) { const a = arg(), b = arg(); return `{{${a}} over {${b}}}`; }
        if (n === 'sqrt') { const k = opt(), a = arg(); return k ? `{root {${toScript(k)}} of {${a}}}` : `{sqrt {${a}}}`; }
        if (DECO[n]) return `{${DECO[n]} {${arg()}}}`;
        if (ROMAN.has(n)) return roman(raw());
        if (/^(mathbf|boldsymbol|bm|textbf)$/.test(n)) return `{bold {${arg()}}}`;
        if (PASS.has(n)) return `{${arg()}}`;
        if (n === 'overset' || n === 'stackrel') { const a = arg(), b = arg(); return `{${b}} ^{${a}}`; }
        if (n === 'underset') { const a = arg(), b = arg(); return `{${b}} _{${a}}`; }
        if (n === 'binom') { const a = arg(), b = arg(); return `LEFT ( {${a}} atop {${b}} RIGHT )`; }
        if (n === 'left') { const a = fence(), r = run('\\right'); let b = '.'; if (s.startsWith('\\right', i)) { i += 6; b = fence(); } return ` LEFT ${a} ${r} RIGHT ${b} `; }
        if (n === 'begin') { return env(raw()); }
        if (n === 'hspace' || n === 'vspace' || n === 'label' || n === 'tag') { raw(); return n === 'hspace' ? '~' : ''; }
        if (n === 'xrightarrow') { const a = arg(); return ` rarrow ^{${a}} `; }
        if (DROP.has(n)) return '';
        const v = NAMES[n];
        if (v === undefined) return n.length > 1 ? `{rm {${n}}}` : n;
        return /^[A-Za-z]+$/.test(v) ? ` ${v} ` : v;
    }
    // stop 까지 읽음 (cells: 표·여러 줄 안이라 & · \\ · \end 에서도 멈춤)
    function run(stop, cells = false) {
        let out = '';
        while (i < s.length) {
            const c = s[i];
            if (stop === '\\right' && s.startsWith('\\right', i) && !/^\\right[a-z]/.test(s.slice(i))) break;
            if (stop === '}' && c === '}') break;
            if (cells && (c === '&' || s.startsWith('\\\\', i) || s.startsWith('\\end', i))) break;
            if (c === '\\') {
                if (s[i + 1] === '\\') { i += 2; opt(); out += ' '; continue; }
                i++;
                out += command(name());
            } else if (c === '{') { i++; out += `{${run('}')}}`; i++; } else if (c === '}') { i++; } else if (c === '^' || c === '_') {
                i++;
                const a = arg().trim();
                out += c === '^' && /^(∘|DEG)$/.test(a) ? ' DEG ' : ` ${c}{${a}}`;
            } else if (/[A-Za-z]/.test(c)) { const w = /^[A-Za-z]+/.exec(s.slice(i))[0]; i += w.length; out += plainWord(w); } else { i++; out += c === ' ' ? ' ' : one(c); }
        }
        return out;
    }
    const r = !/\\begin/.test(s) && /\\\\/.test(s) ? lines(rows()) : run('');
    return r.replace(/ {2,}/g, ' ').trim();
}
