// 표 계산식(블록 합계 등)의 칸 주소를 줄·칸이 바뀐 만큼 옮기기 (2026-12-24, 줄을 넣거나 지우면 합계가 조용히 틀리던 것)
// - 엔진은 줄·칸을 넣고 지워도 '=SUM(C2:C4)' 글을 그대로 둠 → 표 모양을 바꾸는 곳(cellblock.js tableApi·rowcol.js·rowdel.js·tablecheck.js·tableplan.js)이 바꾼 뒤 moved 를 부름.
// - 넣기: 범위 안은 늘리고 뒤는 밀기. 계산 결과 칸이 범위 밖(합계 줄)이면 범위 바로 위·바로 아래에 넣은 줄도 범위에 넣음(합계 줄 바로 위에 새 학생을 넣는 일이 가장 많음).
// - 지우기: 범위에서 빼기. 계산할 칸이 모두 없어지면 계산식을 없앰(옛 합계 숫자가 남지 않게 글도 비움).
// 본문 표만 (엔진에 표 속 표 계산식 판이 없음). DOM 없음 → tests/hwp_formulas.test.mjs
const col = s => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const colName = c => (c >= 26 ? colName(Math.floor(c / 26) - 1) : '') + String.fromCharCode(65 + (c % 26));

// 칸 주소 하나 또는 범위. 뒤에 '(' 가 오면 함수 이름(LOG10). '?' 는 한컴의 '이 줄·이 칸'
const REF = /(?<![A-Za-z0-9])([A-Za-z]{1,3}|\?)(\d+|\?)(?::([A-Za-z]{1,3}|\?)(\d+|\?))?(?![A-Za-z0-9(])/g;

// 계산식 글의 칸 주소마다 fn(처음, 끝, 범위인지) → [새 처음, 새 끝] 또는 null(모두 없어짐). axis = 'row' | 'col'. 없어진 주소가 있으면 null 을 돌려줌
export function mapRefs(text, axis, fn) {
    let gone = false;
    const out = text.replace(REF, (m, c1, r1, c2, r2) => {
        const a = axis === 'row' ? r1 : c1, b = c2 == null ? a : axis === 'row' ? r2 : c2;
        if (a === '?' || b === '?') return m;
        const no = axis === 'row' ? s => +s - 1 : col, name = axis === 'row' ? n => String(n + 1) : colName;
        const [x, y] = [no(a), no(b)].sort((p, q) => p - q), to = fn(x, y, c2 != null);
        if (!to) { gone = true; return m; }
        if (to[0] === x && to[1] === y) return m;
        const cell = n => (axis === 'row' ? c => c + name(n) : (_, r) => name(n) + r);
        if (c2 == null) return cell(to[0])(c1, r1);
        return `${cell(to[0])(c1, r1)}:${cell(to[1])(c2, r2)}`;
    });
    return gone ? null : out;
}

// 넣기: at 번째(0부터) 앞에 n 줄. me = 넣기 전 계산식 칸의 줄. edge: 'near' 바로 위·아래에 넣은 줄도 / 'end' 칸 나누기(at 바로 앞 줄이 여러 줄로) / '' 밀기만
export const inserted = (at, n, me, edge = 'near') => (s, e, range) => {
    const near = edge === 'near' && range && (me < s || me > e);
    return [at <= s && !(near && at === s) ? s + n : s, at <= e || (at === e + 1 && (near || (edge === 'end' && range))) ? e + n : e];
};
// 지우기: lo ~ hi 줄
export const deleted = (lo, hi) => (s, e) => {
    const left = Math.max(0, Math.min(e, lo - 1) - s + 1), right = Math.max(0, e - Math.max(s, hi + 1) + 1);
    if (!left && !right) return null;
    const from = s < lo ? s : s <= hi ? lo : s - (hi - lo + 1);
    return [from, from + left + right - 1];
};

// 이 표의 계산식들 [{ cellIdx, formula, fmt }]
export function formulasIn(doc, sec, pp, ctrl) {
    if (typeof doc.getFieldList !== 'function') return [];
    let list = [];
    try { list = JSON.parse(doc.getFieldList()); } catch { return []; }
    return list.filter(f => f.fieldType === 'formula' && f.location?.path?.length === 1 && f.location.sectionIndex === sec && f.location.paraIndex === pp && f.location.path[0].controlIndex === ctrl)
        .map(f => { const [formula, rest = ''] = f.command.split('??'); return { cellIdx: f.location.path[0].cellIndex, formula, fmt: rest.split(';;')[0] || '%g' }; });
}

// 칸 글을 바꾼 뒤 그 칸을 쓰는 계산식만 다시 (AI 글 넣기·칸 고치기 — core.js writeSlot)
export function recount(doc, sec, pp, ctrl, cellIdx) {
    if (typeof doc.recalculateTableFormulas !== 'function') return;
    try { doc.recalculateTableFormulas(sec, pp, ctrl, cellIdx, true); } catch { /* 계산식 없음 */ }
}

function rewrite(doc, sec, pp, ctrl, axis, change, keepText = false) {
    const list = formulasIn(doc, sec, pp, ctrl);
    if (!list.length) return 0;
    const cells = JSON.parse(doc.getTableCellBboxes(sec, pp, ctrl, 0));
    let n = 0;
    for (const f of list) {
        const k = cells.find(c => c.cellIdx === f.cellIdx), fn = k && change(axis === 'row' ? k.row : k.col);
        if (!fn) continue;
        const to = mapRefs(f.formula, axis, fn);
        if (to === f.formula) continue;
        n++;
        try {
            if (to != null) { doc.setTableCellFormula(sec, pp, ctrl, f.cellIdx, to, f.fmt); continue; }
            doc.removeTableCellFormulas(sec, pp, ctrl, f.cellIdx);
            if (!keepText) doc.deleteTextInCell(sec, pp, ctrl, f.cellIdx, 0, 0, doc.getCellParagraphLength(sec, pp, ctrl, f.cellIdx, 0));
        } catch { /* 엔진이 모르는 계산식은 그대로 */ }
    }
    try { doc.recalculateTableFormulas(sec, pp, ctrl, -1, true); } catch { /* 그대로 */ }
    return n;
}

// 줄·칸을 넣거나(n > 0: at 앞에 n 개) 지운(n < 0: at 부터 -n 개) 뒤에 부름
export const moved = (doc, sec, pp, ctrl, axis, at, n, edge = 'near') => (!n ? 0 : rewrite(doc, sec, pp, ctrl, axis,
    me => (n > 0 ? inserted(at, n, me >= at + n ? me - n : me, edge) : deleted(at, at - n - 1))));
// 칸을 rows 줄 × cols 칸으로 나눈 뒤: 나눈 칸의 줄·칸이 여러 줄·칸이 된 셈 (b = 나눈 범위, before·after = 앞뒤 표 크기)
export function cellsSplit(doc, sec, pp, ctrl, b, before, after) {
    for (const [axis, lo, hi, n] of [['row', b.r1, b.r2, after.rows - before.rows], ['col', b.c1, b.c2, after.cols - before.cols]]) {
        const each = n / (hi - lo + 1);
        if (n > 0 && !Number.isInteger(each)) moved(doc, sec, pp, ctrl, axis, hi + 1, n, 'end');   // 합친 칸이 섞임
        else if (n > 0) for (let i = hi; i >= lo; i--) moved(doc, sec, pp, ctrl, axis, i + 1, each, 'end');
    }
}
// 표를 at 줄에서 나눈 뒤: 위 표는 아래 줄이, 아래 표는 위 줄이 없어진 셈. 계산할 칸이 모두 저쪽 표에 있으면 숫자는 보통 글로 남김
export function tableSplit(doc, sec, pp, ctrl, backPp, at, rows) {
    rewrite(doc, sec, pp, ctrl, 'row', () => deleted(at, rows - 1), true);
    rewrite(doc, sec, backPp, 0, 'row', () => deleted(0, at - 1), true);
}
// 아래 표를 붙인 뒤: 붙은 줄(위 표 줄 수 = rows 부터)의 계산식만 밀기
export const tableJoined = (doc, sec, pp, ctrl, rows) => rewrite(doc, sec, pp, ctrl, 'row', me => (me >= rows ? inserted(0, rows, 0, '') : null));
