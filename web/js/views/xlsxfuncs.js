// 📊 엑셀 편집기 함수 — 학교 파일에 많이 쓰는 것. 셈틀은 xlsxeval.js (값의 종류·범위·오류 설명도 거기)
// each: 값 하나씩 받는 함수(배열이 오면 칸마다), all: 범위를 그대로 받는 함수, LAZY: 필요한 쪽만 계산하는 함수(IF 등).
// 엑셀과 다르게 나올 수 있는 경우(정렬 안 된 근사 찾기 등)는 Unsupported 를 던져 파일에 저장된 값을 쓰게 함.

import {
    Unsupported, XErr, Ref, Arr, ERR, toNumber, toText, toBool, compare, textToNum, dateToSerial, serialToDate,
} from './xlsxeval.js';
import { formatValue, isDateCode } from './xlsxfmt.js';

const no = () => { throw new Unsupported(); };
const isErr = v => v instanceof XErr;
const INF = Infinity;

// 인자를 숫자로 바꿔 넘김 (하나라도 오류면 그 오류)
const nums = fn => vals => {
    const ns = vals.map(toNumber);
    return ns.find(isErr) ?? fixNum(fn(...ns));
};
const fixNum = v => (typeof v === 'number' && !Number.isFinite(v) ? ERR.NUM : v);
const each = (min, max, fn, errs = false) => ({ min, max, each: fn, errs });
const all = (min, max, fn, multi = false) => ({ min, max, all: fn, multi });

// 반올림: 0.5 는 0 에서 먼 쪽, 2.675 같은 소수 꼬리는 엑셀처럼 바로잡고
function roundTo(x, d, how) {
    const p = 10 ** Math.trunc(d), n = Number((Math.abs(x) * p).toPrecision(15));
    const k = how === 'up' ? Math.ceil(n) : how === 'down' ? Math.floor(n) : Math.floor(n + 0.5);
    return Math.sign(x) * Number((k / p).toPrecision(15)) || 0;
}

// 더하기·평균 등이 셀 숫자들: 범위 안 글자·참/거짓·빈칸은 건너뛰고, 직접 적은 값은 숫자로 바꿈
function numsOf(ev, vals) {
    const out = [];
    for (const v of vals) {
        if (v instanceof Ref || v instanceof Arr) {
            for (const x of ev.list(v).v) { if (isErr(x)) return x; if (typeof x === 'number') out.push(x); }
        } else {
            const n = toNumber(v);
            if (isErr(n)) return n;
            out.push(n);
        }
    }
    return out;
}
const agg = fn => all(1, INF, (ev, vals) => { const ns = numsOf(ev, vals); return isErr(ns) ? ns : fixNum(fn(ns)); });
const sum = ns => { const t = ns.reduce((a, b) => a + b, 0); return Number(t.toPrecision(15)); };
const mean = ns => ns.reduce((a, b) => a + b, 0) / ns.length;
const dev2 = ns => { const m = mean(ns); return ns.reduce((a, x) => a + (x - m) ** 2, 0); };
const variance = (ns, less) => (ns.length <= less ? ERR.DIV : dev2(ns) / (ns.length - less));
const root = v => (isErr(v) ? v : Math.sqrt(v));

// COUNTIF 조건: 60 · ">=60" · "<>결석" · "김*" · "?반" · "" (빈칸)
function wild(s) {
    let rx = '';
    for (let i = 0; i < s.length; i++) {
        if (s[i] === '~' && /[*?~]/.test(s[i + 1] || '')) rx += `\\${s[++i]}`;
        else rx += s[i] === '*' ? '.*' : s[i] === '?' ? '.' : s[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    return new RegExp(`^${rx}$`, 'isu');
}
export function criterion(crit) {
    if (crit === null) crit = 0;   // 빈칸을 조건으로 쓰면 엑셀은 0 으로 봄
    if (isErr(crit)) return v => v === crit;
    if (typeof crit === 'boolean') return v => v === crit;
    const m = /^(>=|<=|<>|>|<|=)?(.*)$/s.exec(toText(crit)), op = m[1] || '=', rhs = m[2];
    const eq = op === '=' || op === '<>', flip = op === '<>';
    if (rhs === '') {
        if (!eq) no();
        if (flip) return v => v !== null;
        return m[1] ? v => v === null : v => v === null || v === '';
    }
    const n = textToNum(rhs);
    if (n !== null) {
        if (eq) return v => (typeof v === 'number' ? v === n : typeof v === 'string' && v !== '' && textToNum(v) === n) !== flip;
        const f = { '>': v => v > n, '<': v => v < n, '>=': v => v >= n, '<=': v => v <= n }[op];
        return v => typeof v === 'number' && f(v);
    }
    if (/^(true|false)$/i.test(rhs)) { const b = /^true$/i.test(rhs); return eq ? v => (v === b) !== flip : no(); }
    if (eq) { const rx = wild(rhs); return v => (typeof v === 'string' && rx.test(v)) !== flip; }
    return no();   // 글끼리 크기 비교는 엑셀과 차례가 다를 수 있음
}

// 조건 짝(범위, 조건, …)에 모두 맞는 자리 번호. same: 더할 범위(크기가 같아야)
// 통째 열(A:A)은 쓰는 줄까지만 읽으므로, 그 아래 빈 줄이 조건에 맞으면 몇 칸인지 tail 로 같이 줌
function hits(ev, vals, same = null) {
    const tests = [], refs = same ? [same] : [];
    for (let i = 0; i < vals.length; i += 2) {
        if (!(vals[i] instanceof Ref) || i + 1 >= vals.length) no();
        refs.push(vals[i]);
        tests.push([ev.list(vals[i]), criterion(ev.scalar(vals[i + 1]))]);
    }
    const w = r => r.c2 - r.c1 + 1, h = r => r.r2 - r.r1 + 1;
    if (refs.some(r => w(r) !== w(refs[0]) || h(r) !== h(refs[0]))) return ERR.VALUE;
    if (tests.some(([l]) => l.w !== tests[0][0].w)) no();
    const n = Math.max(...tests.map(([l]) => l.v.length)), out = [];
    for (let i = 0; i < n; i++) if (tests.every(([l, t]) => t(l.v[i] ?? null))) out.push(i);
    out.tail = tests.every(([, t]) => t(null)) ? w(refs[0]) * h(refs[0]) - n : 0;
    return out;
}
// SUMIF 의 더할 범위는 왼쪽 위 칸만 보고 크기는 조건 범위에 맞춤 (엑셀 규칙)
function sizedLike(ev, ref, like) {
    if (!(ref instanceof Ref) || !(like instanceof Ref)) no();
    return ev.list(new Ref(ref.sh, ref.r1, ref.c1, ref.r1 + like.r2 - like.r1, ref.c1 + like.c2 - like.c1));
}
function pick(list, idx) {
    const out = [];
    for (const i of idx) { const x = list.v[i] ?? null; if (isErr(x)) return x; if (typeof x === 'number') out.push(x); }
    return out;
}
const sumOr = ns => (isErr(ns) ? ns : sum(ns));
const avgOr = ns => (isErr(ns) ? ns : ns.length ? mean(ns) : ERR.DIV);
const oneIf = fin => (ev, v) => {
    const at = hits(ev, [v[0], v[1]]), list = v[2] === undefined ? ev.list(v[0]) : sizedLike(ev, v[2], v[0]);
    return isErr(at) ? at : fin(pick(list, at));
};
const manyIfs = fin => (ev, v) => {
    if (!(v[0] instanceof Ref)) no();
    const at = hits(ev, v.slice(1), v[0]);
    return isErr(at) ? at : fin(pick(ev.list(v[0]), at));
};

const countHits = (ev, v) => {
    if (ev.multi && v.length === 2 && v[1] instanceof Ref) {   // SUMPRODUCT(1/COUNTIF(범위,범위)): 조건마다 세기
        const l = ev.list(v[1]);
        return new Arr(l.w, l.h, l.v.map(x => countHits(ev, [v[0], x])));
    }
    const at = hits(ev, v); return isErr(at) ? at : at.length + at.tail;
};

// 찾기: 자리 번호(0부터), 없으면 -1. dir 1 = 오름차순 근사, -1 = 내림차순 근사, 0 = 똑같은 것
const kind = v => (v === null ? 'null' : typeof v);
function findIn(list, key, dir) {
    if (key === null) key = 0;
    if (dir === 0) {
        const rx = typeof key === 'string' && /[*?~]/.test(key) ? wild(key) : null;
        return list.findIndex(v => kind(v) === kind(key) && (rx ? rx.test(v) : compare(v, key) === 0));
    }
    let best = -1, prev = null;
    for (let i = 0; i < list.length; i++) {
        const v = list[i];
        if (kind(v) !== kind(key)) continue;
        if (prev !== null && compare(prev, v) * dir > 0) no();   // 정렬 안 된 목록의 근사 찾기는 엑셀 결과가 들쭉날쭉
        prev = v;
        if (compare(v, key) * dir <= 0) best = i;
    }
    return best;
}
const flag = v => (v === undefined ? true : toBool(v));
function look(ev, v, across) {
    const key = ev.scalar(v[0]), tb = ev.list(v[1]), k = toNumber(ev.scalar(v[2])), near = flag(v[3] === undefined ? undefined : ev.scalar(v[3]));
    for (const x of [key, k, near]) if (isErr(x)) return x;
    const n = Math.trunc(k);
    if (n < 1) return ERR.VALUE;
    if (n > (across ? tb.h : tb.w)) return ERR.REF;
    const line = across ? tb.v.slice(0, tb.w) : tb.v.filter((_, i) => i % tb.w === 0);
    const i = findIn(line, key, near ? 1 : 0);
    return i < 0 ? ERR.NA : across ? tb.v[(n - 1) * tb.w + i] : tb.v[i * tb.w + n - 1];
}

const chars = v => [...toText(v)];
const cut = fn => vals => {   // 글 자르기: (글자들, 숫자…)
    const ns = vals.slice(1).map(toNumber), bad = ns.find(isErr);
    if (bad) return bad;
    if (ns.some(n => n < 0)) return ERR.VALUE;
    return fn(chars(vals[0]), ...ns.map(Math.trunc));
};
function seek(needle, hay, from, rx) {
    const s = toNumber(from ?? 1);
    if (isErr(s)) return s;
    const h = toText(hay), n = toText(needle);
    if (s < 1 || s > h.length + 1) return ERR.VALUE;
    if (n === '') return Math.trunc(s);
    const tail = h.slice(Math.trunc(s) - 1);
    const i = rx && /[*?~]/.test(n) ? tail.search(new RegExp(wild(n).source.slice(1, -1), 'isu')) : rx ? tail.toLowerCase().indexOf(n.toLowerCase()) : tail.indexOf(n);
    return i < 0 ? ERR.VALUE : i + Math.trunc(s);
}
function textFormat(v, nf) {
    const f = toText(nf);
    if (typeof v === 'boolean') return toText(v);
    const n = typeof v === 'number' ? v : v === null ? 0 : textToNum(v);
    if (n === null) return /;.*;.*;/.test(f) ? no() : v;
    if (f === '') return '';
    if (f === '@' || /^general$/i.test(f)) return toText(n);
    const bare = f.replace(/"[^"]*"|\\./g, '');
    if (isDateCode(f)) {
        const d = serialToDate(n);
        if (!d || /[hs]|mmm|ddd|[ge]/i.test(bare.replace(/\[[^\]]*\]/g, ''))) no();   // 시각·영어 달 이름 등
        return formatValue(d, f);
    }
    return formatValue(String(n), f, true) ?? no();
}

const ymd = n => { const d = serialToDate(n); return d ? d.split('-').map(Number) : null; };
const serial = (y, m, d) => {
    const t = new Date(Date.UTC(2000, 0, 1)); t.setUTCFullYear(y, m - 1, d);
    return dateToSerial(t.toISOString().slice(0, 10)) ?? ERR.NUM;
};
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const datePart = i => nums(n => (n >= 0 && n < 1 ? [1900, 1, 0][i] : ymd(n)?.[i] ?? ERR.NUM));
function monthsAfter(n, k, end) {
    const p = ymd(n);
    if (!p) return n < 0 ? ERR.NUM : no();   // 빈칸(0일)은 엑셀이 1900년 1월 0일로 셈
    const m0 = p[0] * 12 + p[1] - 1 + Math.trunc(k), y = Math.floor(m0 / 12), m = m0 - y * 12 + 1;
    return serial(y, m, end ? lastDay(y, m) : Math.min(p[2], lastDay(y, m)));
}
function dateDif(a, b, unit) {
    const x = ymd(a), y = ymd(b);
    if (a > b || a < 0) return ERR.NUM;
    if (!x || !y) no();
    const mon = (y[0] - x[0]) * 12 + y[1] - x[1] - (y[2] < x[2] ? 1 : 0);
    return { D: Math.floor(b) - Math.floor(a), M: mon, Y: Math.floor(mon / 12), YM: mon % 12 }[unit] ?? no();
}
function weekday(n, type = 1) {
    if (!ymd(n) || n < 61) return no();
    const d = Math.floor(n - 1) % 7;   // 0 = 일요일
    if (type === 1) return d + 1;
    if (type === 2) return ((d + 6) % 7) + 1;
    return type === 3 ? (d + 6) % 7 : no();
}

const logic = fn => all(1, INF, (ev, vals) => {
    const bs = [];
    for (const v of vals) {
        if (v instanceof Ref || v instanceof Arr) {
            for (const x of ev.list(v).v) { if (isErr(x)) return x; if (typeof x === 'number' || typeof x === 'boolean') bs.push(!!x); }
        } else { const b = toBool(v); if (isErr(b)) return b; bs.push(b); }
    }
    return bs.length ? fn(bs) : ERR.VALUE;
});
const test = fn => each(1, 1, ([v]) => fn(v), true);
const kth = dir => all(2, 2, (ev, v) => {
    const ns = numsOf(ev, [v[0]]), k = toNumber(ev.scalar(v[1]));
    if (isErr(ns)) return ns;
    if (isErr(k)) return k;
    ns.sort((a, b) => (a - b) * dir);
    return ns[Math.ceil(k) - 1] ?? ERR.NUM;
});
const joinAll = (ev, vals, sep, skip) => {
    const out = [];
    for (const v of vals) for (const x of ev.list(v).v) { if (isErr(x)) return x; const t = toText(x); if (!skip || t !== '') out.push(t); }
    return out.join(sep);
};
const place = key => all(0, 1, (ev, v) => {
    if (!v.length) return ev[key] == null ? no() : ev[key] + 1;
    if (!(v[0] instanceof Ref) || (ev.multi && v[0][`${key}1`] !== v[0][`${key}2`])) no();
    return v[0][`${key}1`] + 1;
});

export const FUNCS = {
    // 더하기·통계
    SUM: agg(sum),
    AVERAGE: agg(ns => (ns.length ? mean(ns) : ERR.DIV)),
    MIN: agg(ns => (ns.length ? ns.reduce((a, b) => Math.min(a, b)) : 0)),
    MAX: agg(ns => (ns.length ? ns.reduce((a, b) => Math.max(a, b)) : 0)),
    PRODUCT: agg(ns => (ns.length ? ns.reduce((a, b) => a * b, 1) : 0)),
    MEDIAN: agg(ns => { if (!ns.length) return ERR.NUM; ns.sort((a, b) => a - b); const m = ns.length >> 1; return ns.length % 2 ? ns[m] : (ns[m - 1] + ns[m]) / 2; }),
    STDEV: agg(ns => root(variance(ns, 1))), STDEVP: agg(ns => root(variance(ns, 0))),
    VAR: agg(ns => variance(ns, 1)), VARP: agg(ns => variance(ns, 0)),
    COUNT: all(1, INF, (ev, vals) => vals.reduce((n, v) => n + (v instanceof Ref || v instanceof Arr
        ? ev.list(v).v.filter(x => typeof x === 'number').length : (isErr(v) || isErr(toNumber(v)) ? 0 : 1)), 0)),
    COUNTA: all(1, INF, (ev, vals) => vals.reduce((n, v) => n + (v instanceof Ref ? ev.list(v).v.filter(x => x !== null).length : ev.list(v).v.length), 0)),
    COUNTBLANK: all(1, 1, (ev, [v]) => { const at = hits(ev, [v, '']); return at.length + at.tail; }),
    LARGE: kth(-1), SMALL: kth(1),
    RANK: all(2, 3, (ev, v) => {
        const x = toNumber(ev.scalar(v[0])), asc = v[2] === undefined ? 0 : toNumber(ev.scalar(v[2]));
        if (isErr(x)) return x;
        const ns = numsOf(ev, [v[1]]);
        if (isErr(ns)) return ns;
        return ns.includes(x) ? 1 + ns.filter(n => (asc ? n < x : n > x)).length : ERR.NA;
    }),
    SUMPRODUCT: all(1, INF, (ev, vals) => {
        const ls = vals.map(v => ev.list(v));
        if (ls.some(l => l.w !== ls[0].w || l.h !== ls[0].h)) return ERR.VALUE;
        let t = 0;
        for (let i = 0; i < ls[0].v.length; i++) {
            let p = 1;
            for (const l of ls) { const x = l.v[i]; if (isErr(x)) return x; p *= typeof x === 'number' ? x : 0; }
            t += p;
        }
        return t;
    }, true),
    // 조건
    COUNTIF: all(2, 2, countHits), COUNTIFS: all(2, INF, countHits),
    SUMIF: all(2, 3, oneIf(sumOr)), SUMIFS: all(3, INF, manyIfs(sumOr)),
    AVERAGEIF: all(2, 3, oneIf(avgOr)), AVERAGEIFS: all(3, INF, manyIfs(avgOr)),
    AND: logic(bs => bs.every(Boolean)), OR: logic(bs => bs.some(Boolean)),
    NOT: each(1, 1, ([v]) => { const b = toBool(v); return isErr(b) ? b : !b; }),
    TRUE: all(0, 0, () => true), FALSE: all(0, 0, () => false),
    // 찾기
    VLOOKUP: all(3, 4, (ev, v) => look(ev, v, false)), HLOOKUP: all(3, 4, (ev, v) => look(ev, v, true)),
    MATCH: all(2, 3, (ev, v) => {
        const key = ev.scalar(v[0]), l = ev.list(v[1]), t = v[2] === undefined ? 1 : toNumber(ev.scalar(v[2]));
        if (isErr(key)) return key;
        if (isErr(t)) return t;
        if (l.w > 1 && l.h > 1) return ERR.NA;
        const i = findIn(l.v, key, Math.sign(t));
        return i < 0 ? ERR.NA : i + 1;
    }),
    INDEX: all(2, 3, (ev, v) => {
        const src = v[0], w = src instanceof Ref ? src.c2 - src.c1 + 1 : ev.list(src).w, h = src instanceof Ref ? src.r2 - src.r1 + 1 : ev.list(src).h;
        const a = toNumber(ev.scalar(v[1])), b = v[2] === undefined ? null : toNumber(ev.scalar(v[2]));
        if (isErr(a)) return a;
        if (isErr(b)) return b;
        let [r, c] = [Math.trunc(a), b === null ? (w === 1 ? 1 : 0) : Math.trunc(b)];
        if (b === null && h === 1) [r, c] = [1, r];
        if (r < 0 || c < 0) return ERR.VALUE;
        if (r > h || c > w) return ERR.REF;
        if (src instanceof Ref) return new Ref(src.sh, r ? src.r1 + r - 1 : src.r1, c ? src.c1 + c - 1 : src.c1, r ? src.r1 + r - 1 : src.r2, c ? src.c1 + c - 1 : src.c2);
        return r && c ? ev.list(src).v[(r - 1) * w + c - 1] : no();
    }),
    ROW: place('r'), COLUMN: place('c'),
    ROWS: all(1, 1, (ev, [v]) => (v instanceof Ref ? v.r2 - v.r1 + 1 : no())), COLUMNS: all(1, 1, (ev, [v]) => (v instanceof Ref ? v.c2 - v.c1 + 1 : no())),
    // 숫자
    ROUND: each(1, 2, nums((x, d = 0) => roundTo(x, d))), ROUNDUP: each(1, 2, nums((x, d = 0) => roundTo(x, d, 'up'))),
    ROUNDDOWN: each(1, 2, nums((x, d = 0) => roundTo(x, d, 'down'))), TRUNC: each(1, 2, nums((x, d = 0) => roundTo(x, d, 'down'))),
    INT: each(1, 1, nums(x => Math.floor(Number(x.toPrecision(15))))), ABS: each(1, 1, nums(Math.abs)), SIGN: each(1, 1, nums(Math.sign)),
    MOD: each(2, 2, nums((x, d) => (d === 0 ? ERR.DIV : x - d * Math.floor(x / d)))),
    SQRT: each(1, 1, nums(x => (x < 0 ? ERR.NUM : Math.sqrt(x)))),
    POWER: each(2, 2, nums((x, y) => (x === 0 && y < 0 ? ERR.DIV : x === 0 && y === 0 ? ERR.NUM : x ** y))),
    CEILING: each(2, 2, nums((x, s) => (s === 0 ? 0 : s > 0 && x >= 0 ? Number((Math.ceil(Number((x / s).toPrecision(15))) * s).toPrecision(15)) : no()))),
    FLOOR: each(2, 2, nums((x, s) => (s === 0 ? ERR.DIV : s > 0 && x >= 0 ? Number((Math.floor(Number((x / s).toPrecision(15))) * s).toPrecision(15)) : no()))),
    // 글자
    LEN: each(1, 1, ([v]) => toText(v).length),
    LENB: each(1, 1, ([v]) => [...toText(v)].reduce((n, c) => n + (c.codePointAt(0) < 128 ? 1 : 2), 0)),
    LEFT: each(1, 2, cut((s, n = 1) => s.slice(0, n).join(''))),
    RIGHT: each(1, 2, cut((s, n = 1) => (n ? s.slice(-n).join('') : ''))),
    MID: each(3, 3, cut((s, a, n) => (a < 1 ? ERR.VALUE : s.slice(a - 1, a - 1 + n).join('')))),
    TRIM: each(1, 1, ([v]) => toText(v).replace(/^ +| +$/g, '').replace(/ +/g, ' ')),
    UPPER: each(1, 1, ([v]) => toText(v).toUpperCase()), LOWER: each(1, 1, ([v]) => toText(v).toLowerCase()),
    EXACT: each(2, 2, ([a, b]) => toText(a) === toText(b)),
    REPT: each(2, 2, ([s, k]) => { const n = toNumber(k); return isErr(n) ? n : n < 0 || n * toText(s).length > 32767 ? ERR.VALUE : toText(s).repeat(n); }),
    FIND: each(2, 3, ([a, b, s]) => seek(a, b, s, false)), SEARCH: each(2, 3, ([a, b, s]) => seek(a, b, s, true)),
    SUBSTITUTE: each(3, 4, ([s, a, b, k]) => {
        const t = toText(s), x = toText(a), y = toText(b);
        if (x === '') return t;
        if (k === undefined) return t.split(x).join(y);
        const n = toNumber(k), parts = t.split(x);
        if (isErr(n) || n < 1) return ERR.VALUE;
        const i = Math.trunc(n);
        return i >= parts.length ? t : parts.slice(0, i).join(x) + y + parts.slice(i).join(x);
    }),
    REPLACE: each(4, 4, ([s, a, k, b]) => {
        const i = toNumber(a), n = toNumber(k), t = chars(s);
        return isErr(i) ? i : isErr(n) ? n : i < 1 || n < 0 ? ERR.VALUE : t.slice(0, i - 1).join('') + toText(b) + t.slice(i - 1 + Math.trunc(n)).join('');
    }),
    CONCATENATE: each(1, INF, vals => vals.map(toText).join('')),
    CONCAT: all(1, INF, (ev, v) => joinAll(ev, v, '', false)),
    TEXTJOIN: all(3, INF, (ev, v) => { const s = toText(ev.scalar(v[0])), b = toBool(ev.scalar(v[1])); return isErr(s) ? s : isErr(b) ? b : joinAll(ev, v.slice(2), s, b); }),
    VALUE: each(1, 1, ([v]) => toNumber(v)),
    TEXT: each(2, 2, ([v, f]) => textFormat(v, f)),
    // 값 살피기
    ISNUMBER: test(v => typeof v === 'number'), ISTEXT: test(v => typeof v === 'string'), ISNONTEXT: test(v => typeof v !== 'string'),
    ISBLANK: test(v => v === null), ISERROR: test(isErr), ISERR: test(v => isErr(v) && v !== ERR.NA), ISNA: test(v => v === ERR.NA), ISLOGICAL: test(v => typeof v === 'boolean'),
    NA: all(0, 0, () => ERR.NA),
    N: each(1, 1, ([v]) => (typeof v === 'number' ? v : v === true ? 1 : 0)),
    // 날짜
    TODAY: all(0, 0, () => { const d = new Date(); return serial(d.getFullYear(), d.getMonth() + 1, d.getDate()); }),
    DATE: each(3, 3, nums((y, m, d) => serial(y < 1900 ? y + 1900 : y, Math.trunc(m), Math.trunc(d)))),
    YEAR: each(1, 1, datePart(0)), MONTH: each(1, 1, datePart(1)), DAY: each(1, 1, datePart(2)),
    WEEKDAY: each(1, 2, nums(weekday)),
    EDATE: each(2, 2, nums((n, k) => monthsAfter(n, k, false))), EOMONTH: each(2, 2, nums((n, k) => monthsAfter(n, k, true))),
    DATEDIF: each(3, 3, ([a, b, u]) => { const x = toNumber(a), y = toNumber(b); return isErr(x) ? x : isErr(y) ? y : dateDif(x, y, toText(u).toUpperCase()); }),
};
Object.assign(FUNCS, {
    AVG: FUNCS.AVERAGE, 'RANK.EQ': FUNCS.RANK, 'STDEV.S': FUNCS.STDEV, 'STDEV.P': FUNCS.STDEVP, 'VAR.S': FUNCS.VAR, 'VAR.P': FUNCS.VARP,
});

// 필요한 쪽만 계산 (안 쓰는 쪽에 모르는 함수가 있어도 괜찮음)
function choose(ev, tests, pickOf) {   // 조건이 배열이면(SUMPRODUCT 안) 칸마다
    const v = ev.ev(tests);
    if (!(v instanceof Arr) && !(ev.multi && v instanceof Ref && (v.r1 !== v.r2 || v.c1 !== v.c2))) return pickOf(ev.scalar(v));
    return ev.multi ? null : no();
}
export const LAZY = {
    IF(ev, a) {
        if (a.length < 1 || a.length > 3) no();
        const yes = () => (a[1] ? ev.ev(a[1]) : true), nope = () => (a[2] ? ev.ev(a[2]) : false);
        const one = choose(ev, a[0], c => { const b = toBool(c); return { v: isErr(b) ? b : b ? yes() : nope() }; });
        if (one) return one.v;
        return ev.lift(([c, x, y]) => { const b = toBool(c); return isErr(b) ? b : b ? x : y; }, [ev.ev(a[0]), yes(), nope()], true);
    },
    IFERROR(ev, a) {
        if (a.length !== 2) no();
        const v = ev.ev(a[0]);
        if (ev.multi) return ev.lift(([x, y]) => (isErr(x) ? y : x), [v, ev.ev(a[1])], true);
        const x = ev.scalar(v);
        return isErr(x) ? ev.ev(a[1]) : x;
    },
    IFNA(ev, a) { if (a.length !== 2 || ev.multi) no(); const x = ev.scalar(ev.ev(a[0])); return x === ERR.NA ? ev.ev(a[1]) : x; },
    IFS(ev, a) {
        if (!a.length || a.length % 2 || ev.multi) no();
        for (let i = 0; i < a.length; i += 2) { const b = toBool(ev.scalar(ev.ev(a[i]))); if (isErr(b)) return b; if (b) return ev.ev(a[i + 1]); }
        return ERR.NA;
    },
    CHOOSE(ev, a) {
        if (a.length < 2 || ev.multi) no();
        const k = toNumber(ev.scalar(ev.ev(a[0])));
        return isErr(k) ? k : k < 1 || k >= a.length ? ERR.VALUE : ev.ev(a[Math.trunc(k)]);
    },
    SWITCH(ev, a) {
        if (a.length < 3 || ev.multi) no();
        const x = ev.scalar(ev.ev(a[0]));
        if (isErr(x)) return x;
        let i = 1;
        for (; i + 1 < a.length; i += 2) { const y = ev.scalar(ev.ev(a[i])); if (isErr(y)) return y; if (compare(x, y) === 0) return ev.ev(a[i + 1]); }
        return i < a.length ? ev.ev(a[i]) : ERR.NA;
    },
};

// 자동완성·도움말 (이름, 쓰는 법, 하는 일) — 학교에서 많이 쓰는 차례
export const FUNC_HELP = [
    ['SUM', 'SUM(범위, …)', '더하기'],
    ['AVERAGE', 'AVERAGE(범위, …)', '평균'],
    ['COUNT', 'COUNT(범위, …)', '숫자 칸 개수'],
    ['COUNTA', 'COUNTA(범위, …)', '비지 않은 칸 개수'],
    ['COUNTIF', 'COUNTIF(범위, 조건)', '조건에 맞는 칸 개수 (예: ">=60", "결석")'],
    ['COUNTIFS', 'COUNTIFS(범위1, 조건1, 범위2, 조건2, …)', '여러 조건에 모두 맞는 칸 개수'],
    ['SUMIF', 'SUMIF(범위, 조건, [더할 범위])', '조건에 맞는 줄만 더하기'],
    ['SUMIFS', 'SUMIFS(더할 범위, 범위1, 조건1, …)', '여러 조건에 맞는 줄만 더하기'],
    ['AVERAGEIF', 'AVERAGEIF(범위, 조건, [평균 낼 범위])', '조건에 맞는 줄만 평균'],
    ['IF', 'IF(조건, 맞을 때, [아닐 때])', '조건에 따라 다른 값'],
    ['IFERROR', 'IFERROR(값, 오류일 때)', '오류(#N/A 등)면 다른 값'],
    ['RANK', 'RANK(값, 범위, [0=큰 순·1=작은 순])', '석차'],
    ['RANK.EQ', 'RANK.EQ(값, 범위, [순서])', '석차 (RANK 와 같음)'],
    ['ROUND', 'ROUND(값, 자릿수)', '반올림'],
    ['ROUNDUP', 'ROUNDUP(값, 자릿수)', '올림'],
    ['ROUNDDOWN', 'ROUNDDOWN(값, 자릿수)', '내림'],
    ['MAX', 'MAX(범위, …)', '가장 큰 값'],
    ['MIN', 'MIN(범위, …)', '가장 작은 값'],
    ['LARGE', 'LARGE(범위, k)', 'k번째로 큰 값'],
    ['SMALL', 'SMALL(범위, k)', 'k번째로 작은 값'],
    ['MEDIAN', 'MEDIAN(범위, …)', '가운데 값'],
    ['STDEV', 'STDEV(범위, …)', '표준 편차'],
    ['VLOOKUP', 'VLOOKUP(찾을 값, 표 범위, 열 번호, FALSE)', '표 첫 열에서 찾아 같은 줄 값 가져오기'],
    ['HLOOKUP', 'HLOOKUP(찾을 값, 표 범위, 줄 번호, FALSE)', '표 첫 줄에서 찾아 같은 열 값 가져오기'],
    ['INDEX', 'INDEX(범위, 줄 번호, [열 번호])', '범위에서 몇째 칸 값'],
    ['MATCH', 'MATCH(찾을 값, 범위, 0)', '범위에서 몇째에 있는지'],
    ['SUMPRODUCT', 'SUMPRODUCT(범위1, 범위2, …)', '같은 자리끼리 곱해 더하기 (가중 평균 등)'],
    ['COUNTBLANK', 'COUNTBLANK(범위)', '빈 칸 개수'],
    ['INT', 'INT(값)', '소수점 아래 버림'],
    ['ABS', 'ABS(값)', '절댓값'],
    ['MOD', 'MOD(값, 나눌 수)', '나머지'],
    ['SQRT', 'SQRT(값)', '제곱근'],
    ['POWER', 'POWER(값, 지수)', '거듭제곱'],
    ['LEN', 'LEN(글)', '글자 수'],
    ['LEFT', 'LEFT(글, 개수)', '왼쪽 몇 글자'],
    ['RIGHT', 'RIGHT(글, 개수)', '오른쪽 몇 글자'],
    ['MID', 'MID(글, 시작, 개수)', '가운데 몇 글자'],
    ['TRIM', 'TRIM(글)', '앞뒤 빈칸 지우기'],
    ['AND', 'AND(조건1, 조건2, …)', '모두 맞으면 TRUE'],
    ['OR', 'OR(조건1, 조건2, …)', '하나라도 맞으면 TRUE'],
    ['NOT', 'NOT(조건)', '반대'],
    ['TEXT', 'TEXT(값, "모양")', '숫자·날짜를 모양대로 글로 (예: "0.0", "m월 d일")'],
    ['ISBLANK', 'ISBLANK(칸)', '빈 칸이면 TRUE'],
    ['ISNUMBER', 'ISNUMBER(값)', '숫자면 TRUE'],
    ['SUBSTITUTE', 'SUBSTITUTE(글, 찾을 글, 바꿀 글)', '글 바꾸기'],
    ['TODAY', 'TODAY()', '오늘 날짜'],
    ['WEEKDAY', 'WEEKDAY(날짜, [2=월요일이 1])', '요일 번호'],
];
