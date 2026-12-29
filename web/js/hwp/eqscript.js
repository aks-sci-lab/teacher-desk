// 한글 수식 글(스크립트) 다루기: 누르면 들어가는 틀·글자표, 빈칸(□) 옮겨 다니기, 여러 줄. 화면은 views/hwpeq.js, 시험 tests/hwp_equation.test.mjs
// 틀의 '@' = 고른 글이 들어갈 자리(고른 것이 없으면 빈칸 □). 명령은 한컴 '한글문서파일형식 수식' 문서의 이름.
export const BLANK = '□';

// [이름, 틀, 앞 글자에 붙는 것인지]
export const FRAMES = [
    ['분수', '{@} over {□}'], ['위 첨자', '^{□}', true], ['아래 첨자', '_{□}', true], ['위아래 첨자', '_{□} ^{□}', true],
    ['근호', 'sqrt {@}'], ['n제곱근', 'root {□} of {@}'], ['벡터', 'vec {@}'], ['윗줄', 'bar {@}'], ['단위 벡터', 'hat {@}'], ['시간 미분(점)', 'dot {@}'],
    ['큰 괄호', 'LEFT ( {@} RIGHT )'], ['절댓값·크기', 'LEFT | {@} RIGHT |'],
];
export const MORE = [
    ['여러 줄 풀이 (= 맞춤)', 'eqalign {@&=□#&=□}'], ['연립·경우 나누기', 'cases {@#□}'], ['적분', 'int _{□} ^{□} {@} `d□'], ['닫힌 적분', 'oint {@}'],
    ['합', 'sum _{□} ^{□} {@}'], ['극한', 'lim _{□ rarrow □} {@}'], ['행렬 2×2', 'pmatrix {□&□#□&□}'], ['원소 (질량수·원자 번호)', '{} _{□} ^{□} {rm @}'],
];
const pick = s => s.trim().split(/\s+/).map(x => x.split(':'));
export const GREEK = pick('α:alpha β:beta γ:gamma δ:delta ε:epsilon η:eta θ:theta κ:kappa λ:lambda μ:mu ν:nu π:pi ρ:rho σ:sigma τ:tau φ:phi χ:chi ψ:psi ω:omega '
    + 'Γ:Gamma Δ:Delta Θ:Theta Λ:Lambda Σ:Sigma Φ:Phi Ψ:Psi Ω:Omega');
export const SIGNS = pick('×:times ·:cdot ÷:div ±:+- ≠:neq ≤:LEQ ≥:GEQ ≈:APPROX ∝:PROPTO ∞:inf °:DEG →:rarrow ⇒:RARROW ⊥:BOT ∠:ANGLE ∴:THEREFORE ∵:BECAUSE ∂:partial ∇:nabla ℏ:hbar ′:prime …:ldots');
// 단위는 바로 선 글자(rm)로, 숫자와 조금 띄움(`)
export const UNITS = [['m/s', 'm/s'], ['m/s²', 'm/s ^{2}'], ['m', 'm'], ['cm', 'cm'], ['s', 's'], ['kg', 'kg'], ['kg·m/s', 'kg cdot m/s'], ['N', 'N'], ['N·m', 'N cdot m'], ['J', 'J'], ['W', 'W'],
    ['Pa', 'Pa'], ['K', 'K'], ['C', 'C'], ['V', 'V'], ['A', 'A'], ['Ω', 'Omega'], ['F', 'F'], ['T', 'T'], ['Hz', 'Hz'], ['eV', 'eV'], ['nm', 'nm'], ['V/m', 'V/m']]
    .map(([n, s]) => [n, `\`{rm {${s}}}`, true]).concat([['직접 쓰기', '`{rm {□}}', true]]);

// 넣을 글의 앞뒤를 낱말이 붙지 않게 띄움 ('x' + 'theta' → 'x theta')
function join(text, a, b, put) {
    const before = text.slice(0, a), after = text.slice(b);
    const l = /[^\s{&#]$/.test(before) && !/^(`|\\,)/.test(put) ? ' ' : '', r = /^[^\s}&#]/.test(after) ? ' ' : '';
    return { text: before + l + put + r + after, at: before.length + l.length, len: put.length, tail: r.length };
}

// 틀 하나 넣기 → { text, start, end }: 첫 빈칸을 고른 상태, 빈칸이 없으면 바로 뒤에 커서
export function putFrame(text, a, b, frame, post = false) {
    const sel = text.slice(a, b), whole = sel.trim() && sel !== BLANK;
    let put = frame.replace('@', () => (whole ? sel : BLANK));
    const unit = /^(`|\\,)/.test(frame);
    if (post && !unit && (sel === BLANK || whole)) put = `${whole ? `{${sel}}` : BLANK} ${frame}`;   // 고른 것(또는 빈칸) 위에 첨자
    else if (post && unit && whole) put = sel + frame;
    const r = join(text, a, b, put), i = r.text.slice(r.at, r.at + r.len).indexOf(BLANK);
    return i >= 0 ? { text: r.text, start: r.at + i, end: r.at + i + 1 } : { text: r.text, start: r.at + r.len + r.tail, end: r.at + r.len + r.tail };
}
// 낱말 하나(그리스 문자·기호) 넣기 — 뒤에 이어 쳐도 붙지 않게 한 칸 띄움
export function putWord(text, a, b, word) {
    const r = join(text, a, b, `${word} `), end = r.at + r.len;
    return { text: r.text, start: end, end };
}

export const blanks = text => [...text].reduce((n, c) => n + (c === BLANK), 0);
export function blankAt(text, k) {
    let i = -1;
    while (k-- >= 0) { i = text.indexOf(BLANK, i + 1); if (i < 0) return -1; }
    return i;
}
// 다음(앞) 빈칸 자리. 없으면 처음(끝)부터 다시, 하나도 없으면 -1
export function nextBlank(text, a, b, back = false) {
    if (back) { const i = a > 0 ? text.lastIndexOf(BLANK, a - 1) : -1; return i >= 0 ? i : text.lastIndexOf(BLANK); }
    const i = text.indexOf(BLANK, b);
    return i >= 0 ? i : text.indexOf(BLANK);
}

// 커서가 든 가장 안쪽 여러 줄 틀 { name, close: 닫는 괄호 자리 } — 없으면 null
export function rowsAt(text, at) {
    const open = [];
    for (let i = 0; i < at; i++) {
        if (text[i] === '{') open.push(i);
        else if (text[i] === '}') open.pop();
    }
    while (open.length) {
        const i = open.pop(), name = /(eqalign|cases|lpile|rpile|pile|[pbd]?matrix)\s*$/i.exec(text.slice(0, i))?.[1];
        if (!name) continue;
        for (let k = i + 1, d = 1; k < text.length; k++) {
            if (text[k] === '{') d++;
            else if (text[k] === '}' && !--d) return { name: name.toLowerCase(), open: i, close: k };
        }
        return null;
    }
    return null;
}
// 지금 줄 아래에 새 줄 (칸 수는 첫 줄과 같게, 풀이는 '= 빈칸')
export function addRow(text, at) {
    const r = rowsAt(text, at);
    if (!r) return null;
    let d = 0, end = r.close, cols = 0, first = true;
    for (let i = r.open + 1; i < r.close; i++) {
        const c = text[i];
        if (c === '{') d++;
        else if (c === '}') d--;
        else if (!d && c === '&' && first) cols++;
        else if (!d && c === '#') { first = false; if (i >= at) { end = i; break; } }
    }
    const row = r.name === 'eqalign' ? '#&=□' : `#${Array(cols + 1).fill(BLANK).join('&')}`, i = end + row.indexOf(BLANK);
    return { text: text.slice(0, end) + row + text.slice(end), start: i, end: i + 1 };
}

// 넣기 전에 살피기: 괄호 짝이 안 맞으면 한컴에서 식이 깨짐 → 알릴 말 (괜찮으면 '')
export function problem(text) {
    let d = 0;
    for (const c of text.replace(/(LEFT|RIGHT)\s*[{}]/gi, '')) {
        if (c === '{') d++;
        else if (c === '}' && --d < 0) return '닫는 중괄호 } 가 하나 많아요.';
    }
    if (d) return '여는 중괄호 { 의 짝 } 가 없어요.';
    const n = re => (text.match(re) || []).length;
    return n(/\bLEFT\b/gi) !== n(/\bRIGHT\b/gi) ? 'LEFT 와 RIGHT 는 짝이 있어야 해요.' : '';
}
