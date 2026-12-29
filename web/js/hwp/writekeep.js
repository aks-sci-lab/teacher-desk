// AI 글을 칸에 넣을 때 글자 모양 지키기 (2026-12-24 학교 PC 점검 8번: 일부만 빨갛던 문장이 통째로 빨갛게).
// writeSlot 은 앞뒤 같은 글자를 두고 가운데만 바꾸는데, 새 글은 바로 앞 글자 모양을 따라감 → 예시 낱말만 빨갛던 줄이면 새 문장이 모두 빨개짐.
// 지운 글에 모양이 여럿 섞여 있었으면 새 글은 그 줄에서 가장 많이 쓰던 모양으로. 지운 글이 한 모양이면(빨간 낱말만 바꿈) 그 모양.
import { writeSlot, diff } from './core.js';
import { cleanText } from './cleantext.js';
import { groupLines } from './paralines.js';
import { mark, place } from './mathtext.js';

const J = JSON.stringify;
const listOf = r => { const o = typeof r === 'string' ? JSON.parse(r) : r; return Array.isArray(o) ? o : o?.runs || []; };

function paraApi(doc, s) {   // 이 칸의 문단들: 글·모양 구간·모양 넣기
    if (s.kind === 'para') {
        const len = i => doc.getParagraphLength(s.sec, s.para + i);
        return { count: () => 1, len, text: i => (len(i) ? doc.getTextRange(s.sec, s.para + i, 0, len(i)) : ''),
            runs: i => listOf(doc.getCharShapeRuns(s.sec, s.para + i, 0, len(i))), set: (i, a, b, id) => doc.setCharShapeId(s.sec, s.para + i, a, b, id) };
    }
    const at = i => J(s.path.map((c, k) => (k === s.path.length - 1 ? { ...c, cellParaIndex: s.kind === 'cellpara' ? s.idx : i } : c)));
    const len = i => doc.getCellParagraphLengthByPath(s.sec, s.para, at(i));
    return { count: () => (s.kind === 'cellpara' ? 1 : doc.getCellParagraphCountByPath(s.sec, s.para, at(0))), len,
        text: i => (len(i) ? doc.getTextInCellByPath(s.sec, s.para, at(i), 0, len(i)) : ''),
        runs: i => listOf(doc.getCharShapeRunsInCellByPath(s.sec, s.para, at(i), 0, len(i))),
        set: (i, a, b, id) => doc.setCharShapeIdInCellByPath(s.sec, s.para, at(i), a, b, id) };
}

// 가장 많은 글자가 쓰는 모양 (띄어쓰기는 안 셈)
export function mainShape(text, runs) {
    const by = new Map();
    for (const r of runs) by.set(r.charShapeId, (by.get(r.charShapeId) || 0) + text.slice(r.startOffset, r.endOffset).replace(/\s/g, '').length);
    return [...by].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

// AI 가 쓴 수식은 진짜 수식으로(mathtext.js). known: 이 칸에 있던 수식(comment.js), math=false 면 글 그대로(미리보기)
export function writeKeep(doc, s, text, { known, math = true } = {}) {
    text = math ? mark(cleanText(text)) : cleanText(text);
    const r = writeText(doc, s, text);
    if (math) place(doc, s, text, known);
    return r;
}
function writeText(doc, s, text) {
    let before = [];
    const api = paraApi(doc, s);
    try {
        for (let i = 0, n = api.count(); i < n; i++) {
            const runs = api.runs(i), t = api.text(i);
            before.push({ text: t, runs, mixed: new Set(runs.map(r => r.charShapeId)).size > 1 });
        }
    } catch { before = []; }   // 모양을 못 읽으면 글만 넣음
    const r = writeSlot(doc, s, text);
    if (!before.some(b => b.mixed)) return r;
    const n = s.kind === 'cellpara' ? 1 : groupLines(before.map(b => b.text), String(text).split('\n')).length;
    try {
        for (let i = 0; i < n; i++) {
            const old = before[Math.min(i, before.length - 1)];
            if (!old.mixed) continue;
            const now = api.text(i);
            const d = i < before.length ? diff(old.text, now) : { off: 0, del: old.text.length, ins: now };
            const used = new Set(old.runs.filter(x => x.startOffset < d.off + d.del && x.endOffset > d.off).map(x => x.charShapeId));
            if (!d.ins || !used.size) continue;
            const id = used.size === 1 ? [...used][0] : mainShape(old.text, old.runs);
            if (id != null) api.set(i, d.off, d.off + d.ins.length, id);
        }
    } catch { /* 글은 들어갔으니 모양만 그대로 */ }
    return r;
}
