// 📊 엑셀 편집기 [댓글로 고치기] 계산 (화면 없음, node 시험 tests/xlsxcomment.test.mjs). 화면은 xlsxcomment.js, 댓글 칸은 ../edkit/comments.js.
// 댓글이 걸린 곳 = 칸 [{ sheet: 시트 이름, r, c, text: 고칠 때 보이는 글 }]
import { buildMergeLookup, colLetter, isNumericText, evalCell, Book } from './xlsxcalc.js';
import { move, MAX_ROW, MAX_COL } from './xlsxrefshift.js';

export const refOf = t => `${colLetter(t.c)}${t.r + 1}`;

// 고른 네모 → 칸들. 가린 줄·열, 병합으로 숨은 칸, 배열 수식(잠금) 칸은 빼고, 쓰인 자리 아래·오른쪽 빈 칸은 줄·열을 통째로 골랐을 때만 뺌
export function cellsOf(sh, b, textAt) {
    const { hidden } = buildMergeLookup(sh), W = sh.rows[0].length, H = sh.rows.length;
    let { r2, c2 } = b;
    if (b.r1 === 0 && r2 === H - 1) while (r2 > 0 && sh.rows[r2].every(v => v === '')) r2--;
    if (b.c1 === 0 && c2 === W - 1) while (c2 > 0 && sh.rows.every(row => row[c2] === '')) c2--;
    const out = [];
    let locked = 0;
    for (let r = b.r1; r <= r2; r++) {
        if (sh.hiddenRows?.has(r) || sh.filterHidden?.has(r)) continue;
        for (let c = b.c1; c <= c2; c++) {
            if (sh.hiddenCols?.has(c) || hidden.has(`${r},${c}`)) continue;
            if (sh.lockedSet?.has(`${r},${c}`)) { locked++; continue; }
            out.push({ sheet: sh.name, r, c, text: textAt(r, c) });
        }
    }
    return { cells: out, locked };
}

const words = v => v !== '' && !v.startsWith('=') && !isNumericText(v);

// 칸이 든 표: 위아래로 이어진(통째로 빈 줄이 없는) 줄들과 거기 쓰인 열. 가운데 빈 열이 있어도 한 표로 봄(채울 합계 열 등)
function block(sh, r) {
    const used = rr => sh.rows[rr]?.some(v => v !== '');
    let r1 = r, r2 = r, c1 = Infinity, c2 = -1;
    while (used(r1 - 1)) r1--;
    while (used(r2 + 1)) r2++;
    for (let rr = r1; rr <= r2; rr++) sh.rows[rr].forEach((v, c) => { if (v !== '') { c1 = Math.min(c1, c); c2 = Math.max(c2, c); } });
    return { r1, r2, c1: Math.min(c1, sh.rows[0].length - 1), c2: Math.max(c2, 0) };
}

// 이어진 표의 머리글 줄: 위에서부터 글자 칸이 둘 넘는 첫 줄 (맨 위 제목 한 칸은 지나침)
function headRow(sh, reg) {
    for (let r = reg.r1; r <= reg.r2; r++) {
        let n = 0;
        for (let c = reg.c1; c <= reg.c2; c++) if (words(sh.rows[r][c])) n++;
        if (n >= 2 || (n === 1 && reg.c1 === reg.c2)) return r;
    }
    return -1;
}

// AI 에게 알려 줄 자리: 그 칸의 줄 이름·열 이름, 그리고 표의 머리글 한 줄(수식을 쓸 때 열을 알게)
export function headsOf(sh, t) {
    const reg = block(sh, t.r), h = headRow(sh, reg), row = [];
    for (let c = reg.c1; c < t.c && row.length < 2; c++) { const v = sh.rows[t.r][c]; if (v !== '' && !v.startsWith('=')) row.push(v.slice(0, 40)); }
    const top = h >= 0 && h < t.r ? sh.rows[h][t.c].slice(0, 40) : '';
    const heads = [];
    if (h >= 0) for (let c = reg.c1; c <= reg.c2; c++) if (sh.rows[h][c] !== '') heads.push(`${colLetter(c)}=${sh.rows[h][c].slice(0, 30)}`);
    return { row: h === t.r ? '' : row.join(' '), top, about: heads.length ? `${h + 1}줄 머리글 ${heads.join(', ')}. 표는 ${h + 1}~${reg.r2 + 1}줄` : '' };
}

// AI 가 준 글을 칸에 넣어도 되는지 → { texts, note }. 수식은 값으로 바꾸지 않고, 숫자가 글자로 바뀌거나 다른 수식이 깨지면 알림
export function check(sheets, targets, old, texts) {
    const kept = [], toText = [], out = texts.map((t, i) => {
        if (old[i].startsWith('=') && !t.startsWith('=')) { kept.push(refOf(targets[i])); return old[i]; }
        if (t !== old[i] && isNumericText(old[i]) && t !== '' && !t.startsWith('=') && !isNumericText(t.replace(/,(?=\d{3})/g, '').replace(/%$/, ''))) toText.push(refOf(targets[i]));
        return t;
    });
    const list = a => a.slice(0, 5).join(', ') + (a.length > 5 ? ` 등 ${a.length}칸` : '');
    const note = [];
    if (kept.length) note.push(`수식이 든 칸은 그대로 두었어요 (${list(kept)}).`);
    if (toText.length) note.push(`숫자였던 칸이 글자가 돼요 (${list(toText)}). 합계 같은 수식에서 빠질 수 있어요.`);
    const bad = broken(sheets, targets, old, out);
    if (bad.length) note.push(`넣으면 수식에 오류가 나요 (${list(bad)}).`);
    return { texts: out, note: note.join(' ') };
}

// 넣어 본 셈으로 새로 오류(#VALUE! 등)가 나는 수식 칸
function broken(sheets, targets, old, texts) {
    const next = sheets.map(s => ({ ...s, rows: [...s.rows] }));
    let any = false;
    targets.forEach((t, i) => {
        if (texts[i] === old[i]) return;
        const s = next.find(x => x.name === t.sheet);
        if (!s) return;
        s.rows[t.r] = [...s.rows[t.r]]; s.rows[t.r][t.c] = texts[i]; any = true;
    });
    if (!any) return [];
    const err = v => v.ok && /^#/.test(String(v.value)), A = new Book(sheets), B = new Book(next), out = [];
    next.forEach((s, si) => s.rows.forEach((row, r) => row.forEach((v, c) => {
        if (!v.startsWith('=') || !err(evalCell(B, s, r, c))) return;
        const was = sheets[si].rows[r]?.[c] ?? '';
        if (!(was.startsWith('=') && err(evalCell(A, sheets[si], r, c)))) out.push(`${next.length > 1 ? `${s.name} ` : ''}${refOf({ r, c })}`);
    })));
    return out;
}

// 줄·열을 넣거나 지운 뒤 칸 자리 (지워졌으면 null)
export function shifted(t, sheet, axis, at, n) {
    if (t.sheet !== sheet) return t;
    const j = axis === 'row' ? move(t.r, at, n, MAX_ROW) : move(t.c, at, n, MAX_COL);
    return j === null ? null : axis === 'row' ? { ...t, r: j } : { ...t, c: j };
}
