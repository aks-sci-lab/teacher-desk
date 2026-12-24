// 한글 편집기 메모 (12-15 선생님 "메모 편집 기능도 문서 편집기에 넣어" — 한컴 입력 > 메모: 넣기·고치기·지우기·보기)
// 엔진(rhwp 0.9.2)의 getMemoList·insertMemo(ByPath)·setMemoText·removeMemo·insertMemoReply 만 다룸. DOM 없이 Node 에서 시험 (tests/hwp_memo.test.mjs).
// 화면(메모 표시·고치는 작은 창·목록)은 ../views/hwpmemo.js
import { paraLen } from './caret.js';
import { normalize } from './selection.js';

const J = JSON.stringify;
function ok(r) {
    const o = typeof r === 'string' ? JSON.parse(r) : r;
    if (o && o.ok === false) {
        throw new Error(o.code === 'memo_read_only' ? '모양이 들어간 메모라 여기서는 글을 못 고쳐요 (지우기는 돼요).' : (o.message || o.error || '메모를 고칠 수 없어요'));
    }
    return o;
}

// 엔진이 준 메모 자리 → 편집기 커서 자리. 본문·표 칸(표 속 표 포함)만, 머리말·글상자 같은 곳은 null (목록에만 보임)
export function anchorOf(m) {
    if (m.place === 'body') return { sec: m.sectionIndex, para: m.paraIndex, off: m.startCharIdx || 0, cell: null };
    if (m.place === 'tableCell' && Array.isArray(m.path) && m.path.length && m.path.every(s => s.type === 'cell')) {
        const path = m.path.map(s => ({ controlIndex: s.controlIndex, cellIndex: s.cellIndex, cellParaIndex: s.paraIndex }));
        return { sec: m.sectionIndex, para: m.paraIndex, off: m.startCharIdx || 0, cell: { pp: m.paraIndex, path } };
    }
    return null;
}

// 문서 순서대로 [{ id, parentId, author, date, text, editable, at(시작 자리), to(끝 자리), replies:[…] }] — 답글은 맨 위 메모의 replies 로
export function list(doc) {
    let raw = [];
    try { raw = JSON.parse(doc.getMemoList()) || []; } catch { return []; }
    const all = raw.map(m => {
        const at = anchorOf(m);
        return {
            id: m.id, parentId: m.parentId ?? null, author: m.author || '', date: m.date || '', text: m.text || '',
            editable: m.editable !== false, place: m.place, at, to: at && { ...at, off: m.endCharIdx ?? at.off }, replies: [],
        };
    });
    const top = all.filter(m => m.parentId == null);
    for (const m of all) if (m.parentId != null) top.find(t => t.id === m.parentId)?.replies.push(m);
    return top;
}

// 같은 문단(본문 문단 또는 같은 칸의 같은 문단)인지
const samePara = (a, b) => !!a && !!b && J({ ...a, off: 0, past: 0 }) === J({ ...b, off: 0, past: 0 });

// 커서 자리가 걸친 메모 (메모 범위 안, 빈 범위면 그 자리)
export function at(doc, pos, memos = list(doc)) {
    if (!pos) return null;
    return memos.find(m => m.at && samePara(m.at, pos) && pos.off >= m.at.off && pos.off <= m.to.off) || null;
}

// 새 메모를 달 범위: 고른 글(한 문단 안 — 여러 문단이면 첫 문단 끝까지) 또는 커서 자리(빈 범위, 한컴처럼)
export function rangeFor(doc, anchor, caret) {
    const rng = anchor && caret ? normalize(anchor, caret) : null;
    if (!rng) return caret ? { start: caret, end: caret } : null;
    const { start, end } = rng;
    return { start, end: samePara(start, end) ? end : { ...start, off: paraLen(doc, start) } };
}

// 메모 넣기 → 새 메모 번호
export function add(doc, start, end, text, author = '') {
    const body = J({ author: author || '', text: String(text || '') });
    const r = ok(start.cell
        ? doc.insertMemoByPath(start.sec, start.cell.pp, J(start.cell.path), start.off, end.off, body)
        : doc.insertMemo(start.sec, start.para, start.off, end.off, body));
    return r.id;
}
export const setText = (doc, id, text) => ok(doc.setMemoText(id, String(text || '')));
export const remove = (doc, id) => ok(doc.removeMemo(id));
export const reply = (doc, id, text, author = '') => ok(doc.insertMemoReply(id, J({ author: author || '', text: String(text || '') }))).id;

// 메모 모양(칸 색) — 문서에 없으면 한컴 기본과 비슷한 연두
export function colors(doc, sec = 0) {
    try {
        const s = JSON.parse(doc.getMemoShape(sec));
        return { fill: s.fillColor || '#f0ffe9', line: s.lineColor || '#b6d7ae', active: s.activeColor || '#cff1c7' };
    } catch { return { fill: '#f0ffe9', line: '#b6d7ae', active: '#cff1c7' }; }
}
