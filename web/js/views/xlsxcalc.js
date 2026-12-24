// 엑셀 편집기 셈 도우미 — 수식 계산(읽기·셈은 xlsxeval.js, 함수는 xlsxfuncs.js), 범위 글, 저장할 차이
// 계산할 수 있는 수식은 { ok: true, value } 로, 못 하는 수식은 { ok: false } 로 돌려줍니다.
// 화면은 { ok: false } 일 때 파일에 저장된 값(<v>)을 대신 보여 줍니다.

import { Book, Eval, parseFormula, safeEval, dateToSerial, colNum, keepsText } from './xlsxeval.js';

export { Book, keepsText };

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
    return { r: parseInt(m[2], 10) - 1, c: colNum(m[1]) };
}

// 수식 글 하나 계산 (칸 자리를 모름 — 같은 줄 값 찾기는 못 함)
export function evalFormula(raw, rows, allSheets = null) {
    const s = String(raw ?? '');
    if (!s.startsWith('=')) return { ok: true, value: s };
    const sh = allSheets?.find(x => x.rows === rows) || { name: '', rows };
    return safeEval(() => new Eval(new Book(allSheets || [sh]), sh, null, null).result(parseFormula(s)));
}

// 칸 하나 계산. book(new Book(sheets))을 같이 쓰면 이미 셈한 칸을 다시 셈하지 않음 — 값이 바뀌면 새 book
export function evalCell(book, sh, r, c) { return safeEval(() => book.cell(sh, r, c)); }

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

// 필터로 가린 줄은 뺀 줄 번호 — 복사·합계는 엑셀처럼 보이는 줄만 (손으로 숨긴 줄은 엑셀도 넣음)
export function shownRows(sh, r1, r2) {
    const out = [];
    for (let r = r1; r <= r2; r++) if (!sh.filterHidden?.has(r)) out.push(r);
    return out;
}

export function rangeStats(sh, bounds, displayFn) {
    const { r1, c1, r2, c2 } = bounds;
    const total = shownRows(sh, r1, r2).length * (c2 - c1 + 1);
    if (total <= 1) return '';
    let nonEmpty = 0, numCount = 0, sum = 0;
    for (let r = r1; r <= r2; r++) {
        if (sh.filterHidden?.has(r)) continue;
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
    for (const r of shownRows(sh, r1, r2)) {
        const cols = [];
        for (let c = c1; c <= c2; c++) cols.push(tsvCell(String(displayFn(sh, r, c) ?? '')));
        lines.push(cols.join('\t'));
    }
    return lines.join('\n');
}

export function isNumericText(s) {
    return /^-?\d+(?:\.\d+)?$/.test(String(s ?? '').trim());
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
        names: { ...(sh.names || {}) }, recalc: !!sh.recalc,   // 이름 정의 {소문자 이름: 글}, 저장된 수식 값이 옛 값일 수 있음
        lockedSet: new Set(sh.locked || []),
        colWidths,
        truncated: !!sh.truncated, readRows: rawRows.length, readCols: Math.max(...rawRows.map(r => r?.length || 0)),   // 다 못 읽은 시트는 읽은 데까지만 셈
        // X2: 칸·줄·열 서식 번호, 바꾼 서식, 숨긴 줄·열, 줄 높이(px)
        xf: { ...(sh.xf || {}) }, rowXf: { ...(sh.rowXf || {}) }, colXf: { ...(sh.colXf || {}) }, fmt: {},
        hiddenRows: new Set(sh.hiddenRows || []), hiddenCols: new Set(sh.hiddenCols || []), rowHt: { ...(sh.rowHt || {}) },
        freeze: Array.isArray(sh.freeze) ? sh.freeze.map(Number) : [0, 0],   // X3 틀 고정 [줄, 열]
        // 인쇄 설정(desk/xlsxprint.py)과 종이에 쓸 원래 열 너비 — 화면용 colWidths 는 56~360px 로 줄이고 늘린 값
        print: { ...(sh.print || {}), colW: { ...(sh.cols || {}) } }, sheetHidden: !!sh.hidden,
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
// 다른 프로그램(미리보기·휴대폰)이 옛 합계를 보여 주지 않게. 바뀐 칸만. 배열 수식 칸은 그대로.
export function addCachedValues(sheets, diffs) {
    if (!diffs.some(d => 'v' in d)) return diffs;
    const byKey = new Map(diffs.filter(d => 'v' in d).map(d => [`${d.part}|${d.r},${d.c}`, d]));
    const same = (a, b) => {
        if (a === b) return true;
        const x = isNumericText(a) ? Number(a) : dateToSerial(a);   // 날짜 칸의 옛 값은 '2026-03-02' 로 옴
        return x !== null && isNumericText(b) && Math.abs(x - Number(b)) < 1e-9;
    };
    const book = new Book(sheets);
    for (const sh of sheets) {
        for (let r = 0; r < sh.rows.length; r++) {
            for (let c = 0; c < sh.rows[r].length; c++) {
                if (!sh.rows[r][c]?.startsWith('=') || sh.lockedSet?.has(`${r},${c}`)) continue;
                const res = evalCell(book, sh, r, c);
                if (!res.ok) continue;
                const val = res.value, d = byKey.get(`${sh.part}|${r},${c}`);
                if (d) { d.cv = val; continue; }
                const old = sh.cached[`${r},${c}`];
                if (old != null && same(old, val)) continue;
                diffs.push({ part: sh.part, r, c, cv: val });
            }
        }
    }
    return diffs;
}

// 새 엑셀: 수식 칸마다 셈한 값 (다시 셈하지 않는 곳 — 제한된 보기·미리보기 — 에서 빈칸으로 보이지 않게)
export function formulaValues(sheets, partOf) {
    const book = new Book(sheets), out = [];
    sheets.forEach((sh, i) => sh.rows.forEach((row, r) => row.forEach((v, c) => {
        if (!v.startsWith('=')) return;
        const res = evalCell(book, sh, r, c);
        if (res.ok) out.push({ part: partOf(i), r, c, cv: res.value });
    })));
    return out;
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
