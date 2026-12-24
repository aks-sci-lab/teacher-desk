// 📊 엑셀 편집기 X6b — 줄·열 넣기/지우기를 화면 자료(시트 모델)에 적용 (순수 함수, node 시험 tests/xlsxstruct.test.mjs)
// 서버(desk/xlsxshift.py)가 원본 파일에 하는 일과 같은 규칙: 칸·수식(다른 시트 것도)·병합·틀 고정·숨김·줄 높이·열 너비·서식 번호.
// 저장 기준(origSnap·fmtSaved·layoutSaved)도 같이 밀어서, 저장 때는 '민 뒤' 바뀐 칸만 차이로 보냄.
import { shiftFormulaRefs, move, moveSpan, MAX_ROW, MAX_COL } from './xlsxrefshift.js';

const limitOf = axis => (axis === 'row' ? MAX_ROW : MAX_COL);

export function shiftValue(v, sheetName, home, axis, at, n) {
    const s = String(v ?? '');
    return s.startsWith('=') ? '=' + shiftFormulaRefs(s.slice(1), sheetName, home, axis, at, n) : s;
}

function moveKey(key, axis, at, n) {
    const [r, c] = key.split(',').map(Number);
    if (axis === 'row') { const j = move(r, at, n, MAX_ROW); return j === null ? null : `${j},${c}`; }
    const j = move(c, at, n, MAX_COL);
    return j === null ? null : `${r},${j}`;
}

// {"r,c": 값} → 민 자리
export function moveCells(obj, axis, at, n) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) { const nk = moveKey(k, axis, at, n); if (nk) out[nk] = v; }
    return out;
}

// {"번호": 값} (줄 높이·열 너비·줄 서식) → 민 자리
export function moveIndex(obj, at, n, limit) {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) { const j = move(Number(k), at, n, limit); if (j !== null) out[j] = v; }
    return out;
}

const moveSet = (set, at, n, limit) => new Set([...set].map(i => move(Number(i), at, n, limit)).filter(i => i !== null));
const moveKeySet = (set, axis, at, n) => new Set([...set].map(k => moveKey(k, axis, at, n)).filter(Boolean));

export function moveMerges(merges, axis, at, n) {
    const out = [];
    for (const [r1, c1, r2, c2] of merges || []) {
        const sp = axis === 'row' ? moveSpan(r1, r2, at, n, MAX_ROW) : moveSpan(c1, c2, at, n, MAX_COL);
        if (!sp) continue;
        const m = axis === 'row' ? [sp[0], c1, sp[1], c2] : [r1, sp[0], r2, sp[1]];
        if (m[0] === m[2] && m[1] === m[3]) continue;   // 한 칸만 남으면 병합 풂 (서버와 같음)
        out.push(m);
    }
    return out;
}

export function moveFreeze(freeze, axis, at, n) {
    const f = [...(freeze || [0, 0])], i = axis === 'row' ? 0 : 1;
    if (f[i] > 0) { const sp = moveSpan(0, f[i] - 1, at, n, limitOf(axis)); f[i] = sp ? sp[1] + 1 : 0; }
    return f;
}

// 인쇄 영역·제목 줄·쪽 나눔·원래 크기도 같이 (안 옮기면 저장 전 인쇄에서 한 줄씩 어긋남)
export function movePrint(p, axis, at, n) {
    if (!p) return p;
    const L = limitOf(axis), row = axis === 'row', out = { ...p };
    out.area = (p.area || []).map(([r1, c1, r2, c2]) => {
        const sp = row ? moveSpan(r1, r2, at, n, L) : moveSpan(c1, c2, at, n, L);
        return sp && (row ? [sp[0], c1, sp[1], c2] : [r1, sp[0], r2, sp[1]]);
    }).filter(Boolean);
    const title = row ? 'titleRows' : 'titleCols', brk = row ? 'rowBreaks' : 'colBreaks', size = row ? 'rowPt' : 'colW';
    if (p[title]) out[title] = moveSpan(p[title][0], p[title][1], at, n, L);
    out[brk] = [...moveSet(p[brk] || [], at, n, L)];
    out[size] = moveIndex(p[size], at, n, L);
    return out;
}

function moveLayout(s, axis, at, n) {
    const L = limitOf(axis), row = axis === 'row';
    return {
        ...s,
        colWidths: row ? { ...s.colWidths } : moveIndex(s.colWidths, at, n, L),
        rowHt: row ? moveIndex(s.rowHt, at, n, L) : { ...s.rowHt },
        hiddenRows: row ? [...moveSet(s.hiddenRows, at, n, L)] : [...s.hiddenRows],
        hiddenCols: row ? [...s.hiddenCols] : [...moveSet(s.hiddenCols, at, n, L)],
        merges: moveMerges(s.merges, axis, at, n),
        freeze: moveFreeze(s.freeze, axis, at, n),
    };
}

// 넣은 줄(열)은 위 줄(왼쪽 열)의 모양을 따름 — 엑셀처럼, 숨김은 안 따름
function inherit(sh, axis, at, n) {
    if (n <= 0 || at <= 0) return;
    const row = axis === 'row', src = at - 1;
    const copyIdx = (obj, key) => { if (obj && obj[src] != null) for (let k = 0; k < n; k++) obj[at + k] = obj[src]; };
    copyIdx(row ? sh.rowHt : sh.colWidths);
    copyIdx(row ? sh.rowXf : sh.colXf);
    if (sh.layoutSaved) copyIdx(row ? sh.layoutSaved.rowHt : sh.layoutSaved.colWidths);
    const width = row ? sh.rows[0].length : sh.rows.length;
    for (let i = 0; i < width; i++) {
        const from = row ? `${src},${i}` : `${i},${src}`;
        for (let k = 0; k < n; k++) {
            const to = row ? `${at + k},${i}` : `${i},${at + k}`;
            if (sh.xf[from] != null) sh.xf[to] = sh.xf[from];
            if (sh.fmt[from]) sh.fmt[to] = JSON.parse(JSON.stringify(sh.fmt[from]));
        }
    }
}

// sheets[idx] 에 줄·열 넣기(n>0)/지우기(n<0). origSnap(Map part → Map "r,c" → 원래 글)도 같이 밂.
// rows 크기는 그대로 둠(넣으면 끝의 빈 줄·열을 버리고, 지우면 끝에 빈 줄·열을 붙임) — 넘치면 false.
export function canShift(sh, axis, at, n) {
    if (n >= 0) {
        const tail = axis === 'row' ? sh.rows.slice(-n) : sh.rows.map(r => r.slice(-n));
        return tail.every(r => r.every(v => v === ''));
    }
    return true;
}

export function shiftModel(sheets, idx, axis, at, n, origSnap) {
    const sh = sheets[idx], name = sh.name, row = axis === 'row', L = limitOf(axis);
    sheets.forEach((s, i) => {
        for (const r of s.rows) for (let c = 0; c < r.length; c++) if (r[c].startsWith('=')) r[c] = shiftValue(r[c], name, i === idx, axis, at, n);
        if (s.names) s.names = Object.fromEntries(Object.entries(s.names).map(([k, v]) => [k, shiftFormulaRefs(v, name, false, axis, at, n)]));
        const snap = origSnap?.get(s.part);
        if (snap && origSnap) {
            const next = new Map();
            for (const [k, v] of snap) {
                const nk = i === idx ? moveKey(k, axis, at, n) : k;
                if (nk) next.set(nk, shiftValue(v, name, i === idx, axis, at, n));
            }
            origSnap.set(s.part, next);
        }
    });
    const W = sh.rows[0].length, H = sh.rows.length;
    if (row) {
        if (n > 0) { sh.rows.splice(at, 0, ...Array.from({ length: n }, () => Array(W).fill(''))); sh.rows.length = H; }
        else { sh.rows.splice(at, -n); while (sh.rows.length < H) sh.rows.push(Array(W).fill('')); }
    } else {
        for (const r of sh.rows) {
            if (n > 0) { r.splice(at, 0, ...Array(n).fill('')); r.length = W; }
            else { r.splice(at, -n); while (r.length < W) r.push(''); }
        }
    }
    for (const f of ['fills', 'styles', 'cached', 'texts', 'xf', 'fmt', 'fmtSaved']) if (sh[f]) sh[f] = moveCells(sh[f], axis, at, n);
    sh.lockedSet = moveKeySet(sh.lockedSet || new Set(), axis, at, n);
    if (row) { sh.rowXf = moveIndex(sh.rowXf, at, n, L); sh.rowHt = moveIndex(sh.rowHt, at, n, L); sh.hiddenRows = moveSet(sh.hiddenRows, at, n, L); }
    else { sh.colXf = moveIndex(sh.colXf, at, n, L); sh.colWidths = moveIndex(sh.colWidths, at, n, L); sh.hiddenCols = moveSet(sh.hiddenCols, at, n, L); }
    sh.merges = moveMerges(sh.merges, axis, at, n);
    sh.freeze = moveFreeze(sh.freeze, axis, at, n);
    sh.print = movePrint(sh.print, axis, at, n);
    if (sh.layoutSaved) sh.layoutSaved = moveLayout(sh.layoutSaved, axis, at, n);
    inherit(sh, axis, at, n);
}
