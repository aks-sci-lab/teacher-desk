// 한글 편집기 커서 (0.6.56, 선생님 "글상자 안이 아니라 한글 프로그램처럼 커서가 깜빡이면서 작성되도록"):
// 문서 위 한 자리 = { sec, para, off, cell }  — cell 이 있으면 표 칸 안: { pp: 표가 든 본문 문단, path: [{controlIndex, cellIndex, cellParaIndex}, …] }
// 여기 함수들은 DOM 없이 rhwp 문서(doc)만 다뤄서 Node 에서도 시험할 수 있음 (tests/hwp_caret.test.mjs).

import { toView, fromView, past, withPast, countAt, objectsAt, afterAll, atPoint, batch, open, close, fixRect } from './inline.js';
export { toView } from './inline.js';   // 화면 자리 ↔ 글 자리 (수식·그림·각주가 낀 줄)

const J = JSON.stringify;
const NONE = 0xFFFFFFFF;

function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}

const last = pos => pos.cell.path[pos.cell.path.length - 1];
const withIdx = (pos, i) => ({ ...pos, cell: { ...pos.cell, path: [...pos.cell.path.slice(0, -1), { ...last(pos), cellParaIndex: i }] } });

// hitTest·moveVertical 이 준 결과 → 자리
export function fromHit(r) {
    if (!r || r.sectionIndex == null) return null;
    if (r.cellPath?.some(c => c.cellIndex >= 65534)) return null;   // 표 칸 안 글상자: 아직 커서로 못 고침 (0.6.62)
    if (r.parentParaIndex == null) return { sec: r.sectionIndex, para: r.paragraphIndex, off: r.charOffset || 0, cell: null };
    const path = r.cellPath?.length ? r.cellPath
        : [{ controlIndex: r.controlIndex, cellIndex: r.cellIndex, cellParaIndex: r.cellParaIndex }];
    return { sec: r.sectionIndex, para: r.parentParaIndex, off: r.charOffset || 0, cell: { pp: r.parentParaIndex, path } };
}

export function hit(doc, page, x, y) {
    try {
        const p = fromView(doc, fromHit(JSON.parse(doc.hitTest(page, x, y))));
        const n = p ? countAt(doc, p) : 0;
        if (!n) return p;
        // 엔진은 수식·그림 위를 누르면 늘 그 뒤(겹치면 모두 뒤, 개체만 든 줄이면 맨 앞)를 줌 → 그 자리 개체들 앞·사이·뒤 가운데 가장 가까운 곳으로
        const all = Array.from({ length: n + 1 }, (_, i) => withPast(p, i)).map(q => [q, rect(doc, q)])
            .filter(([, r]) => r && r.pageIndex === page && y >= r.y - 2 && y <= r.y + r.height + 2);
        const d = ([, r]) => Math.abs(r.x - x);
        return all.length ? all.reduce((a, b) => (d(b) < d(a) ? b : a))[0] : p;
    } catch { return null; }
}

export function paraLen(doc, pos) {
    return pos.cell ? doc.getCellParagraphLengthByPath(pos.sec, pos.cell.pp, J(pos.cell.path)) : doc.getParagraphLength(pos.sec, pos.para);
}

function cellParaCount(doc, pos) {
    return doc.getCellParagraphCountByPath(pos.sec, pos.cell.pp, J(withIdx(pos, 0).cell.path));
}

// 화면 자리 { pageIndex, x, y, height } (쪽 px)
export function rect(doc, pos) {
    let r = null;
    try {
        const off = toView(doc, pos);
        r = JSON.parse(pos.cell ? doc.getCursorRectByPath(pos.sec, pos.cell.pp, J(pos.cell.path), off)
            : doc.getCursorRect(pos.sec, pos.para, off));
    } catch { /* 개체만 든 칸은 엔진이 못 줌 → fixRect */ }
    return fixRect(doc, pos, r);
}

// 표가 들어 있는 본문 문단인지 (그런 문단과 합치면 표가 망가질 수 있어 건너뜀)
// 문서 첫 문단은 구역·단 정의가 앞에 와서 표가 0번 컨트롤이 아님 → tableCtrl 로 찾음 (12-23, 표로 시작하는 문서에서 표 뒤 Backspace 가 커서를 맨 앞으로 보냈음)
const holdsTable = (doc, sec, para) => tableCtrl(doc, sec, para) >= 0;

export function flushPagination(doc) {
    if (typeof doc?.flushDeferredPagination !== 'function') return;
    try { doc.flushDeferredPagination(); } catch { /* 이미 정리됨 */ }
}

export function insert(doc, pos, text, opt = {}) {
    if (past(pos)) return atPoint(doc, pos, p => insert(doc, p, text));   // 수식·그림 바로 뒤에 쓰기
    if (opt.deferred && pos.cell && pos.cell.path.length === 1 && typeof doc.insertTextInCellDeferredPagination === 'function') {
        const c = pos.cell.path[0];
        const r = ok(doc.insertTextInCellDeferredPagination(pos.sec, pos.cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex, pos.off, text));
        if (r.cellFlowChanged) flushPagination(doc);
        return { ...pos, off: r.charOffset ?? pos.off + text.length, _deferred: !r.cellFlowChanged };
    }
    const r = ok(pos.cell ? doc.insertTextInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off, text)
        : doc.insertText(pos.sec, pos.para, pos.off, text));
    return { ...pos, off: r.charOffset ?? pos.off + text.length };
}

// pos 자리부터 n 글자 지우기 (한글 조합 중인 글자를 새 조합으로 바꿀 때, 2026-12-10)
export function delRange(doc, pos, n) {
    if (n <= 0) return;
    ok(pos.cell ? doc.deleteTextInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off, n)
        : doc.deleteText(pos.sec, pos.para, pos.off, n));
}

// 한글 조합 글자 바꾸기: n 글자 지우고 text 넣기를 쪽 나누기 한 번으로 (2026-12-22, 지우기·넣기마다 문서 전체를 다시 나누던 것).
// endBatch 는 엔진이 고칠 때마다 쌓는 기록도 비움 → 오래 써도 안 쌓임
export function replaceRange(doc, pos, n, text) {
    doc.beginBatch();
    try {
        // 그 자리에 수식·그림이 있으면 새 글을 옛 글 뒤에 먼저 넣고 옛 글을 지움 (지운 뒤 넣으면 개체 앞으로 감)
        const k = n > 0 ? countAt(doc, pos) : 0;
        if (k) {
            if (text) insert(doc, withPast({ ...pos, off: pos.off + n }, 0), text);
            delRange(doc, pos, n);
            return withPast({ ...pos, off: pos.off + (text || '').length }, text ? 0 : k);
        }
        delRange(doc, pos, n); return text ? insert(doc, pos, text) : pos;
    } finally { doc.endBatch(); }
}

// Enter: 그 자리에서 문단 나누기 → 다음 문단 맨 앞
export function split(doc, pos) {
    const at = toView(doc, pos);   // 엔진의 나누기는 화면 번호(개체 = 한 글자)로 셈 → 수식·그림 바로 뒤에서 나누면 개체는 윗줄에 남음
    if (pos.cell) {
        const r = ok(doc.splitParagraphInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), at));
        return { ...withIdx(pos, r.cellParaIndex ?? last(pos).cellParaIndex + 1), off: 0 };
    }
    const r = ok(doc.splitParagraph(pos.sec, pos.para, at));
    return { ...pos, para: r.paraIdx ?? pos.para + 1, off: 0 };
}

// Backspace: 앞 글자 지우기, 문단 맨 앞이면 앞 문단에 붙이기. 바뀐 것이 없으면 null
export function backspace(doc, pos, opt = {}) {
    if (past(pos)) return cutObject(doc, pos, past(pos) - 1);
    if (pos.off > 0) {
        const to = afterAll(doc, { ...pos, off: pos.off - 1 });   // 지울 글자 앞의 수식·그림은 커서 앞에 그대로
        if (opt.deferred && pos.cell && pos.cell.path.length === 1 && typeof doc.deleteTextInCellDeferredPagination === 'function') {
            const c = pos.cell.path[0];
            const r = ok(doc.deleteTextInCellDeferredPagination(pos.sec, pos.cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex, pos.off - 1, 1));
            if (r.cellFlowChanged) flushPagination(doc);
            return { ...to, _deferred: !r.cellFlowChanged };
        }
        ok(pos.cell ? doc.deleteTextInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off - 1, 1)
            : doc.deleteText(pos.sec, pos.para, pos.off - 1, 1));
        return to;
    }
    if (pos.cell) {
        const i = last(pos).cellParaIndex;
        if (i === 0) return null;
        const prev = withIdx(pos, i - 1), to = afterAll(doc, { ...prev, off: paraLen(doc, prev) });
        ok(doc.mergeParagraphInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path)));
        return to;
    }
    if (pos.para > 0 && holdsTable(doc, pos.sec, pos.para - 1) && !holdsTable(doc, pos.sec, pos.para)) return afterTable(doc, pos);
    if (pos.para === 0) return dropBlankAboveTable(doc, pos);
    if (holdsTable(doc, pos.sec, pos.para)) return null;
    const prev = { ...pos, para: pos.para - 1 }, to = afterAll(doc, { ...prev, off: paraLen(doc, prev) });
    ok(doc.mergeParagraph(pos.sec, pos.para));
    return to;
}

// 커서 바로 앞(k = 지금 - 1)·바로 뒤(k = 지금)의 수식·그림·각주 하나 지우기 (한컴처럼). 표는 지우지 않고 넘어가기만
function cutObject(doc, pos, k) {
    const o = objectsAt(doc, pos)[k], from = withPast(pos, k);
    if (!o) return null;
    if (o.kind === '표') return k < past(pos) ? from : withPast(pos, k + 1);
    return cutBetween(doc, from, withPast(pos, k + 1)) ? from : null;
}
// 두 자리 사이(같은 칸·본문)를 개체까지 지우기: 엔진의 범위 지우기는 한 문단 안의 수식·각주를 남기거나(표 칸) 겹친 개체를 거절함(본문)
// → 끝과 시작에서 문단을 나눠 지울 것을 통째 문단으로 만든 뒤 지우면 앞뒤가 다시 한 문단으로 붙음. 엔진이 거절하면 되돌리고 false
export function cutBetween(doc, start, end) {
    const snap = doc.saveSnapshot();
    try {
        batch(doc, () => {
            // 바로 앞·뒤에 남길 개체까지 지워지지 않게 표시 글자를 사이에
            const e = countAt(doc, end) > past(end) ? open(doc, end) : end;
            split(doc, e);
            const s = past(start) ? open(doc, start) : start;
            split(doc, s);
            const no = end.cell ? last(end).cellParaIndex : end.para;   // 나눈 뒤 끝 문단의 뒷부분 = 두 칸 뒤
            rangeDel(doc, s, end.cell ? { ...withIdx(end, no + 2), off: 0 } : { ...end, para: no + 2, off: 0 });
            const marks = (s !== start) + (e !== end);
            if (marks) close(doc, start, marks);
        });
        return true;
    } catch {
        doc.restoreSnapshot(snap);
        return false;
    } finally { doc.discardSnapshot(snap); }
}
// 엔진 범위 지우기 (같은 칸·본문) → 커서 자리
export function rangeDel(doc, s, e) {
    if (s.cell) {
        const r = ok(doc.deleteRangeInCellByPath(s.sec, s.cell.pp, J(s.cell.path), last(s).cellParaIndex, s.off, last(e).cellParaIndex, e.off));
        return { ...withIdx(s, r.paraIdx ?? last(s).cellParaIndex), off: r.charOffset ?? s.off };
    }
    const r = ok(doc.deleteRangeLogical(s.sec, s.para, toView(doc, s), e.para, toView(doc, e)));   // 본문 deleteRange 는 한 문단 안의 수식을 남김
    return { sec: s.sec, para: r.paraIdx ?? s.para, off: r.charOffset ?? s.off, cell: null };
}
// 다음에 지울 것이 보통 글자인지 (수식·그림이면 줄 높이가 바뀌어 그 줄만 그리는 빠른 길을 못 씀)
export function nextIsChar(doc, pos, d) {
    if (d < 0) return pos.off > 0 && !past(pos);
    return pos.off < paraLen(doc, pos) && countAt(doc, pos) <= past(pos);
}

// 표 바로 뒤 문단 처음에서 Backspace (12-15 선생님 "백스페이스를 누르면 빈페이지가 삭제되지 않고 유지되").
// 빈 문단(글·개체 없음)이면 지우고 커서는 표 끝 칸 끝으로 — 표가 쪽을 꽉 채워 빈 문단만 다음 쪽에 있던 빈 쪽이 사라짐.
// 다만 문서 끝 빈 문단이 표와 같은 쪽이면 빈 쪽이 아니므로 그대로 둠(지우면 표 아래에 글 쓸 자리가 없어짐). 글이 있어도 예전처럼 그대로
function pageOf(doc, sec, para) {
    try { return JSON.parse(doc.getCursorRect(sec, para, 0)).pageIndex; } catch { return -1; }
}
function tableLastPage(doc, sec, para) {
    try { return Math.max(...JSON.parse(doc.getTableCellBboxes(sec, para, tableCtrl(doc, sec, para), 0)).map(k => k.pageIndex ?? 0)); } catch { return -1; }
}
function afterTable(doc, pos) {
    if (pos.off !== 0 || paraLen(doc, pos) > 0) return null;
    try { if (JSON.parse(doc.getControlTextPositions(pos.sec, pos.para)).length) return null; } catch { return null; }
    let count = 0;
    try { count = doc.getParagraphCount(pos.sec); } catch { return null; }
    const lastPara = pos.para === count - 1;
    if (lastPara && pageOf(doc, pos.sec, pos.para) <= tableLastPage(doc, pos.sec, pos.para - 1)) return null;
    ok(doc.deleteParagraph(pos.sec, pos.para));
    return bodyStep(doc, pos.sec, pos.para, -1, true) || { ...pos, para: pos.para - 1, off: 0 };
}

// 표 바로 위의 빈 줄 지우기 (12-28) → 커서는 표 첫 칸. 글·개체가 있거나 아래가 표가 아니면 null.
// 문서 첫 문단에는 구역·단 정의(쪽 여백 등)가 있어 지우지 않고 표 문단과 합침 — 정렬은 표 문단 것을 지킴
function dropBlankAboveTable(doc, pos) {
    let count = 0;
    try { count = doc.getParagraphCount(pos.sec); } catch { return null; }
    if (pos.cell || paraLen(doc, pos) > 0 || objectsAt(doc, pos).length || pos.para + 1 >= count) return null;
    if (holdsTable(doc, pos.sec, pos.para) || !holdsTable(doc, pos.sec, pos.para + 1)) return null;
    if (pos.para > 0) ok(doc.deleteParagraph(pos.sec, pos.para));
    else {
        const { alignment } = JSON.parse(doc.getParaPropertiesAt(pos.sec, 1));
        ok(doc.mergeParagraph(pos.sec, 1));
        if (alignment) doc.applyParaFormat(pos.sec, 0, J({ alignment }));
    }
    return bodyStep(doc, pos.sec, pos.para - 1, 1, true);
}

// Delete: 뒤 글자 지우기, 문단 끝이면 다음 문단을 붙이기
export function del(doc, pos, opt = {}) {
    const len = paraLen(doc, pos);
    if (countAt(doc, pos) > past(pos)) return cutObject(doc, pos, past(pos));
    if (pos.off < len) {
        if (opt.deferred && pos.cell && pos.cell.path.length === 1 && typeof doc.deleteTextInCellDeferredPagination === 'function') {
            const c = pos.cell.path[0];
            const r = ok(doc.deleteTextInCellDeferredPagination(pos.sec, pos.cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex, pos.off, 1));
            if (r.cellFlowChanged) flushPagination(doc);
            return { ...pos, _deferred: !r.cellFlowChanged };
        }
        ok(pos.cell ? doc.deleteTextInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off, 1)
            : doc.deleteText(pos.sec, pos.para, pos.off, 1));
        return { ...pos };
    }
    if (pos.cell) {
        const i = last(pos).cellParaIndex;
        if (i + 1 >= cellParaCount(doc, pos)) return null;
        ok(doc.mergeParagraphInCellByPath(pos.sec, pos.cell.pp, J(withIdx(pos, i + 1).cell.path)));
        return { ...pos };
    }
    let count = 0;
    try { count = doc.getParagraphCount(pos.sec); } catch { /* 모름 */ }
    if (pos.para + 1 >= count || holdsTable(doc, pos.sec, pos.para)) return null;
    if (holdsTable(doc, pos.sec, pos.para + 1)) return dropBlankAboveTable(doc, pos);
    ok(doc.mergeParagraph(pos.sec, pos.para + 1));
    return { ...pos };
}

// 문단에 든 표의 컨트롤 번호 (첫 문단은 구역·단 정의 컨트롤이 앞에 올 수 있어 몇 개 더 봄). 없으면 -1
function tableCtrl(doc, sec, para) {
    for (let ci = 0; ci < 6; ci++) {
        try { if (JSON.parse(doc.getTableDimensions(sec, para, ci)).cellCount > 0) return ci; } catch { /* 표 아님 */ }
    }
    return -1;
}

// 문단 끝 (끝에 놓인 수식·그림 뒤)
export const endOf = (doc, p) => afterAll(doc, { ...p, off: paraLen(doc, p) });

// 옆 본문 문단(← 면 그 끝, → 면 처음). 표 문단을 만나면 enter=true 면 그 표 안으로(→ 첫 칸 처음, ← 끝 칸 끝), 아니면 건너뜀. 없으면 null
function bodyStep(doc, sec, from, d, enter = false) {
    let count = 0;
    try { count = doc.getParagraphCount(sec); } catch { /* 모름 */ }
    for (let para = from + d; para >= 0 && para < count; para += d) {
        if (holdsTable(doc, sec, para)) {
            const ci = enter ? tableCtrl(doc, sec, para) : -1;
            if (ci < 0) continue;
            let n = 1;
            try { n = JSON.parse(doc.getTableDimensions(sec, para, ci)).cellCount || 1; } catch { /* 모름 */ }
            const edge = { sec, para, off: 0, cell: { pp: para, path: [{ controlIndex: ci, cellIndex: d > 0 ? 0 : n - 1, cellParaIndex: 0 }] } };
            if (d > 0) return edge;
            let k = 1;
            try { k = cellParaCount(doc, edge); } catch { /* 모름 */ }
            const q = withIdx(edge, Math.max(0, k - 1));
            return endOf(doc, q);
        }
        const p = { sec, para, off: 0, cell: null };
        return d < 0 ? endOf(doc, p) : p;
    }
    return null;
}

// 옆 칸(칸 번호는 행 우선 차례 = 한글의 Tab 차례): → 면 다음 칸 처음, ← 면 앞 칸 끝. 표 첫·끝 칸이면 null
export function sideCell(doc, pos, d) {
    if (!pos?.cell) return null;
    const tablePath = [...pos.cell.path.slice(0, -1), { controlIndex: last(pos).controlIndex }];
    let n = 0;
    try { n = JSON.parse(doc.getTableDimensionsByPath(pos.sec, pos.cell.pp, J(tablePath))).cellCount || 0; } catch { return null; }
    const ci = last(pos).cellIndex + d;
    if (ci < 0 || ci >= n) return null;
    const p = { ...pos, cell: { ...pos.cell, path: [...pos.cell.path.slice(0, -1), { ...last(pos), cellIndex: ci, cellParaIndex: 0 }] } };
    if (d > 0) return { ...p, off: 0 };
    let k = 1;
    try { k = cellParaCount(doc, p); } catch { /* 모름 */ }
    return endOf(doc, withIdx(p, Math.max(0, k - 1)));
}

// ← →: 글자 하나씩, 문단 끝에서는 옆 문단으로. 표 칸 안에서 칸 끝이면 옆 칸으로, 표 첫·끝 칸이면 표 밖 본문으로 (한글처럼).
// cross=false(Shift 로 고르는 중)면 칸 안에서만 — 칸을 넘는 고르기는 칸 블록(F5)이 맡음
export function moveH(doc, pos, d, cross = true) {
    const len = paraLen(doc, pos);
    const n = past(pos);   // 수식·그림·각주도 한 글자처럼 하나씩 넘어감
    if (d < 0 && n) return withPast(pos, n - 1);
    if (d > 0 && countAt(doc, pos) > n) return withPast(pos, n + 1);
    if (d < 0 && pos.off > 0) return afterAll(doc, { ...pos, off: pos.off - 1 });
    if (d > 0 && pos.off < len) return withPast({ ...pos, off: pos.off + 1 }, 0);
    if (pos.cell) {
        const i = last(pos).cellParaIndex + d;
        if (i >= 0 && i < cellParaCount(doc, pos)) {
            const p = withIdx(pos, i);
            if (cross) { const q = intoInner(doc, p, d); if (q) return q; }   // 표 속 표가 든 문단이면 그 표 첫·끝 칸으로
            return d < 0 ? endOf(doc, p) : { ...p, off: 0 };
        }
        if (!cross) return pos;
        const side = sideCell(doc, pos, d);
        if (side) return side;
        if (pos.cell.path.length > 1) {   // 표 속 표의 첫·끝 칸: 바깥 칸에서 그 표가 든 문단 앞·뒤로 (12-15)
            const holder = { ...pos, off: 0, cell: { ...pos.cell, path: pos.cell.path.slice(0, -1) } };
            return moveH(doc, holder, d, cross);
        }
        return bodyStep(doc, pos.sec, pos.cell.pp, d, true) || pos;
    }
    return bodyStep(doc, pos.sec, pos.para, d, cross) || pos;
}

// 칸 문단에 든 표 속 표(글 없이 표만 든 문단)의 컨트롤 번호, 없으면 -1
function innerTable(doc, p) {
    if (!p?.cell || paraLen(doc, p) > 0) return -1;
    for (let ci = 0; ci < 4; ci++) {
        try { if (JSON.parse(doc.getTableDimensionsByPath(p.sec, p.cell.pp, J([...p.cell.path, { controlIndex: ci }]))).cellCount > 0) return ci; } catch { /* 표 아님 */ }
    }
    return -1;
}
// 표 속 표로 들어가기: d>0 이면 첫 줄, d<0 이면 끝 줄. x(쪽 px)가 있으면 그 아래 칸, 없으면 ←→ 처럼 첫 칸·끝 칸
function intoInner(doc, p, d, x = null) {
    const ci = innerTable(doc, p);
    if (ci < 0) return null;
    let cells = [];
    try { cells = JSON.parse(doc.getTableCellBboxesByPath(p.sec, p.cell.pp, J([...p.cell.path, { controlIndex: ci }]))); } catch { return null; }
    if (!cells.length) return null;
    let k;
    if (x == null || x < 0) k = d > 0 ? cells.reduce((a, b) => (b.cellIdx < a.cellIdx ? b : a)) : cells.reduce((a, b) => (b.cellIdx > a.cellIdx ? b : a));
    else {
        const edge = d > 0 ? Math.min(...cells.map(c => c.row)) : Math.max(...cells.map(c => c.row + (c.rowSpan || 1) - 1));
        const row = cells.filter(c => (d > 0 ? c.row : c.row + (c.rowSpan || 1) - 1) === edge);
        k = row.find(c => x >= c.x && x < c.x + c.w) || row.reduce((a, b) => (Math.abs(b.x + b.w / 2 - x) < Math.abs(a.x + a.w / 2 - x) ? b : a));
    }
    const q = { ...p, off: 0, cell: { ...p.cell, path: [...p.cell.path, { controlIndex: ci, cellIndex: k.cellIdx, cellParaIndex: 0 }] } };
    if (d > 0) return q;
    let n = 1;
    try { n = cellParaCount(doc, q); } catch { /* 모름 */ }
    const z = withIdx(q, Math.max(0, n - 1));
    return x == null ? endOf(doc, z) : { ...z, off: 0 };
}

// ↑ ↓: 한 줄 위·아래 (줄·문단·표 칸 경계는 엔진이 처리). prefX 는 위아래로 계속 갈 때 처음 가로 자리
// 표 속 표 칸이면 경로판(moveVerticalByPath)으로 — 평면판은 마지막 단계만 봐서 바깥 표 칸으로 튐 (12-15)
export function moveV(doc, pos, d, prefX = -1) {
    const c = pos.cell ? last(pos) : null, off = toView(doc, pos);
    try {
        const r = JSON.parse(pos.cell && pos.cell.path.length > 1
            ? doc.moveVerticalByPath(pos.sec, pos.cell.pp, J(pos.cell.path), off, d, prefX)
            : doc.moveVertical(pos.sec, pos.cell ? 0 : pos.para, off, d, prefX,
                c ? pos.cell.pp : NONE, c ? c.controlIndex : NONE, c ? c.cellIndex : NONE, c ? c.cellParaIndex : NONE));
        let p = fromView(doc, fromHit(r));
        if (p?.cell) p = intoInner(doc, p, d, r.preferredX ?? r.x ?? null) || p;   // 표 속 표가 든 칸 문단에 닿으면 그 표 안으로
        // 표 첫 줄에서 ↑ 하면 엔진이 표를 품은 문단(글 없는 자리)을 줌 → 그 자리에서 한 번 더 옮겨 표 너머 본문으로 (한글처럼)
        if (p && !p.cell && (pos.cell || p.para !== pos.para) && holdsTable(doc, p.sec, p.para)) {
            let q = null;
            try { q = fromView(doc, fromHit(JSON.parse(doc.moveVertical(p.sec, p.para, 0, d, r.preferredX ?? prefX, NONE, NONE, NONE, NONE)))); } catch { /* 엔진이 못 함 */ }
            p = q && (q.cell || !holdsTable(doc, q.sec, q.para)) ? q : bodyStep(doc, p.sec, p.para, d < 0 ? -1 : 1);
        }
        return p ? { pos: p, prefX: r.preferredX ?? prefX } : { pos, prefX };
    } catch { return { pos, prefX }; }
}

// Home / End: 지금 줄의 처음·끝
export function lineEdge(doc, pos, end) {
    try {
        const c = pos.cell ? last(pos) : null;
        const r = JSON.parse(c ? doc.getLineInfoInCell(pos.sec, pos.cell.pp, c.controlIndex, c.cellIndex, c.cellParaIndex, pos.off)
            : doc.getLineInfo(pos.sec, pos.para, pos.off));
        const len = paraLen(doc, pos);
        // 줄 끝이 다음 줄 처음과 같으면(줄바꿈 자리) 한 칸 앞에
        const e = r.lineIndex < r.lineCount - 1 ? Math.max(r.charStart, r.charEnd - 1) : len;
        const p = withPast({ ...pos, off: end ? Math.min(e, len) : r.charStart }, 0), n = countAt(doc, p);
        if (!n) return p;
        if (end) return p.off === len ? withPast(p, n) : p;
        // 줄 처음에 놓인 수식·그림이 실은 앞줄 끝에 있으면 그것을 넘어선 자리가 이 줄 처음
        const y = rect(doc, withPast(p, n))?.y;
        for (let k = 0; k < n; k++) { const b = rect(doc, withPast(p, k)); if (b && y != null && b.y + b.height > y) return withPast(p, k); }
        return withPast(p, n);
    } catch { return end ? endOf(doc, pos) : { ...pos, off: 0 }; }
}

// 문서의 처음·끝 (표로 시작하거나 끝나면 그 표의 첫 칸·끝 칸)
export function docEdge(doc, end) {
    let secs = 1;
    try { secs = doc.getSectionCount() || 1; } catch { /* 모름 */ }
    for (let i = 0; i < secs; i++) {
        const sec = end ? secs - 1 - i : i;
        let n = 0;
        try { n = doc.getParagraphCount(sec); } catch { /* 모름 */ }
        const p = bodyStep(doc, sec, end ? n : -1, end ? -1 : 1, true);
        if (p) return p;
    }
    return null;
}

export function same(a, b) {
    return !!a && !!b && a.sec === b.sec && a.para === b.para && a.off === b.off && past(a) === past(b) && J(a.cell) === J(b.cell);
}

// 0.6.84 한글 조합 미리 보기(.hwp-compose)의 서식을 커서 자리 글자 모양(fontFamily) +
// 바로 옆 SVG <text> 의 실제 렌더 스타일과 일치시킴
export function composeStyleCss({ left = '0px', top = '0px', height = 14, cp = null, svgSample = null } = {}) {
    const props = cp || {};
    const sv = svgSample || {};
    const h = Number(height) || 14;
    const svgSize = parseFloat(sv.fontSize);
    const fs = Number.isFinite(svgSize) && svgSize > 0
        ? Math.round(svgSize * 10) / 10
        : props.fontSize
            ? Math.round((props.fontSize / 100) * (96 / 72) * 10) / 10
            : Math.round(h * 0.8);
    const rawFamily = (sv.fontFamily || props.fontFamily || props.fontName || '').trim();
    const family = rawFamily
        ? (rawFamily.includes(',') ? rawFamily : `${JSON.stringify(rawFamily)},"맑은 고딕","함초롬바탕",sans-serif`)
        : '';
    const svgWeight = String(sv.fontWeight || '').trim().toLowerCase();
    const weight = props.bold
        ? '700'
        : (svgWeight && svgWeight !== 'normal' && svgWeight !== '400' ? svgWeight : '');
    const italic = props.italic || String(sv.fontStyle || '').toLowerCase() === 'italic';
    const svgColor = (sv.fill || '').trim();
    const validColor = c => /^#[0-9a-f]{3,8}$/i.test(c) || /^rgba?\(/i.test(c);
    const color = validColor(svgColor) ? svgColor : (validColor(props.textColor || '') ? props.textColor : '');
    const ls = (sv.letterSpacing || '').trim();
    return [
        `left:${left}`,
        `top:${top}`,
        `height:${h}px`,
        `line-height:${h}px`,
        `font-size:${fs}px`,
        weight ? `font-weight:${weight}` : '',
        italic ? 'font-style:italic' : '',
        props.underline ? 'text-decoration:underline' : '',
        color ? `color:${color}` : '',
        family ? `font-family:${family}` : '',
        ls && ls !== 'normal' && ls !== '0px' ? `letter-spacing:${ls}` : '',
    ].filter(Boolean).join(';');
}

const CODE_MARK = /^(#0066FF [↵↓∨→]|#CC3333 \[.*\])$/;   // 조판 부호 표시(Ctrl+G,C)는 글자 모양 본보기에서 뺌
export function sampleNearestSvgStyle(pageInner, x, y, h) {
    if (!pageInner || typeof pageInner.querySelectorAll !== 'function') return null;
    const svg = pageInner.querySelector('svg');
    if (!svg) return null;
    const cy = (Number(y) || 0) + (Number(h) || 14) / 2;
    const cx = Number(x) || 0;
    const yTol = Math.max(Number(h) || 14, 18);
    let best = null;
    let bestScore = Infinity;
    const hh = Number(h) || 14;
    for (const node of svg.querySelectorAll('text')) {
        // 글자 기준선(y)이 커서 줄에서 먼 것은 getBBox(배치 계산) 없이 건너뜀 — 쪽에 글자가 수천 개라 자모마다 재면 느림
        const ay = parseFloat(node.getAttribute('y'));
        if (Number.isFinite(ay) && (ay < cy - yTol - hh * 2 || ay > cy + yTol + hh * 2)) continue;
        if (!(node.textContent || '').trim() || CODE_MARK.test(`${node.getAttribute('fill')} ${node.textContent}`)) continue;
        let bx, by, bw, bh;
        try {
            const b = node.getBBox();
            bx = b.x; by = b.y; bw = b.width; bh = b.height;
        } catch {
            bx = parseFloat(node.getAttribute('x'));
            by = parseFloat(node.getAttribute('y')) - (Number(h) || 14);
            bw = 0; bh = Number(h) || 14;
        }
        if (!Number.isFinite(bx) || !Number.isFinite(by)) continue;
        const midY = by + bh / 2;
        const dy = Math.abs(midY - cy);
        if (dy > yTol) continue;
        const rightEdge = bx + bw;
        // 커서 바로 왼쪽(직전 글자)에 가장 높은 우선순위
        const dx = cx >= rightEdge ? (cx - rightEdge) : (cx < bx ? (bx - cx) + 20 : 0);
        const score = dy * 4 + dx;
        if (score < bestScore) {
            bestScore = score;
            best = node;
        }
    }
    if (!best) return null;
    const target = best.querySelector('tspan:last-of-type') || best;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(target) : null;
    const attr = k => target.getAttribute(k) || best.getAttribute(k) || '';
    return {
        fontFamily: attr('font-family') || cs?.fontFamily || '',
        fontWeight: attr('font-weight') || cs?.fontWeight || '',
        fontStyle: attr('font-style') || cs?.fontStyle || '',
        fontSize: attr('font-size') || cs?.fontSize || '',
        fill: attr('fill') || cs?.fill || '',
        letterSpacing: attr('letter-spacing') || cs?.letterSpacing || '',
    };
}

