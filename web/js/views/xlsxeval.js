// 📊 엑셀 편집기 수식 읽기·계산 (CSP 안전: eval·Function 미사용, 화면 없음 → node 시험 가능)
// 수식 글 → 나무(parseFormula) → 값. 값의 종류를 엑셀처럼 나눔: 숫자·글자·참/거짓·빈칸(null)·오류(XErr)·범위(Ref)·배열(Arr).
// 종류를 나누는 까닭(12-22): 빈칸을 0 으로 바꿔 끼우던 옛 방식은 =IF(A1="","",…) 를 틀리게 계산했음.
// 계산할 수 없는 것(모르는 함수·바깥 파일·표 이름 등)은 Unsupported 를 던짐 → 화면은 파일에 저장된 값을 보여 줌. 어림한 값은 내지 않음.

import { FUNCS, LAZY } from './xlsxfuncs.js';

export class Unsupported extends Error {}
export class XErr { constructor(code) { this.code = code; } }
export class Ref { constructor(sh, r1, c1, r2, c2) { Object.assign(this, { sh, r1, c1, r2, c2 }); } }
export class Arr { constructor(w, h, v) { Object.assign(this, { w, h, v }); } }
export const ERR = { DIV: new XErr('#DIV/0!'), NA: new XErr('#N/A'), VALUE: new XErr('#VALUE!'), REF: new XErr('#REF!'), NUM: new XErr('#NUM!'), NAME: new XErr('#NAME?'), NULL: new XErr('#NULL!') };
const ERR_BY_CODE = new Map(Object.values(ERR).map(e => [e.code, e]));
const MAX_DEPTH = 250;   // 수식이 수식을 부르는 깊이 (이어 더하기 열은 앞 칸 값을 기억해 두어 여기 안 걸림)

const no = () => { throw new Unsupported(); };

// ── 날짜 ↔ 일련번호 (서버 xlsxedit.date_from_serial 과 같은 규칙) ──
const DATE_RX = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d{1,3})?))?)?$/;   // 시각은 있으면
export function dateToSerial(s) {
    const m = DATE_RX.exec(s);
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
    if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) return null;
    const n = Math.round(t / 86400000) + 25569;
    const days = n < 61 ? n - 1 : n;
    if (m[4] === undefined) return days;
    const h = +m[4], mi = +m[5], sec = +(m[6] || 0);
    if (h > 23 || mi > 59 || sec >= 60) return null;
    return Math.round((days + (h * 3600 + mi * 60 + sec) / 86400) * 1e10) / 1e10;
}
const p2 = n => String(n).padStart(2, '0');
// 천분의 일 초까지의 시각 → '08:30' · '08:30:15' · '08:30:15.250'
export function clockText(ms) {
    const s = Math.floor(ms / 1000) % 60, f = ms % 1000;
    return `${p2(Math.floor(ms / 3600000))}:${p2(Math.floor(ms / 60000) % 60)}${s || f ? `:${p2(s)}${f ? `.${String(f).padStart(3, '0')}` : ''}` : ''}`;
}
export function serialToDateTime(n) {   // 시각이 없으면 날짜만
    const all = Math.round(n * 86400000), day = serialToDate(Math.floor(all / 86400000)), ms = all % 86400000;
    return day && (ms ? `${day} ${clockText(ms)}` : day);
}
export function serialToDate(n) {
    const d = Math.floor(n);
    if (!(d >= 1 && d <= 2958465)) return null;
    return new Date(((d < 60 ? d + 1 : d) - 25569) * 86400000).toISOString().slice(0, 10);
}

// ── 값 바꾸기 ──
const NUM_RX = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
export function textToNum(s) {   // 글자를 셈에 쓸 때: '12' · '1,000' · '15%' · '2026-03-02'
    let t = String(s).trim();
    const pct = t.endsWith('%');
    if (pct) t = t.slice(0, -1).trim();
    if (/^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(t)) t = t.replace(/,/g, '');
    if (NUM_RX.test(t)) return Number(t) / (pct ? 100 : 1);
    return pct ? null : dateToSerial(t);
}
export function toNumber(v) {   // 숫자 또는 XErr
    if (typeof v === 'number' || v instanceof XErr) return v;
    if (v === null) return 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    const n = textToNum(v);
    if (n === null && /\d\s*[:/.년월]\s*\d/.test(v)) no();   // 시각·다른 날짜 모양 글은 엑셀이 숫자로 읽을 수도 있음
    return n === null ? ERR.VALUE : n;
}
export function numText(n) {
    if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n === 0 ? 0 : n);
    const r = Math.abs(n) >= 1e-4 && Math.abs(n) < 1e9 ? Math.round(n * 1e10) / 1e10 : Number(n.toPrecision(15));
    return String(r);
}
export function toText(v) {   // 글자 또는 XErr
    if (typeof v === 'string' || v instanceof XErr) return v;
    if (v === null) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return numText(v);
}
export function toBool(v) {   // 참/거짓 또는 XErr
    if (typeof v === 'boolean' || v instanceof XErr) return v;
    if (v === null) return false;
    if (typeof v === 'number') return v !== 0;
    return /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : ERR.VALUE;
}
// 엑셀 비교 차례: 숫자 < 글자 < 참/거짓, 빈칸은 상대에 맞춰 0·""·거짓. 글자는 대소문자 안 가림
export function compare(a, b) {
    const zero = o => (typeof o === 'string' ? '' : typeof o === 'boolean' ? false : 0);
    if (a === null) a = zero(b);
    if (b === null) b = zero(a);
    const rank = v => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (typeof a === 'string') {
        const x = a.toLowerCase(), y = b.toLowerCase();
        return x === y ? 0 : (x.localeCompare(y, 'ko') || 1);
    }
    if (typeof a === 'number' && Math.abs(a - b) <= Math.abs(a) * 1e-15) return 0;
    return a < b ? -1 : a > b ? 1 : 0;
}

// ── 읽기 (글 → 나무) ──
const SHEET = String.raw`(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!`;
const END = String.raw`(?![\p{L}\p{N}_(!.])`;
const CELL = String.raw`\$?([A-Za-z]{1,3})\$?(\d{1,7})`;
const RX = {
    ws: /\s+/uy,
    num: /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?/uy,
    str: /"((?:[^"]|"")*)"/uy,
    err: /#(?:DIV\/0!|N\/A|VALUE!|REF!|NUM!|NAME\?|NULL!)/uy,
    refErr: new RegExp(`(?:${SHEET})#REF!(?::\\$?[A-Za-z]{0,3}\\$?\\d*)?`, 'uy'),
    range: new RegExp(`(?:${SHEET})?${CELL}\\s*:\\s*${CELL}${END}`, 'uy'),
    cols: new RegExp(`(?:${SHEET})?\\$?([A-Za-z]{1,3}):\\$?([A-Za-z]{1,3})${END}`, 'uy'),
    rows: new RegExp(`(?:${SHEET})?\\$?(\\d{1,7}):\\$?(\\d{1,7})${END}`, 'uy'),
    cell: new RegExp(`(?:${SHEET})?${CELL}${END}`, 'uy'),
    func: /((?:_xlfn\.|_xlws\.)*)([\p{L}_][\p{L}\p{N}_.]*)\s*\(/uy,
    bool: /(TRUE|FALSE)(?![\p{L}\p{N}_(!.])/iuy,
    name: new RegExp(`(?:${SHEET})?([\\p{L}_\\\\][\\p{L}\\p{N}_.?\\\\]*)(?![\\p{L}\\p{N}_(!.:\\[?])`, 'uy'),   // 이름 정의: 총액 · Sheet1!총액
    cmp: /<>|<=|>=|=|<|>/uy,
};
export function colNum(letters) {
    let c = 0;
    for (const ch of letters.toUpperCase()) c = c * 26 + ch.charCodeAt(0) - 64;
    return c - 1;
}

function parse(src) {
    let i = 0;
    const take = rx => { rx.lastIndex = i; const m = rx.exec(src); if (m) i = rx.lastIndex; return m; };
    const ws = () => take(RX.ws);
    const ch = c => { ws(); if (src[i] !== c) return false; i++; return true; };
    const abs = m => /^(?:\$[A-Za-z]+\$\d+(?:\s*:\s*\$[A-Za-z]+\$\d+)?|\$[A-Za-z]+:\$[A-Za-z]+|\$\d+:\$\d+)$/.test(m[0].slice(m[0].lastIndexOf('!') + 1));   // $ 로 못 박은 주소
    const sheetOf = m => (m[1] != null ? m[1].replace(/''/g, "'") : m[2] ?? null);

    const cmp = () => {
        let l = concat();
        for (;;) { ws(); const m = take(RX.cmp); if (!m) return l; l = { t: 'bin', op: m[0], l, r: concat() }; }
    };
    const concat = () => { let l = add(); while (ch('&')) l = { t: 'bin', op: '&', l, r: add() }; return l; };
    const add = () => {
        let l = mul();
        for (;;) { if (ch('+')) l = { t: 'bin', op: '+', l, r: mul() }; else if (ch('-')) l = { t: 'bin', op: '-', l, r: mul() }; else return l; }
    };
    const mul = () => {
        let l = pow();
        for (;;) { if (ch('*')) l = { t: 'bin', op: '*', l, r: pow() }; else if (ch('/')) l = { t: 'bin', op: '/', l, r: pow() }; else return l; }
    };
    const pow = () => { let l = unary(); while (ch('^')) l = { t: 'bin', op: '^', l, r: unary() }; return l; };   // 엑셀은 왼쪽부터, -2^2 = 4
    const unary = () => {
        if (ch('-')) return { t: 'neg', x: unary() };
        if (ch('+')) return unary();
        let x = primary();
        while (ch('%')) x = { t: 'pct', x };
        return x;
    };
    const args = () => {
        const list = [];
        if (ch(')')) return list;
        for (;;) {
            ws();
            if (src[i] === ',' || src[i] === ')') list.push({ t: 'none' }); else list.push(cmp());
            if (ch(')')) return list;
            if (!ch(',')) no();
        }
    };
    const constArray = () => {
        const v = []; let w = 0, h = 1, n = 0;
        for (;;) {
            const x = unary();
            const val = x.t === 'neg' && x.x.t === 'lit' && typeof x.x.v === 'number' ? -x.x.v : x.t === 'lit' ? x.v : no();
            v.push(val); n++;
            if (ch(',')) continue;
            if (w && w !== n) no();
            w = n;
            if (ch(';')) { h++; n = 0; continue; }
            if (ch('}')) return { t: 'arr', v: new Arr(w, h, v) };
            no();
        }
    };
    const primary = () => {
        ws();
        let m;
        if (ch('(')) { const x = cmp(); if (!ch(')')) no(); return x; }
        if (ch('{')) return constArray();
        if ((m = take(RX.str))) return { t: 'lit', v: m[1].replace(/""/g, '"') };
        if (take(RX.refErr)) return { t: 'lit', v: ERR.REF };
        if ((m = take(RX.err))) return { t: 'lit', v: ERR_BY_CODE.get(m[0]) };
        if ((m = take(RX.range))) return { t: 'ref', s: sheetOf(m), abs: abs(m), a: [+m[4] - 1, colNum(m[3]), +m[6] - 1, colNum(m[5])] };
        if ((m = take(RX.cols))) return { t: 'ref', s: sheetOf(m), abs: abs(m), a: [0, colNum(m[3]), 1048575, colNum(m[4])] };
        if ((m = take(RX.rows))) return { t: 'ref', s: sheetOf(m), abs: abs(m), a: [+m[3] - 1, 0, +m[4] - 1, 16383] };
        if ((m = take(RX.cell))) return { t: 'ref', s: sheetOf(m), abs: abs(m), a: [+m[4] - 1, colNum(m[3]), +m[4] - 1, colNum(m[3])] };
        if ((m = take(RX.num))) return { t: 'lit', v: Number(m[0]) };
        if ((m = take(RX.bool))) return { t: 'lit', v: m[1].toUpperCase() === 'TRUE' };
        if ((m = take(RX.func))) return { t: 'fn', n: m[2].toUpperCase(), a: args() };
        if ((m = take(RX.name))) return { t: 'name', s: sheetOf(m), n: m[3].toLowerCase() };
        return no();   // 표 이름 표1[열]·바깥 파일 [1]… 등
    };
    const tree = cmp();
    ws();
    if (i !== src.length) no();
    return tree;
}

const trees = new Map();   // 수식 글 → 나무 (글이 같으면 나무도 같음)
export function parseFormula(raw) {
    let t = trees.get(raw);
    if (t === undefined) {
        try { t = parse(raw.slice(1)); } catch (e) { if (!(e instanceof Unsupported)) throw e; t = null; }
        if (trees.size > 20000) trees.clear();
        trees.set(raw, t);
    }
    return t ?? no();
}

// ── 칸 값 ──
export function keepsText(sh, r, c) {
    const raw = sh.rows[r]?.[c];
    if (typeof raw !== 'string' || raw === '' || raw.startsWith('=')) return false;
    return sh.texts?.[`${r},${c}`] === raw || /^0\d/.test(raw);
}
function typed(sh, r, c, raw) {
    if (raw === '') return null;
    if (keepsText(sh, r, c)) return raw;
    if (NUM_RX.test(raw)) return Number(raw);
    if (raw === 'TRUE' || raw === 'FALSE') return raw === 'TRUE';
    return ERR_BY_CODE.get(raw) ?? dateToSerial(raw) ?? raw;
}

// 계산 한 판: 시트 묶음 + 한 번 셈한 칸 값 기억. 칸 값이 바뀌면 새로 만듦
export class Book {
    constructor(sheets) {
        this.sheets = sheets;
        this.memo = new Map(); this.lists = new Map(); this.depth = 0;
        this.sids = new Map();
    }
    sid(sh) { let n = this.sids.get(sh); if (n === undefined) this.sids.set(sh, n = this.sids.size); return n; }

    cell(sh, r, c) {
        const raw = sh.rows[r]?.[c];
        if (raw == null || raw === '') return null;
        if (!String(raw).startsWith('=')) return typed(sh, r, c, String(raw));
        if (sh.lockedSet?.has(`${r},${c}`)) no();   // 배열 수식 칸은 셈이 달라 저장된 값만 씀
        const key = `${this.sid(sh)}|${r},${c}`;
        if (this.memo.has(key)) { const v = this.memo.get(key); return v === undefined ? no() : v; }
        this.memo.set(key, undefined);   // 셈하는 중(제 꼬리 물기 = 순환 참조) 또는 못 셈함
        if (this.depth >= MAX_DEPTH) { this.memo.delete(key); throw new DeepError(); }
        this.depth++;
        try {
            const v = new Eval(this, sh, r, c).result(parseFormula(String(raw)));
            this.memo.set(key, v);
            return v;
        } catch (e) {
            if (e instanceof DeepError) this.memo.delete(key);
            throw e;
        } finally { this.depth--; }
    }

    // 범위의 값들. 앱이 다 읽지 못한 큰 시트면 못 읽은 줄이 빠진 합계가 나오므로 계산하지 않음
    values(ref) {
        const { sh, r1, c1 } = ref, H = sh.rows.length, W = sh.rows[0]?.length || 0;
        if (sh.truncated && (ref.r2 >= (sh.readRows ?? 0) - 1 || ref.c2 >= (sh.readCols ?? 0))) no();
        const key = `${this.sid(sh)}|${r1},${c1},${ref.r2},${ref.c2}`;
        const hit = this.lists.get(key);
        if (hit) return hit;
        const r2 = ref.r2 - r1 > 5000 ? Math.max(r1, Math.min(ref.r2, H - 1)) : ref.r2;   // A:A 같은 통째 열·줄은 쓰는 곳까지만
        const c2 = ref.c2 - c1 > 500 ? Math.max(c1, Math.min(ref.c2, W - 1)) : ref.c2;
        if ((r2 - r1 + 1) * (c2 - c1 + 1) > 500000) no();
        const v = [];
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) v.push(this.cell(sh, r, c));
        const out = new Arr(c2 - c1 + 1, r2 - r1 + 1, v);
        this.lists.set(key, out);
        return out;
    }
}
class DeepError extends Unsupported {}

const OPS = {
    '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b,
    '/': (a, b) => (b === 0 ? ERR.DIV : a / b),
    '^': (a, b) => (a === 0 && b === 0 ? ERR.NUM : a === 0 && b < 0 ? ERR.DIV : a ** b),
};
const CMP = { '=': d => d === 0, '<>': d => d !== 0, '<': d => d < 0, '>': d => d > 0, '<=': d => d <= 0, '>=': d => d >= 0 };
function binary(op, a, b) {
    if (a instanceof XErr) return a;
    if (b instanceof XErr) return b;
    if (CMP[op]) return CMP[op](compare(a, b));
    if (op === '&') return toText(a) + toText(b);
    const x = toNumber(a), y = toNumber(b);
    if (x instanceof XErr) return x;
    if (y instanceof XErr) return y;
    let v = OPS[op](x, y);
    if ((op === '+' || op === '-') && v !== 0 && Math.abs(v) < Math.abs(x) * 1e-15) v = 0;   // 0.3-0.1-0.2 같은 꼬리는 엑셀도 0
    return typeof v === 'number' && !Number.isFinite(v) ? ERR.NUM : v;
}

// 이름 속 주소가 모두 '시트!$A$1' 꼴인지
function fixedRefs(n) {
    if (n.t === 'ref') return n.abs && n.s !== null;
    return [n.x, n.l, n.r, ...(Array.isArray(n.a) ? n.a : [])].every(k => !k?.t || fixedRefs(k));
}

// 칸 하나의 계산. multi: SUMPRODUCT 안처럼 범위를 칸마다 셈하는 자리
export class Eval {
    constructor(book, sh, r, c) { Object.assign(this, { book, sh, r, c, multi: false }); }

    result(tree) {
        const v = this.scalar(this.ev(tree));
        return v === null ? 0 : v;   // =A1 이 빈칸을 가리키면 엑셀도 0
    }

    ev(n) {
        switch (n.t) {
            case 'lit': return n.v;
            case 'arr': return n.v;
            case 'none': return null;
            case 'ref': return this.ref(n);
            case 'name': return this.name(n);
            case 'neg': return this.lift(([x]) => { const v = toNumber(x); return v instanceof XErr ? v : -v; }, [this.ev(n.x)]);
            case 'pct': return this.lift(([x]) => { const v = toNumber(x); return v instanceof XErr ? v : v / 100; }, [this.ev(n.x)]);
            case 'bin': return this.lift(([a, b]) => binary(n.op, a, b), [this.ev(n.l), this.ev(n.r)]);
            case 'fn': return this.call(n);
            default: return no();
        }
    }

    ref(n) {
        const sh = n.s === null ? this.sh : this.book.sheets?.find(s => s.name.toLowerCase() === n.s.toLowerCase());
        if (!sh) no();
        const [r1, c1, r2, c2] = n.a;
        return new Ref(sh, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2));
    }

    // 이름을 정의해 쓴 수식(=ROUND(총액*0.1,0)): 서버가 파일의 이름 목록을 시트마다 {이름: 글} 로 줌 (desk/xlsxformula.py defined_names)
    name(n) {
        const at = n.s === null ? this.sh : this.book.sheets?.find(s => s.name.toLowerCase() === n.s.toLowerCase());
        const text = at?.names && Object.hasOwn(at.names, n.n) ? at.names[n.n] : no();
        const tree = parseFormula('=' + text);
        if (!fixedRefs(tree)) no();   // $ 없는 주소는 쓰는 칸에 따라 달라짐
        if (++this.book.depth > MAX_DEPTH) { this.book.depth--; no(); }   // 이름이 제 이름을 부름
        const was = this.multi;
        this.multi = true;   // 이름 속 수식은 엑셀이 배열로 셈함
        try {
            const v = this.ev(tree);
            return v instanceof Arr && v.v.length > 1 && !was && tree.t !== 'arr' ? no() : v;
        } finally { this.multi = was; this.book.depth--; }
    }

    call(n) {
        if (Object.hasOwn(LAZY, n.n)) return LAZY[n.n](this, n.a);
        const f = Object.hasOwn(FUNCS, n.n) ? FUNCS[n.n] : no();
        if (n.a.length < f.min || n.a.length > f.max) no();
        if (f.each) return this.lift(v => f.each(v, this), n.a.map(a => this.ev(a)), f.errs);
        const was = this.multi;
        if (f.multi) this.multi = true;
        try { return f.all(this, n.a.map(a => this.ev(a)), n.a); } finally { this.multi = was; }
    }

    // 값 하나로: 한 칸 범위는 그 칸, 여러 칸 범위는 엑셀(옛 방식)처럼 같은 줄·열의 칸
    scalar(v) {
        if (v instanceof Arr) return this.multi && v.v.length > 1 ? no() : v.v[0];
        if (!(v instanceof Ref)) return v;
        const { sh, r1, c1, r2, c2 } = v;
        let r = r1, c = c1;
        if (r1 !== r2 || c1 !== c2) {
            if (this.r == null || this.multi) no();
            if (c1 === c2) r = this.r; else if (r1 === r2) c = this.c; else return ERR.VALUE;
            if (r < r1 || r > r2 || c < c1 || c > c2) return ERR.VALUE;
        }
        return this.book.values(new Ref(sh, r, c, r, c)).v[0];
    }

    list(v) { return v instanceof Ref ? this.book.values(v) : v instanceof Arr ? v : new Arr(1, 1, [v]); }

    // 값 하나를 받는 셈을 칸마다 (배열이 끼면 배열로)
    lift(fn, vals, keepErr = false) {
        const one = list => {
            if (!keepErr) { const e = list.find(x => x instanceof XErr); if (e) return e; }
            return fn(list);
        };
        const wide = vals.some(v => v instanceof Arr || (this.multi && v instanceof Ref && (v.r1 !== v.r2 || v.c1 !== v.c2)));
        if (!wide) return one(vals.map(v => this.scalar(v)));
        const ls = vals.map(v => (this.multi || v instanceof Arr ? this.list(v) : new Arr(1, 1, [this.scalar(v)])));
        const w = Math.max(...ls.map(l => l.w)), h = Math.max(...ls.map(l => l.h));
        if (ls.some(l => (l.w !== 1 && l.w !== w) || (l.h !== 1 && l.h !== h))) no();
        const out = [];
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) out.push(one(ls.map(l => l.v[(l.h === 1 ? 0 : r) * l.w + (l.w === 1 ? 0 : c)])));
        return new Arr(w, h, out);
    }
}

// 화면·저장에 쓰는 문: { ok:true, value:글 } 또는 { ok:false }
export function safeEval(fn) {
    try {
        const v = fn();
        return { ok: true, value: v instanceof XErr ? v.code : toText(v) };
    } catch (e) {
        if (e instanceof Unsupported || e instanceof RangeError) return { ok: false };   // RangeError: 너무 깊게 이어진 수식
        throw e;
    }
}
