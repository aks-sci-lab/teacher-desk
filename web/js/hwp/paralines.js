// 한 문단 안에서 줄만 바꾼 곳(한컴 Shift+Enter)이 있는 칸에 글 넣기 (2026-12-24 3차 점검 A1). DOM 없음 — tests/hwp_paralines.test.mjs
// 까닭: 칸 글은 문단 사이도, 문단 안 줄 바꿈도 똑같이 '\n' 이라, i번째 줄을 i번째 문단에 넣으면 그 아래가 한 줄씩 밀림(날짜·서명 줄).
// → 새 글 줄을 옛 문단의 줄 수대로 묶고, 문단 안에서는 줄마다 견주어 고침(줄 바꿈은 그대로 둠).
export const linesIn = t => String(t || '').split('\n').length;

const len = t => [...t].length;   // 엔진은 글자 수를 코드포인트로 셈 (core.js diff 와 같음)

// olds: 옛 문단 글들, lines: 새 줄들 → 문단마다 [줄…]. 옛 문단보다 많은 줄은 하나씩 새 문단으로
export function groupLines(olds, lines) {
    const out = [];
    let at = 0;
    for (const o of olds) {
        if (at >= lines.length) break;
        out.push(lines.slice(at, at += linesIn(o)));
    }
    for (; at < lines.length; at++) out.push([lines[at]]);
    return out;
}

// 문단 하나의 옛 글을 새 줄들로 바꾸는 고침 [{ off, del, ins }] — 뒤에서부터라 차례대로 하면 자리가 안 밀림. ins 에 '\n' 은 없음 (lines 는 옛 줄 수 이하)
export function paraEdits(old, lines, diff) {
    const olds = String(old || '').split('\n'), out = [];
    let off = 0;
    olds.forEach((o, i) => {
        if (i < lines.length) { const d = diff(o, lines[i]); if (d.del || d.ins) out.push({ off: off + d.off, del: d.del, ins: d.ins }); }
        off += len(o) + 1;
    });
    const kept = len(olds.slice(0, lines.length).join('\n')), all = len(olds.join('\n'));
    if (kept < all) out.push({ off: kept, del: all - kept, ins: '' });   // 줄이 줄었으면 남는 줄은 줄 바꿈까지 지움
    return out.reverse();
}
