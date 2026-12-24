// 글 사이에 낀 개체(수식·글자처럼 넣은 그림·각주·글자 겹침 …)와 커서 자리 (2026-12-24, 수식 뒤 글자를 고르고 지우면 옆 글자가 지워지던 것)
// - 엔진의 자리 셈은 두 가지: 화면(hitTest·커서 좌표·위아래 옮기기·글 조각)은 개체를 한 글자로 세고, 글(넣기·지우기·읽기·찾기·글자 모양)은 안 셈.
//   우리 자리의 off 는 늘 '글' 번호 → 화면 쪽 함수에는 toView, 받을 때는 fromView.
// - 글 번호만으로는 개체 앞인지 뒤인지 모름 → pos.past = [자리 열쇠, 넘어선 개체 수]. 열쇠가 지금 자리와 다르면 없는 것으로 봄
//   ({ ...pos, off } 로 자리만 바꾼 곳에 옛 값이 남아도 안전). 읽을 때는 past(pos), 만들 때는 withPast(pos, n).
// - 엔진에서 화면 번호를 받아 개체 앞·뒤·사이에 정확히 들어가는 것(0.9.2 에서 잼): 문단 나누기·쪽 나누기·표 만들기·본문 pasteHtml·이름이 Logical 인 것
//   → toView 를 넘기고 결과 자리는 landed 로. 글 넣기·그림·수식·각주 넣기는 글 번호뿐이라 못 가림
//   → atPoint 가 그 자리에 표시 글자 두 개를 끼우고 그 사이에서 일한 뒤 뺌.
// DOM 없이 rhwp 문서만 다룸 → tests/hwp_inline.test.mjs
const J = JSON.stringify;
export const KINDS = ['수식', '그림', '삽입 그림', '연결된 그림', '각주', '미주', '글자 겹치기', '덧말', '글상자', '그리기', 'OLE 개체', '표'];
const KINDS_J = J(KINDS);
const MARK = '\uE0A7';   // 문서에 쓰일 일이 없는 글자

function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) throw new Error(o.error || o.message || '한글 엔진이 거절했습니다');
    return o;
}

const keyOf = p => J([p.sec, p.para, p.cell?.path?.map(c => [c.controlIndex, c.cellIndex, c.cellParaIndex]) ?? 0, p.off]);
// 같은 글 번호에 놓인 개체 가운데 커서가 이미 넘어선 수
export const past = pos => (pos?.past && pos.past[0] === keyOf(pos) ? pos.past[1] : 0);
export function withPast(pos, n) {
    const q = { ...pos };
    delete q.past;
    if (n > 0) q.past = [keyOf(q), n];
    return q;
}

// 이 문단(또는 칸 문단)에서 화면에 한 글자 자리를 차지하는 개체들 [{ offset, kind, control }] (앞에서부터).
// 표만 든 문단은 뺌 — 표 드나들기는 caret.js 가 따로 맡음 (tables=true 면 그것도)
export function objects(doc, pos, tables = false) {
    if (!pos || typeof doc.getControlCodes !== 'function') return [];
    try {
        const path = pos.cell?.path || [], para = pos.cell ? pos.cell.pp : pos.para, seen = new Set();
        const list = JSON.parse(doc.getControlCodes(KINDS_J)).filter(c => c.width !== 0 && c.section === pos.sec && c.para === para && c.path.length === path.length
            && c.path.every((s, i) => s.controlIndex === path[i].controlIndex && s.cellIndex === path[i].cellIndex && s.cellParaIndex === path[i].cellParaIndex)
            && !(c.control != null && (seen.has(c.control) || !seen.add(c.control))));
        if (!list.length) return list;
        const len = textLen(doc, pos);
        if (!tables && !len && list.some(c => c.kind === '표')) return [];
        for (const c of list) c.offset = Math.min(c.offset, len);   // 글이 하나도 없는 문단에 개체가 여럿이면 엔진이 0·1·2… 로 알려 줌
        return list.sort((a, b) => a.offset - b.offset || (a.control ?? 0) - (b.control ?? 0));
    } catch { return []; }
}
const textLen = (doc, p) => (p.cell ? doc.getCellParagraphLengthByPath(p.sec, p.cell.pp, J(p.cell.path)) : doc.getParagraphLength(p.sec, p.para));
// 글 번호 pos.off 에 놓인 개체들 / 그 수
export const objectsAt = (doc, pos, list = objects(doc, pos)) => list.filter(o => o.offset === pos.off);
export const countAt = (doc, pos, list) => objectsAt(doc, pos, list).length;
// 그 글 번호의 개체를 모두 넘어선 자리 (문단 끝·앞 글자를 지운 뒤)
export const afterAll = (doc, pos) => withPast(pos, countAt(doc, pos));

export function toView(doc, pos) {
    return pos.off + objects(doc, pos).filter(o => o.offset < pos.off).length + past(pos);
}
export function fromView(doc, pos) {
    if (!pos?.off) return pos;
    const before = objects(doc, pos).filter((o, i) => o.offset + i < pos.off);
    if (!before.length) return pos;
    const q = { ...pos, off: pos.off - before.length };
    return withPast(q, before.filter(o => o.offset === q.off).length);
}

// 이 글 조각이 pos 와 같은 칸(또는 본문)이면 그 문단 번호, 아니면 -1
export function runPara(r, pos) {
    if (r.charStart == null || r.secIdx !== pos.sec) return -1;   // charStart 없음 = 글머리표 같은 표시용 글자
    if (!pos.cell) return r.cellPath ? -1 : r.paraIdx;
    const p = pos.cell.path, q = r.cellPath, n = p.length - 1;
    if (!q || q.length !== p.length || r.parentParaIdx !== pos.cell.pp) return -1;
    const same = p.every((c, i) => c.controlIndex === q[i].controlIndex && c.cellIndex === q[i].cellIndex && (i === n || c.cellParaIndex === q[i].cellParaIndex));
    return same ? q[n].cellParaIndex : -1;
}

// 커서 좌표 바로잡기: 엔진의 커서 좌표가 틀리는 곳(0.9.2 에서 잼)만 그려진 글 조각·개체 자리로 다시 셈
// - 본문: 각주가 다른 개체와 같은 자리에 겹치면 그 뒤가 모두 한 글자씩 밀림 · 표 칸: 문단 맨 앞 개체의 앞 = 뒤로, 겹친 개체 사이 = 칸 맨 앞으로,
//   개체만 든 칸은 아예 못 줌(r = null). 고칠 것이 없으면 r 그대로
export function fixRect(doc, pos, r) {
    const list = objects(doc, pos);
    if (!list.length) return r;
    const twin = list.filter((o, i) => o.offset === list[i - 1]?.offset || o.offset === list[i + 1]?.offset);
    if (r && !(pos.cell ? twin.length || !list[0].offset : twin.some(o => o.kind === '각주' || o.kind === '미주'))) return r;
    const n = past(pos), here = objectsAt(doc, pos, list), v = toView(doc, pos), no = pos.cell ? pos.cell.path.at(-1).cellParaIndex : pos.para;
    const at = page => {
        const runs = JSON.parse(doc.getPageTextLayout(page)).runs.filter(q => runPara(q, pos) === no && q.charX.length > 1);
        const next = runs.find(q => q.charStart <= v && v < q.charStart + q.charX.length - 1);
        if (next) return { x: next.x + next.charX[v - next.charStart], y: next.y, height: next.h };
        const prev = runs.find(q => q.charStart < v && v <= q.charStart + q.charX.length - 1);
        if (prev) return { x: prev.x + prev.charX[v - prev.charStart], y: prev.y, height: prev.h };
        const key = J([pos.sec, pos.cell?.pp ?? pos.para, ...(pos.cell?.path || []).flatMap(c => [c.controlIndex, c.cellIndex, c.cellParaIndex])]).slice(0, -1) + ',';
        const mine = JSON.parse(doc.getPageControlLayout(page)).controls.filter(c => J(c.stableIndex).startsWith(key) && c.stableIndex.length === key.split(',').length);
        const eqs = mine.filter(c => c.type === 'equation'), eqNo = list.filter(o => o.kind === '수식');   // 칸 안 수식은 컨트롤 번호가 모두 0 으로 옴 → 차례로 맞춤
        const box = o => o && (o.kind === '수식' ? eqs[eqNo.indexOf(o)] : mine.find(c => c.type !== 'equation' && c.controlIdx === o.control)), a = box(here[n - 1]), b = box(here[n]);
        return a ? { x: a.x + a.w, y: a.y, height: a.h } : b ? { x: b.x, y: b.y, height: b.h } : null;
    };
    try {
        const first = r?.pageIndex ?? JSON.parse(doc.getCursorRect(pos.sec, pos.para, 0)).pageIndex;
        for (let page = first; page < (r ? first + 1 : Math.min(doc.pageCount(), first + 20)); page++) {
            const q = at(page);
            if (!q) continue;
            const line = r && Math.min(q.y + q.height, r.y + r.height) - Math.max(q.y, r.y) > Math.min(q.height, r.height) / 2;   // 같은 줄이면 엔진의 높이 그대로
            return line ? { ...r, x: q.x } : { ...r, pageIndex: page, ...q };
        }
    } catch { /* 그대로 */ }
    return r;
}

// ---- 표시 글자 두 개 끼우기 → 그 사이 자리 ----
function run(doc, p, name, ...args) {
    return ok(p.cell ? doc[`${name}InCellByPath`](p.sec, p.cell.pp, J(p.cell.path), ...args) : doc[name](p.sec, p.para, ...args));
}
function shapeAt(doc, p, len) {   // 앞 글자(문단 처음이면 뒤 글자)의 글자 모양 번호
    if (!len) return null;
    const i = p.off > 0 ? p.off - 1 : 0;
    try {
        const r = JSON.parse(p.cell ? doc.getCharShapeRunsInCellByPath(p.sec, p.cell.pp, J(p.cell.path), i, i + 1) : doc.getCharShapeRuns(p.sec, p.para, i, i + 1));
        return (Array.isArray(r) ? r : r.runs)?.[0]?.charShapeId ?? null;
    } catch { return null; }
}
export function open(doc, pos) {
    const len = textLen(doc, pos), id = shapeAt(doc, pos, len), two = MARK + MARK;
    if (!len && past(pos) > 1) {   // 개체만 여럿인 문단: 붙이기가 맨 앞에 넣음 → 끝에 글자를 하나 두고 넣은 뒤 뺌
        run(doc, pos, 'insertText', countAt(doc, pos), MARK);
        const mid = open(doc, pos);
        run(doc, pos, 'deleteText', pos.off + 2, 1);
        return mid;
    }
    if (past(pos)) {
        const v = toView(doc, pos);
        if (pos.cell) ok(doc.pasteHtmlInCellByPathLogical(pos.sec, pos.cell.pp, J(pos.cell.path), v, `<span>${two}</span>`));
        else ok(doc.pasteHtmlTextLogical(pos.sec, pos.para, v, `<span>${two}</span>`));
        if (id != null) {
            if (pos.cell) ok(doc.setCharShapeIdInCellByPath(pos.sec, pos.cell.pp, J(pos.cell.path), pos.off, pos.off + 2, id));
            else ok(doc.setCharShapeId(pos.sec, pos.para, pos.off, pos.off + 2, id));
        }
    } else run(doc, pos, 'insertText', pos.off, two);
    return withPast({ ...pos, off: pos.off + 1 }, 0);
}
export const close = (doc, pos, n = 1) => run(doc, pos, 'deleteText', pos.off, n);

const samePara = (a, b) => keyOf({ ...a, off: 0 }) === keyOf({ ...b, off: 0 });
const charAt = (doc, p) => (p.off < textLen(doc, p) ? (p.cell ? doc.getTextInCellByPath(p.sec, p.cell.pp, J(p.cell.path), p.off, 1) : doc.getTextRange(p.sec, p.para, p.off, 1)) : '');

// 그 자리에서 fn(자리) 하기 — 개체가 겹친 자리면 표시 글자 사이에서. fn 은 넣은 것 바로 뒤 자리(또는 못 하면 null)를 돌려줌.
// 돌려주는 값은 넣은 것(그림 같은 개체 포함)을 넘어선 자리
export function atPoint(doc, pos, fn) {
    if (!countAt(doc, pos)) {
        const r = fn(withPast(pos, 0));
        return r && afterAll(doc, r);
    }
    return batch(doc, () => {
        const mid = open(doc, pos);
        const r = fn(mid);
        const end = r || mid;
        if (charAt(doc, end) !== MARK) throw new Error('이 자리에는 넣지 못했어요. 한 글자 옆에서 다시 해 보세요.');
        const added = countAt(doc, end);
        close(doc, end);
        close(doc, { ...pos });
        if (!r) return null;
        if (!samePara(r, pos)) return withPast(r, added);
        const off = r.off - 1;
        return withPast({ ...r, off }, added + (off === pos.off ? past(pos) : 0));
    });
}
// 여러 번 고치기를 쪽 나누기 한 번으로 (긴 문서에서 수식 뒤에 칠 때 고침마다 다시 나누지 않게)
export function batch(doc, fn) {
    if (typeof doc.beginBatch !== 'function') return fn();
    doc.beginBatch();
    try { return fn(); } finally { doc.endBatch(); }
}

// 화면 번호로 붙이는 엔진 함수(…Logical)용: fn(화면 번호) 이 준 글 번호 자리에, 붙인 것 끝의 개체를 넘어선 수를 채움
export function landed(doc, pos, fn) {
    const size = p => textLen(doc, p) + objects(doc, p).length, v = toView(doc, pos), tail = size(pos) - v;
    const r = fn(v);
    if (!r) return r;
    const q = fromView(doc, withPast({ ...r, off: size(r) - tail }, 0));
    return q.off === r.off ? q : withPast(r, 0);
}

// 겹친 개체 가운데 일부만 고른 범위를 복사: 엔진은 겹친 것을 통째로 다룸 → 양 끝에 표시를 끼우고 fn(시작, 끝) 한 뒤 문서는 그대로 되돌림
export const splitsStack = (doc, start, end) => [start, end].some(p => past(p) && past(p) < countAt(doc, p));
export function between(doc, start, end, fn) {
    const snap = doc.saveSnapshot();
    try {
        const e = open(doc, end), s = open(doc, start);
        return fn({ ...s, off: s.off + 1 }, afterAll(doc, { ...e, off: e.off - 1 + (samePara(start, end) ? 2 : 0) }));
    } finally { doc.restoreSnapshot(snap); doc.discardSnapshot(snap); }
}
// 범위 양 끝 문단에서 범위 안이나 경계에 놓인 개체가 있는지 (없으면 예전처럼 글 번호로 지움)
export function touches(doc, start, end) {
    if (samePara(start, end)) return objects(doc, start).some(o => o.offset >= start.off && o.offset <= end.off);
    return objects(doc, start).some(o => o.offset >= start.off) || objects(doc, end).some(o => o.offset <= end.off);
}
