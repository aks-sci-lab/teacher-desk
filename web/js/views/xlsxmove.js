// 📊 엑셀 편집기 — 잘라내서 붙이기 = 칸 옮기기 (엑셀과 같은 규칙, 순수 함수: node 시험 tests/xlsxmove.test.mjs)
// 옮긴 수식의 주소는 그대로 두고, 옮긴 칸을 가리키던 주소(옮긴 수식·다른 수식·다른 시트 모두)는 새 자리를 따라감.
// 복사해 붙이기는 지금처럼 주소를 민다(xlsxref.js shiftFormula).
import { REF_RX, STR_RX, CELL_RX, colNum, colLetter, sheetKey } from './xlsxrefshift.js';

const cell = ref => { const m = CELL_RX.exec(ref); return m && { a: m[1], c: colNum(m[2]), b: m[3], r: Number(m[4]) - 1 }; };
const text = p => `${p.a}${colLetter(p.c)}${p.b}${p.r + 1}`;
const sheetText = name => (/^[A-Za-z_\u0080-\uffff][\w.\u0080-\uffff]*$/.test(name) && !/^([A-Za-z]{1,3}\d+|[Rr]\d*([Cc]\d*)?|[Cc]\d*)$/.test(name) ? name : `'${name.replace(/'/g, "''")}'`);

// 범위의 한쪽 끝만 옮겼으면 그 끝이 따라감 (SUM(A1:A5) 에서 A5 를 A7 로 옮기면 A1:A7). 아니면 null
function edge(lo, hi, from, to, d) {
    if (from <= lo && to >= lo && to < hi) return lo + d <= hi ? [lo + d, hi] : null;
    if (to >= hi && from > lo && from <= hi) return hi + d >= lo ? [lo, hi + d] : null;
    return null;
}

// mv: { src: 시트 이름, dst: 시트 이름, r1, c1, r2, c2(옮긴 네모), dr, dc }. home: 수식이 있던 시트, now: 지금 있는 시트
export function moveRefs(formula, mv, home, now = home) {
    const s = String(formula ?? '');
    if (!s.startsWith('=')) return s;
    const src = sheetKey(mv.src), same = src === sheetKey(mv.dst);
    return '=' + s.slice(1).split(STR_RX).map((part, i) => (i % 2 ? part : part.replace(REF_RX, (m, pre, ref) => {
        const from = pre ? sheetKey(pre) : sheetKey(home);
        const [x, y] = ref.split(':'), p = cell(x), q = y === undefined ? p : cell(y);
        let out = ref, to = null;
        if (from === src && p && q) {
            const lr = Math.min(p.r, q.r), hr = Math.max(p.r, q.r), lc = Math.min(p.c, q.c), hc = Math.max(p.c, q.c);
            if (lr >= mv.r1 && hr <= mv.r2 && lc >= mv.c1 && hc <= mv.c2) {
                const go = k => text({ ...k, r: k.r + mv.dr, c: k.c + mv.dc });
                out = y === undefined ? go(p) : `${go(p)}:${go(q)}`;
                to = mv.dst;
            } else if (same && y !== undefined && p.r <= q.r && p.c <= q.c) {
                const v = !mv.dc && mv.c1 <= lc && mv.c2 >= hc && edge(lr, hr, mv.r1, mv.r2, mv.dr);
                const h = !mv.dr && mv.r1 <= lr && mv.r2 >= hr && edge(lc, hc, mv.c1, mv.c2, mv.dc);
                if (v) out = `${text({ ...p, r: v[0] })}:${text({ ...q, r: v[1] })}`;
                else if (h) out = `${text({ ...p, c: h[0] })}:${text({ ...q, c: h[1] })}`;
            }
        }
        if (to === null || (same && pre)) return pre || sheetKey(home) === sheetKey(now) ? `${pre ? `${pre}!` : ''}${out}` : `${sheetText(home)}!${out}`;
        return sheetKey(to) === sheetKey(now) ? out : `${sheetText(to)}!${out}`;
    }))).join('');
}

// ── 편집기 쪽 (화면 부품은 안 씀) ──
// 잘라낸 것이 아직 '옮기는 중'인가: 잘라내기를 되돌렸거나, 이미 붙였거나, 그 사이 줄·열·시트를 바꿨으면 아님(복사처럼 붙임)
export function cutActive(ed) {
    const cut = ed.clip?.cut;
    if (!cut || ed.sheets[cut.si]?.name !== cut.name) return false;
    const at = ed.undoStack.findIndex(x => x.no === cut.no);
    return at >= 0 && !ed.undoStack.slice(at + 1).some(x => x.no === cut.done || x.kind === 'struct' || x.kind === 'sheets');
}

// 붙인 뒤 다른 수식들이 새 자리를 따라가게 고침 → 되돌리기에 넣을 묶음 [{si, entries}]. skip(si, r, c): 건드리지 않을 칸(방금 붙인 칸)
export function followMoved(sheets, mv, skip) {
    const out = [];
    sheets.forEach((sh, si) => {
        const entries = [];
        sh.rows.forEach((row, r) => row.forEach((v, c) => {
            if (typeof v !== 'string' || v[0] !== '=' || skip(si, r, c) || sh.lockedSet?.has(`${r},${c}`)) return;
            const next = moveRefs(v, mv, sh.name);
            if (next !== v) { entries.push({ r, c, prev: v }); row[c] = next; }
        }));
        if (entries.length) out.push({ si, entries });
    });
    return out;
}
