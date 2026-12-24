// 📊 엑셀 편집기 X6 — 줄·열을 넣거나 지울 때 주소 밀기 (서버 desk/xlsxrefshift.py 와 같은 규칙, 시험 표 tests/xlsx_shift_cases.json)
// 넣기(n>0): at(0부터)과 그 뒤가 n 만큼 밀림, 범위 안쪽이면 늘어남. 지우기(n<0): 사라진 칸은 #REF!, 범위는 줆.
export const MAX_ROW = 1048575, MAX_COL = 16383;

export const STR_RX = /("(?:[^"]|"")*")/;
const SHEET = "(?:'(?:[^']|'')+'|[A-Za-z_\\u0080-\\uffff][\\w.\\u0080-\\uffff]*)";
const CELL = '\\$?[A-Z]{1,3}\\$?\\d+';
export const REF_RX = new RegExp(`(?<![\\w.$'\\u0080-\\uffff])(?:(${SHEET})!)?((?:${CELL})(?::(?:${CELL}))?|\\$?[A-Z]{1,3}:\\$?[A-Z]{1,3}|\\$?\\d+:\\$?\\d+)(?![\\w(!\\u0080-\\uffff])`, 'g');
export const CELL_RX = /^(\$?)([A-Z]{1,3})(\$?)(\d+)$/;

export function colNum(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; }
export function colLetter(i) { let s = '', n = i + 1; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }

export function sheetKey(name) {
    let s = String(name || '');
    if (s.startsWith("'") && s.endsWith("'")) s = s.slice(1, -1).replace(/''/g, "'");
    return s.toLowerCase();
}

export function move(i, at, n, limit) {
    if (n > 0) { const j = i >= at ? i + n : i; return j <= limit ? j : null; }
    const k = -n;
    if (i < at) return i;
    if (i >= at + k) return i - k;
    return null;
}

export function moveSpan(a, b, at, n, limit) {
    if (n > 0) {
        if (a >= at && a + n > limit) return null;
        return [a >= at ? a + n : a, Math.min(b >= at ? b + n : b, limit)];
    }
    const k = -n;
    const na = a < at ? a : (a >= at + k ? a - k : at);
    const nb = b < at ? b : (b >= at + k ? b - k : at - 1);
    return nb < na ? null : [na, nb];
}

const cell = ref => { const m = CELL_RX.exec(ref); return [m[1], colNum(m[2]), m[3], Number(m[4]) - 1]; };

export function shiftRef(ref, axis, at, n) {
    const row = axis === 'row', limit = row ? MAX_ROW : MAX_COL;
    const [x, y] = ref.split(':');
    if (y !== undefined && CELL_RX.test(x) && CELL_RX.test(y)) {
        let [a1, c1, a2, r1] = cell(x), [b1, c2, b2, r2] = cell(y);
        const sp = row ? moveSpan(r1, r2, at, n, limit) : moveSpan(c1, c2, at, n, limit);
        if (!sp) return '#REF!';
        if (row) [r1, r2] = sp; else [c1, c2] = sp;
        return `${a1}${colLetter(c1)}${a2}${r1 + 1}:${b1}${colLetter(c2)}${b2}${r2 + 1}`;
    }
    if (y !== undefined) {
        const isRows = /^\d+$/.test(x.replace(/^\$/, ''));
        if (isRows !== row) return ref;
        const da = x.startsWith('$'), db = y.startsWith('$'), u = x.replace(/^\$/, ''), v = y.replace(/^\$/, '');
        const sp = moveSpan(row ? Number(u) - 1 : colNum(u), row ? Number(v) - 1 : colNum(v), at, n, limit);
        if (!sp) return '#REF!';
        const f = row ? (k => String(k + 1)) : colLetter;
        return `${da ? '$' : ''}${f(sp[0])}:${db ? '$' : ''}${f(sp[1])}`;
    }
    let [d1, c, d2, r] = cell(ref);
    if (row) r = move(r, at, n, limit); else c = move(c, at, n, limit);
    if (r === null || c === null) return '#REF!';
    return `${d1}${colLetter(c)}${d2}${r + 1}`;
}

// 수식 글(= 없이)에서 sheet 를 가리키는 주소만 밂. home: 이 수식이 그 시트 안에 있음
export function shiftFormulaRefs(text, sheet, home, axis, at, n) {
    const key = sheetKey(sheet);
    return String(text ?? '').split(STR_RX).map((p, i) => (i % 2 ? p : p.replace(REF_RX, (m, pre, ref) => {
        if (pre ? sheetKey(pre) !== key : !home) return m;
        const out = shiftRef(ref, axis, at, n);
        return pre ? `${pre}!${out}` : out;
    }))).join('');
}
