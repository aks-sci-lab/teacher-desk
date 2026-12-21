// 엑셀 편집기 수식 계산기 (CSP 안전: eval·Function 미사용)
// 계산할 수 있는 수식은 { ok: true, value } 로, 모르는 함수(VLOOKUP·SUMIF·& 등)는 { ok: false } 로 돌려줍니다.
// 화면은 { ok: false } 일 때 파일에 저장된 캐시 값(<v>)을 대신 보여 줍니다.

import { EXTRA_FUNCS } from './xlsxfuncs.js';

const MAX_DEPTH = 12;
const SUPPORTED_FUNCS = new Set([
    'SUM', 'AVERAGE', 'AVG', 'COUNT', 'COUNTA', 'MIN', 'MAX',
    'ROUND', 'ROUNDUP', 'ROUNDDOWN', 'INT', 'ABS', 'IF',
]);

export function colLetter(idx) {
    let n = idx + 1;
    let out = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        out = String.fromCharCode(65 + rem) + out;
        n = Math.floor((n - 1) / 26);
    }
    return out;
}

export function parseRef(ref) {
    const m = /^\$?([A-Z]+)\$?(\d+)$/i.exec(String(ref || '').trim());
    if (!m) return null;
    let c = 0;
    const letters = m[1].toUpperCase();
    for (let i = 0; i < letters.length; i++) c = c * 26 + (letters.charCodeAt(i) - 64);
    return { r: parseInt(m[2], 10) - 1, c: c - 1 };
}

function fmtNum(n) {
    if (!Number.isFinite(n)) return '#ERR';
    const r = Math.round(n * 1e10) / 1e10;
    return String(r);
}

function toNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v ?? '').trim();
    if (!s) return null;
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
}

function findSheetRows(sheetName, allSheets) {
    if (!allSheets) return null;
    const clean = sheetName.replace(/^'|'$/g, '').replace(/''/g, "'");
    const found = allSheets.find(s => s.name === clean);
    return found ? found.rows : null;
}

function cellVal(rows, r, c, depth, allSheets) {
    const raw = (rows[r] && rows[r][c] != null) ? String(rows[r][c]) : '';
    if (!raw.startsWith('=')) return { ok: true, value: raw };
    return evalFormula(raw, rows, depth + 1, allSheets);
}

function collectRange(rangeExpr, rows, depth, allSheets) {
    let targetRows = rows;
    let body = rangeExpr.trim();
    const bang = body.lastIndexOf('!');
    if (bang >= 0) {
        targetRows = findSheetRows(body.slice(0, bang).trim(), allSheets);
        if (!targetRows) return null;
        body = body.slice(bang + 1).trim();
    }
    const parts = body.split(':');
    if (parts.length !== 2) return null;
    const a = parseRef(parts[0]);
    const b = parseRef(parts[1]);
    if (!a || !b) return null;
    const r1 = Math.min(a.r, b.r), r2 = Math.max(a.r, b.r);
    const c1 = Math.min(a.c, b.c), c2 = Math.max(a.c, b.c);
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > 10000) return null;
    const vals = [];
    for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
            const res = cellVal(targetRows, r, c, depth, allSheets);
            if (!res.ok) return null;
            vals.push(res.value);
        }
    }
    vals.w = c2 - c1 + 1;   // 열 수 (VLOOKUP·INDEX 가 씀)
    return vals;
}

function splitArgs(s) {
    const args = [];
    let cur = '', depth = 0, inStr = false;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (ch === '"') {
            inStr = !inStr;
            cur += ch;
        } else if (!inStr && ch === '(') {
            depth++;
            cur += ch;
        } else if (!inStr && ch === ')') {
            depth--;
            cur += ch;
        } else if (!inStr && depth === 0 && ch === ',') {
            args.push(cur.trim());
            cur = '';
        } else {
            cur += ch;
        }
    }
    if (cur.trim() !== '' || args.length) args.push(cur.trim());
    return args;
}

// 순수 재귀 하강 사칙연산 파서 (CSP 안전)
function evalArith(expr) {
    const s = String(expr || '').trim();
    if (!s) return null;
    let i = 0;
    const skip = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    const parseExpr = () => {
        let v = parseTerm();
        if (v === null) return null;
        while (true) {
            skip();
            const op = s[i];
            if (op !== '+' && op !== '-') break;
            i++;
            const r = parseTerm();
            if (r === null) return null;
            v = op === '+' ? v + r : v - r;
        }
        return v;
    };
    const parseTerm = () => {
        let v = parsePow();
        if (v === null) return null;
        while (true) {
            skip();
            const op = s[i];
            if (op !== '*' && op !== '/') break;
            i++;
            const r = parsePow();
            if (r === null) return null;
            if (op === '/' && r === 0) return null;
            v = op === '*' ? v * r : v / r;
        }
        return v;
    };
    const parsePow = () => {
        let v = parseUnary();
        if (v === null) return null;
        skip();
        if (s[i] === '^') {
            i++;
            const r = parsePow();
            if (r === null) return null;
            v = Math.pow(v, r);
        }
        return v;
    };
    const parseUnary = () => {
        skip();
        if (s[i] === '+') { i++; return parseUnary(); }
        if (s[i] === '-') { i++; const v = parseUnary(); return v === null ? null : -v; }
        return parsePrimary();
    };
    const parsePrimary = () => {
        skip();
        if (s[i] === '(') {
            i++;
            const v = parseExpr();
            skip();
            if (v === null || s[i] !== ')') return null;
            i++;
            return v;
        }
        const m = /^(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?/i.exec(s.slice(i));
        if (!m) return null;
        i += m[0].length;
        return Number(m[0]);
    };
    const res = parseExpr();
    skip();
    if (res === null || i !== s.length || !Number.isFinite(res)) return null;
    return res;
}

function evalCond(condExpr, rows, depth, allSheets) {
    const ops = ['>=', '<=', '<>', '!=', '=', '>', '<'];
    let depthP = 0, inStr = false;
    for (let idx = 0; idx < condExpr.length; idx++) {
        const ch = condExpr[idx];
        if (ch === '"') { inStr = !inStr; continue; }
        if (inStr) continue;
        if (ch === '(') { depthP++; continue; }
        if (ch === ')') { depthP--; continue; }
        if (depthP !== 0) continue;
        for (const op of ops) {
            if (condExpr.startsWith(op, idx)) {
                const l = evalExpr(condExpr.slice(0, idx), rows, depth, allSheets);
                const r = evalExpr(condExpr.slice(idx + op.length), rows, depth, allSheets);
                if (!l.ok || !r.ok) return null;
                const ln = toNum(l.value), rn = toNum(r.value);
                const useNum = ln !== null && rn !== null;
                const lv = useNum ? ln : String(l.value), rv = useNum ? rn : String(r.value);
                if (op === '>=') return lv >= rv;
                if (op === '<=') return lv <= rv;
                if (op === '<>' || op === '!=') return lv !== rv;
                if (op === '=') return lv === rv;
                if (op === '>') return lv > rv;
                if (op === '<') return lv < rv;
            }
        }
    }
    const single = evalExpr(condExpr, rows, depth, allSheets);
    if (!single.ok) return null;
    if (/^(TRUE|FALSE)$/i.test(String(single.value).trim())) return /^TRUE$/i.test(String(single.value).trim());
    const n = toNum(single.value);
    return n !== null ? n !== 0 : Boolean(single.value);
}

function evalFunc(name, argsStr, rows, depth, allSheets) {
    const fn = name.toUpperCase();
    if (!SUPPORTED_FUNCS.has(fn)) {   // X5b: COUNTIF·SUMIF·VLOOKUP·RANK 등은 xlsxfuncs.js
        const f = EXTRA_FUNCS[fn];
        if (!f) return { ok: false };
        return f({
            evalExpr: a => evalExpr(a, rows, depth, allSheets), range: a => collectRange(a, rows, depth, allSheets),
            cond: a => evalCond(a, rows, depth, allSheets), toNum, fmtNum,
        }, splitArgs(argsStr));
    }
    const args = splitArgs(argsStr);

    if (fn === 'IF') {
        if (args.length < 2 || args.length > 3) return { ok: false };
        const cond = evalCond(args[0], rows, depth, allSheets);
        if (cond === null) return { ok: false };
        const branch = cond ? args[1] : (args[2] ?? '""');
        return evalExpr(branch, rows, depth, allSheets);
    }

    if (fn === 'ROUND' || fn === 'ROUNDUP' || fn === 'ROUNDDOWN') {
        if (args.length < 1 || args.length > 2) return { ok: false };
        const a0 = evalExpr(args[0], rows, depth, allSheets);
        const a1 = args.length === 2 ? evalExpr(args[1], rows, depth, allSheets) : { ok: true, value: '0' };
        if (!a0.ok || !a1.ok) return { ok: false };
        const x = toNum(a0.value), d = toNum(a1.value);
        if (x === null || d === null) return { ok: false };
        const p = Math.pow(10, Math.trunc(d));
        let v;
        if (fn === 'ROUND') v = Math.round(x * p) / p;
        else if (fn === 'ROUNDUP') v = (x >= 0 ? Math.ceil(x * p) : Math.floor(x * p)) / p;
        else v = Math.trunc(x * p) / p;
        return { ok: true, value: fmtNum(v) };
    }

    if (fn === 'INT' || fn === 'ABS') {
        if (args.length !== 1) return { ok: false };
        const a0 = evalExpr(args[0], rows, depth, allSheets);
        if (!a0.ok) return { ok: false };
        const x = toNum(a0.value);
        if (x === null) return { ok: false };
        return { ok: true, value: fmtNum(fn === 'INT' ? Math.floor(x) : Math.abs(x)) };
    }

    const rawVals = [];
    for (const a of args) {
        if (!a) continue;
        if (a.includes(':')) {
            const list = collectRange(a, rows, depth, allSheets);
            if (!list) return { ok: false };
            rawVals.push(...list);
        } else {
            const v = evalExpr(a, rows, depth, allSheets);
            if (!v.ok) return { ok: false };
            rawVals.push(v.value);
        }
    }
    if (fn === 'COUNTA') return { ok: true, value: String(rawVals.filter(v => String(v).trim() !== '').length) };
    const nums = rawVals.map(toNum).filter(n => n !== null);
    if (fn === 'COUNT') return { ok: true, value: String(nums.length) };
    if (fn === 'SUM') return { ok: true, value: fmtNum(nums.reduce((a, b) => a + b, 0)) };
    if (fn === 'AVERAGE' || fn === 'AVG') return { ok: true, value: nums.length ? fmtNum(nums.reduce((a, b) => a + b, 0) / nums.length) : '0' };
    if (fn === 'MIN') return { ok: true, value: nums.length ? fmtNum(Math.min(...nums)) : '0' };
    if (fn === 'MAX') return { ok: true, value: nums.length ? fmtNum(Math.max(...nums)) : '0' };
    return { ok: false };
}

function evalExpr(expr, rows, depth, allSheets) {
    if (depth > MAX_DEPTH) return { ok: false };
    const s = String(expr || '').trim();
    if (!s) return { ok: true, value: '' };
    if (s.length >= 2 && s.startsWith('"') && s.endsWith('"') && !s.slice(1, -1).includes('"')) {
        return { ok: true, value: s.slice(1, -1) };
    }
    if (s.includes('&')) return { ok: false };

    // 가장 안쪽 함수 호출부터 차례로 계산
    let cur = s;
    const fnCallRx = /([A-Z][A-Z0-9_.]*)\(([^()]*)\)/i;
    for (let guard = 0; guard < 40; guard++) {
        const m = fnCallRx.exec(cur);
        if (!m) break;
        const res = evalFunc(m[1], m[2], rows, depth + 1, allSheets);
        if (!res.ok) return { ok: false };
        const rep = toNum(res.value) !== null ? res.value : `"${res.value}"`;
        cur = cur.slice(0, m.index) + rep + cur.slice(m.index + m[0].length);
    }
    if (/[A-Z][A-Z0-9_.]*\(/i.test(cur)) return { ok: false };

    if (cur.length >= 2 && cur.startsWith('"') && cur.endsWith('"') && !cur.slice(1, -1).includes('"')) {
        return { ok: true, value: cur.slice(1, -1) };
    }

    // 시트 참조 + 셀 주소 치환 ('시트명'!B2, Sheet2!$A$1, B2)
    let failed = false;
    cur = cur.replace(/(?:(?:'(?:[^']|'')+'|[A-Za-z0-9_가-힣]+)!)?\$?[A-Z]+\$?\d+/g, tok => {
        let targetRows = rows;
        let refPart = tok;
        const bang = tok.lastIndexOf('!');
        if (bang >= 0) {
            targetRows = findSheetRows(tok.slice(0, bang), allSheets);
            if (!targetRows) { failed = true; return '0'; }
            refPart = tok.slice(bang + 1);
        }
        const pos = parseRef(refPart);
        if (!pos) { failed = true; return '0'; }
        const res = cellVal(targetRows, pos.r, pos.c, depth + 1, allSheets);
        if (!res.ok) { failed = true; return '0'; }
        const n = toNum(res.value);
        return n !== null ? String(n) : (res.value === '' ? '0' : `"${res.value}"`);
    });
    if (failed) return { ok: false };

    if (cur.length >= 2 && cur.startsWith('"') && cur.endsWith('"') && !cur.slice(1, -1).includes('"')) {
        return { ok: true, value: cur.slice(1, -1) };
    }
    const num = evalArith(cur);
    if (num === null) return { ok: false };
    return { ok: true, value: fmtNum(num) };
}

export function evalFormula(raw, rows, depth = 0, allSheets = null) {
    const s = String(raw ?? '');
    if (!s.startsWith('=')) return { ok: true, value: s };
    return evalExpr(s.slice(1), rows, depth, allSheets);
}

export const XLSX_LIMITS = { DEFAULT_ROWS: 50, DEFAULT_COLS: 16, MAX_ROWS: 2000, MAX_COLS: 60 };

export function rangeBounds(a, b) {
    return {
        r1: Math.min(a.r, b.r),
        c1: Math.min(a.c, b.c),
        r2: Math.max(a.r, b.r),
        c2: Math.max(a.c, b.c),
    };
}

export function rangeRefText(a, b) {
    const { r1, c1, r2, c2 } = rangeBounds(a, b);
    const start = `${colLetter(c1)}${r1 + 1}`;
    return (r1 === r2 && c1 === c2) ? start : `${start}:${colLetter(c2)}${r2 + 1}`;
}

export function rangeStats(sh, bounds, displayFn) {
    const { r1, c1, r2, c2 } = bounds;
    const total = (r2 - r1 + 1) * (c2 - c1 + 1);
    if (total <= 1) return '';
    let nonEmpty = 0, numCount = 0, sum = 0;
    for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
            const v = String(displayFn(sh, r, c) ?? '').trim();
            if (!v) continue;
            nonEmpty++;
            const n = Number(v.replace(/,/g, ''));
            if (Number.isFinite(n)) { numCount++; sum += n; }
        }
    }
    const parts = [`${total}칸`];
    if (nonEmpty) parts.push(`값 ${nonEmpty}`);
    if (numCount) {
        const avg = Math.round((sum / numCount) * 100) / 100;
        const sumFmt = Math.round(sum * 1e6) / 1e6;
        parts.push(`합계 ${sumFmt.toLocaleString('ko-KR')}`, `평균 ${avg.toLocaleString('ko-KR')}`);
    }
    return parts.join(' · ');
}

// 엑셀처럼: 줄 바꿈·탭·큰따옴표가 든 칸은 큰따옴표로 묶음 (두 줄 칸이 붙여넣을 때 두 칸으로 갈라지지 않게)
function tsvCell(v) { return /[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }

export function rangeToTsv(sh, bounds, displayFn) {
    const { r1, c1, r2, c2 } = bounds;
    const lines = [];
    for (let r = r1; r <= r2; r++) {
        const cols = [];
        for (let c = c1; c <= c2; c++) cols.push(tsvCell(String(displayFn(sh, r, c) ?? '')));
        lines.push(cols.join('\t'));
    }
    return lines.join('\n');
}

export function isNumericText(s) {
    return /^-?\d+(?:\.\d+)?$/.test(String(s ?? '').trim());
}

// 칸이 '글자'로 보여야 하나: 파일에 글자로 적힌 '03'·'2026-03-02' 를 안 고쳤거나, 저장 때 글자로 들어갈 '03'(앞 0)
// → 표시 형식을 안 따르고 수식 칸과 같은 글 그대로·왼쪽 (12-21 선생님 "셀에 표시되는것과 수식창에 표시되는게 달라")
export function keepsText(sh, r, c) {
    const raw = sh.rows[r]?.[c];
    if (typeof raw !== 'string' || raw === '' || raw.startsWith('=')) return false;
    return sh.texts?.[`${r},${c}`] === raw || /^0\d/.test(raw);
}

export function normalizeSheet(sh, idx) {
    const { DEFAULT_ROWS, DEFAULT_COLS, MAX_ROWS, MAX_COLS } = XLSX_LIMITS;
    const rawRows = Array.isArray(sh.rows) && sh.rows.length ? sh.rows : [['']];
    const extraR = sh.part ? 15 : 0;
    const extraC = sh.part ? 6 : 0;
    const nrows = Math.min(MAX_ROWS, Math.max(DEFAULT_ROWS, rawRows.length + extraR));
    let maxC = DEFAULT_COLS;
    for (const r of rawRows) if (Array.isArray(r) && r.length + extraC > maxC) maxC = r.length + extraC;
    const ncols = Math.min(MAX_COLS, maxC);
    const rows = Array.from({ length: nrows }, (_, r) => {
        const src = Array.isArray(rawRows[r]) ? rawRows[r] : [];
        return Array.from({ length: ncols }, (_, c) => (src[c] == null ? '' : String(src[c])));
    });
    const colWidths = {};
    for (const [k, w] of Object.entries(sh.cols || {})) {
        const px = Math.max(56, Math.min(360, Math.round(Number(w) * 8 + 14)));
        if (Number.isFinite(px)) colWidths[Number(k)] = px;
    }
    return {
        name: sh.name || `Sheet${idx + 1}`,
        part: sh.part || '',
        rows,
        merges: Array.isArray(sh.merges) ? sh.merges.map(m => [...m]) : [],
        fills: { ...(sh.fills || {}) },
        styles: { ...(sh.styles || {}) },
        cached: { ...(sh.cached || {}) },
        texts: { ...(sh.texts || {}) },   // 숫자처럼 보이는 글자 칸 — 안 고쳤으면 글 그대로·왼쪽 (12-21)
        lockedSet: new Set(sh.locked || []),
        colWidths,
        truncated: !!sh.truncated,
        // X2: 칸·줄·열 서식 번호, 바꾼 서식, 숨긴 줄·열, 줄 높이(px)
        xf: { ...(sh.xf || {}) }, rowXf: { ...(sh.rowXf || {}) }, colXf: { ...(sh.colXf || {}) }, fmt: {},
        hiddenRows: new Set(sh.hiddenRows || []), hiddenCols: new Set(sh.hiddenCols || []), rowHt: { ...(sh.rowHt || {}) },
        freeze: Array.isArray(sh.freeze) ? sh.freeze.map(Number) : [0, 0],   // X3 틀 고정 [줄, 열]
    };
}

export function snapshotOrig(sheets) {
    const map = new Map();
    for (const sh of sheets) {
        const cellMap = new Map();
        for (let r = 0; r < sh.rows.length; r++) {
            for (let c = 0; c < sh.rows[r].length; c++) {
                if (sh.rows[r][c] !== '') cellMap.set(`${r},${c}`, sh.rows[r][c]);
            }
        }
        map.set(sh.part, cellMap);
    }
    return map;
}

export function collectDiffs(sheets, origSnap) {
    const diffs = [];
    for (const sh of sheets) {
        const orig = origSnap.get(sh.part) || new Map();
        const seen = new Set();
        for (let r = 0; r < sh.rows.length; r++) {
            for (let c = 0; c < sh.rows[r].length; c++) {
                const key = `${r},${c}`;
                const cur = sh.rows[r][c] ?? '';
                const prev = orig.get(key) ?? '';
                if (cur !== prev) diffs.push({ part: sh.part, r, c, v: cur });
                seen.add(key);
            }
        }
        for (const [key, prev] of orig.entries()) {
            if (!seen.has(key) && prev !== '') {
                const [r, c] = key.split(',').map(Number);
                diffs.push({ part: sh.part, r, c, v: '' });
            }
        }
    }
    return diffs;
}

// X5 검토 7: 값을 고친 저장이면, 화면이 계산할 수 있는 수식 칸의 값(cv)도 같이 보냄 — 엑셀이 다시 계산하기 전에
// 다른 프로그램(미리보기·휴대폰)이 옛 합계를 보여 주지 않게. 날짜·글로 저장된 옛 값은 건드리지 않음.
export function addCachedValues(sheets, diffs) {
    if (!diffs.some(d => 'v' in d)) return diffs;
    const byKey = new Map(diffs.filter(d => 'v' in d).map(d => [`${d.part}|${d.r},${d.c}`, d]));
    const same = (a, b) => (isNumericText(a) && isNumericText(b) ? Math.abs(Number(a) - Number(b)) < 1e-9 : a === b);
    for (const sh of sheets) {
        for (let r = 0; r < sh.rows.length; r++) {
            for (let c = 0; c < sh.rows[r].length; c++) {
                const raw = sh.rows[r][c];
                if (!raw?.startsWith('=')) continue;
                const res = evalFormula(raw, sh.rows, 0, sheets);
                if (!res.ok || String(res.value).startsWith('#')) continue;
                const val = String(res.value), d = byKey.get(`${sh.part}|${r},${c}`);
                if (d) { d.cv = val; continue; }
                const old = sh.cached[`${r},${c}`];
                if (old != null && (same(old, val) || !isNumericText(old))) continue;
                diffs.push({ part: sh.part, r, c, cv: val });
            }
        }
    }
    return diffs;
}

export function buildMergeLookup(sh) {
    const spans = new Map();
    const hidden = new Set();
    for (const [r1, c1, r2, c2] of sh.merges || []) {
        spans.set(`${r1},${c1}`, { rs: r2 - r1 + 1, cs: c2 - c1 + 1 });
        for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
                if (r !== r1 || c !== c1) hidden.add(`${r},${c}`);
            }
        }
    }
    return { spans, hidden };
}
