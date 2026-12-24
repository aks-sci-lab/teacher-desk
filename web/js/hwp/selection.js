// 한글 편집기 드래그 선택 범위 (0.6.67, 선생님 "드래그 기능도 없어"):
// 두 자리(anchor, caret) 사이의 선택 사각형·글자 읽기·범위 지우기·범위 글자 모양 바꾸기·단어/문단/전체 선택.
// DOM 없이 rhwp 문서(doc)만 다뤄 Node 에서도 바로 시험할 수 있음 (tests/hwp_caret.test.mjs).
import { paraLen, cutBetween, endOf, rect as caretRect } from './caret.js';
import { toView, past, withPast, objects, countAt, afterAll, touches, runPara } from './inline.js';

const J = JSON.stringify;

function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '선택 범위를 고칠 수 없습니다');
    return o;
}

const last = pos => pos.cell.path[pos.cell.path.length - 1];
const withIdx = (pos, i) => ({ ...pos, cell: { ...pos.cell, path: [...pos.cell.path.slice(0, -1), { ...last(pos), cellParaIndex: i }] } });

// 같은 본문 구역이거나 같은 표 칸 안인지 (서로 다른 표 칸·본문↔표 칸은 범위를 묶지 않음)
export function sameContainer(a, b) {
    if (!a || !b || a.sec !== b.sec) return false;
    if (!a.cell && !b.cell) return true;
    if (!a.cell || !b.cell) return false;
    if (a.cell.pp !== b.cell.pp || a.cell.path.length !== b.cell.path.length) return false;
    const n = a.cell.path.length;
    for (let i = 0; i < n - 1; i++) {
        if (J(a.cell.path[i]) !== J(b.cell.path[i])) return false;
    }
    const la = a.cell.path[n - 1], lb = b.cell.path[n - 1];
    return la.controlIndex === lb.controlIndex && la.cellIndex === lb.cellIndex;
}

export function compare(a, b) {
    if (a.cell) {
        const dp = last(a).cellParaIndex - last(b).cellParaIndex;
        return dp !== 0 ? dp : a.off - b.off || past(a) - past(b);
    }
    const dp = a.para - b.para;
    return dp !== 0 ? dp : a.off - b.off || past(a) - past(b);
}

// 시작 ≤ 끝으로 정렬. 비었거나 다른 칸이면 null
export function normalize(a, b) {
    if (!sameContainer(a, b)) return null;
    const c = compare(a, b);
    if (c === 0) return null;
    return c < 0 ? { start: a, end: b } : { start: b, end: a };
}

// 화면에 파랗게 칠할 줄별 사각형 [{ pageIndex, x, y, width, height }]
// 표 칸 안과 글자 겹침(☑ 등)·그림이 든 본문 문단은 그려진 글 조각 자리로 셈: 엔진 getSelectionRects… 는 글자 겹침을 8글자로 세어
// 둘째 줄부터 밀리고, Shift+Enter 줄은 오른쪽 끝을 다음 줄 시작으로 잡아 조각남 (2026-12-22 선생님 "세번 클릭해서 전체 선택하려고 하는데 이렇게 선택되")
export function rects(doc, a, b) {
    const rng = normalize(a, b);
    if (!rng) return [];
    const { start, end } = rng;
    try {
        const objs = objects(doc, start).length || objects(doc, end).length;   // 수식·그림이 낀 줄은 엔진의 두 자리 셈이 달라 그려진 조각으로
        if (start.cell || objs || (start.para === end.para && hasControl(doc, start))) {
            const r = withObjects(doc, start, end, runRects(doc, start, end));
            if (r.length) return r;
        }
        if (start.cell) {
            return JSON.parse(doc.getSelectionRectsInCellByPath(
                start.sec, start.cell.pp, J(start.cell.path),
                last(start).cellParaIndex, start.off, last(end).cellParaIndex, end.off));
        }
        return JSON.parse(doc.getSelectionRects(start.sec, start.para, start.off, end.para, end.off));
    } catch { return []; }
}

// 범위 맨 앞·맨 뒤에 놓인 수식·그림도 칠함 (글 조각이 없는 자리라 커서 자리로 셈)
function withObjects(doc, start, end, out) {
    const span = (a, b) => {
        const p = caretRect(doc, a), q = caretRect(doc, b);
        if (!p || !q || p.pageIndex !== q.pageIndex || q.x <= p.x) return;
        const y = Math.min(p.y, q.y), height = Math.max(p.y + p.height, q.y + q.height) - y;
        const near = out.find(r => r.pageIndex === p.pageIndex && Math.min(r.y + r.height, y + height) > Math.max(r.y, y) && r.x <= q.x + 2 && r.x + r.width >= p.x - 2);
        if (!near) return out.push({ pageIndex: p.pageIndex, x: p.x, y, width: q.x - p.x, height });
        const x2 = Math.max(near.x + near.width, q.x);
        near.x = Math.min(near.x, p.x); near.width = x2 - near.x;
    };
    if (compare({ ...start, past: null }, { ...end, past: null }) === 0) span(start, end);
    else {
        if (countAt(doc, start) > past(start)) span(start, afterAll(doc, start));
        if (past(end)) span(withPast(end, 0), end);
    }
    return out;
}

function hasControl(doc, pos) {
    try { return JSON.parse(doc.getControlTextPositions(pos.sec, pos.para)).length > 0; } catch { return false; }
}

const EMPTY_W = 4;   // 고른 범위 안 빈 줄에 보일 너비(px)
function runRects(doc, start, end) {
    const no = pos => (pos.cell ? last(pos).cellParaIndex : pos.para);
    const p0 = caretRect(doc, start)?.pageIndex, p1 = caretRect(doc, end)?.pageIndex;
    if (p0 == null || p1 == null) return [];
    const si = no(start), ei = no(end);
    const startOff = toView(doc, start), endOff = end.off < paraLen(doc, end) ? toView(doc, end) : Infinity;   // 문단 끝까지면 그 문단 조각 모두
    const out = [];
    for (let page = p0; page <= p1; page++) {
        let line = null, linePara = -1;
        for (const r of JSON.parse(doc.getPageTextLayout(page)).runs) {
            const i = runPara(r, start);
            if (i < si || i > ei) continue;
            const from = Math.max(0, (i === si ? startOff : 0) - r.charStart), to = (i === ei ? endOff : Infinity) - r.charStart;
            const n = r.charX.length - 1;
            let x, w;
            if (n > 0) {
                const e = Math.min(n, to);
                if (from >= e) continue;
                x = r.x + r.charX[from]; w = r.charX[e] - r.charX[from];
            } else {
                if (from > 0 || to <= 0) continue;
                x = r.x; w = EMPTY_W;
            }
            // 같은 줄의 조각(글자 모양이 바뀐 곳)은 한 칸으로
            if (line && linePara === i && Math.min(line.y + line.height, r.y + r.h) - Math.max(line.y, r.y) > Math.min(line.height, r.h) / 2) {
                const x2 = Math.max(line.x + line.width, x + w), y2 = Math.max(line.y + line.height, r.y + r.h);
                line.x = Math.min(line.x, x); line.y = Math.min(line.y, r.y);
                line.width = x2 - line.x; line.height = y2 - line.y;
            } else {
                out.push(line = { pageIndex: page, x, y: r.y, width: w, height: r.h });
                linePara = i;
            }
        }
    }
    return out;
}

export function readPara(doc, pos) {   // 문단(또는 칸 문단) 글 전체 — hanops.js 낱말 지우기도 씀
    const len = paraLen(doc, pos);
    if (!len) return '';
    return pos.cell
        ? doc.getTextInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), 0, len)
        : doc.getTextRange(pos.sec, pos.para, 0, len);
}

// 선택한 범위의 글자 읽기 (복사·잘라내기용)
export function selectedText(doc, a, b) {
    const rng = normalize(a, b);
    if (!rng) return '';
    const { start, end } = rng;
    const lines = [];
    if (start.cell) {
        const si = last(start).cellParaIndex, ei = last(end).cellParaIndex;
        for (let i = si; i <= ei; i++) {
            const p = withIdx(start, i);
            const path = J(p.cell.path);
            const len = doc.getCellParagraphLengthByPath(p.sec, p.cell.pp, path);
            const s = i === si ? Math.min(start.off, len) : 0;
            const e = i === ei ? Math.min(end.off, len) : len;
            lines.push(e > s ? doc.getTextInCellByPath(p.sec, p.cell.pp, path, s, e - s) : '');
        }
    } else {
        for (let p = start.para; p <= end.para; p++) {
            const len = doc.getParagraphLength(start.sec, p);
            const s = p === start.para ? Math.min(start.off, len) : 0;
            const e = p === end.para ? Math.min(end.off, len) : len;
            lines.push(e > s ? doc.getTextRange(start.sec, p, s, e - s) : '');
        }
    }
    return lines.join('\n');
}

// 선택한 범위 지우기 → 커서가 놓일 새 자리 반환
export function deleteSelection(doc, a, b) {
    const rng = normalize(a, b);
    if (!rng) return null;
    const { start, end } = rng;
    if (touches(doc, start, end) && cutBetween(doc, start, end)) return start;   // 고른 범위 안의 수식·그림·각주도 함께
    if (start.cell) {
        const si = last(start).cellParaIndex, ei = last(end).cellParaIndex;
        const path = J(start.cell.path);
        if (si === ei) {
            if (end.off > start.off) ok(doc.deleteTextInCellByPath(start.sec, start.cell.pp, path, start.off, end.off - start.off));
            return { ...start };
        }
        const r = ok(doc.deleteRangeInCellByPath(start.sec, start.cell.pp, path, si, start.off, ei, end.off));
        return { ...withIdx(start, r.paraIdx ?? si), off: r.charOffset ?? start.off };
    }
    if (start.para === end.para) {
        if (end.off > start.off) ok(doc.deleteText(start.sec, start.para, start.off, end.off - start.off));
        return { ...start };
    }
    const r = ok(doc.deleteRange(start.sec, start.para, start.off, end.para, end.off));
    return { sec: start.sec, para: r.paraIdx ?? start.para, off: r.charOffset ?? start.off, cell: null };
}

// 선택한 범위만 글자 모양(진하게·기울임·밑줄·크기·색) 바꾸기
export function applyCharRange(doc, a, b, props) {
    const rng = normalize(a, b);
    if (!rng) return false;
    const { start, end } = rng;
    const json = J(props);
    let applied = false;
    if (start.cell) {
        const si = last(start).cellParaIndex, ei = last(end).cellParaIndex;
        for (let i = si; i <= ei; i++) {
            const p = withIdx(start, i);
            const path = J(p.cell.path);
            const len = doc.getCellParagraphLengthByPath(p.sec, p.cell.pp, path);
            const s = i === si ? Math.min(start.off, len) : 0;
            const e = i === ei ? Math.min(end.off, len) : len;
            if (e > s) { ok(doc.applyCharFormatInCellByPath(p.sec, p.cell.pp, path, s, e, json)); applied = true; }
        }
    } else {
        for (let p = start.para; p <= end.para; p++) {
            const len = doc.getParagraphLength(start.sec, p);
            const s = p === start.para ? Math.min(start.off, len) : 0;
            const e = p === end.para ? Math.min(end.off, len) : len;
            if (e > s) { ok(doc.applyCharFormat(start.sec, p, s, e, json)); applied = true; }
        }
    }
    return applied;
}

// 두 번 클릭: 커서 자리의 낱말 고르기
const WORD = /[\p{L}\p{N}_]/u;
export function wordRange(doc, pos) {
    const chars = [...readPara(doc, pos)];
    const n = chars.length;
    if (!n) return { anchor: pos, caret: pos };
    const idx = Math.min(pos.off, n - 1);
    const isWord = WORD.test(chars[idx]);
    const match = ch => isWord ? WORD.test(ch) : !WORD.test(ch) && /\s/.test(ch) === /\s/.test(chars[idx]);
    let s = idx, e = idx + 1;
    const objs = new Set(objects(doc, pos).map(o => o.offset));   // 수식·그림에서 낱말이 끊김
    while (s > 0 && !objs.has(s) && match(chars[s - 1])) s--;
    while (e < n && !objs.has(e) && match(chars[e])) e++;
    return { anchor: afterAll(doc, { ...pos, off: s }), caret: withPast({ ...pos, off: e }, 0) };
}

// 세 번 클릭: 문단 전체 고르기
export function paraRange(doc, pos) {
    return { anchor: withPast({ ...pos, off: 0 }, 0), caret: endOf(doc, pos) };
}

// Ctrl+A: 표 칸 안이면 그 칸 전체, 본문이면 본문 전체
export function allRange(doc, pos) {
    if (pos.cell) {
        const count = doc.getCellParagraphCountByPath(pos.sec, pos.cell.pp, J(withIdx(pos, 0).cell.path));
        const endPos = withIdx(pos, Math.max(0, count - 1));
        return { anchor: { ...withIdx(pos, 0), off: 0 }, caret: endOf(doc, endPos) };
    }
    let count = 1;
    try { count = doc.getParagraphCount(pos.sec); } catch { /* 모름 */ }
    const lastPara = Math.max(0, count - 1);
    const endPos = { sec: pos.sec, para: lastPara, off: 0, cell: null };
    return { anchor: { sec: pos.sec, para: 0, off: 0, cell: null }, caret: endOf(doc, endPos) };
}
