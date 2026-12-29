// 댓글로 고치기 — 한글 문서 쪽 계산 (DOM 없음, tests/hwp_comment.test.mjs). 화면은 ../views/hwpcomment.js, 엑셀과 같이 쓰는 댓글 칸은 ../edkit/comments.js.
// 댓글이 걸린 곳 = 편집기 칸(slot: 문단·표 칸) 목록 [{ key, kind, text, from?, to? }]. from·to 는 칸 글의 일부만 골랐을 때(글자 수, 코드포인트).
import { pageSlots, readSlot } from './core.js';
import { paraLen } from './caret.js';
import { normalize, rects } from './selection.js';
import { follow } from './docparts.js';
import { writeKeep } from './writekeep.js';
import { dropEmptyPara } from './hanops.js';
import { tableRef, cellPath, cellsIn } from './cellblock.js';
import { fitAt } from './fitpages.js';
import { batch } from './inline.js';
import { eqsIn, withEqs, lift } from './mathtext.js';

const cut = (t, a, b) => [...t].slice(a, b).join('');
const refOf = s => ({ key: s.key, kind: s.kind, text: s.text });

// 지금 문서의 모든 칸 (아직 안 그렸거나 옛 그림인 쪽은 엔진에서 바로). 쪽을 넘는 칸은 하나로
export function allSlots(doc, pages) {
    const out = new Map();
    (pages || []).forEach((c, p) => {
        let list = c.slots;
        if (c.unrendered || c.stale || c.hitsDirty) try { list = pageSlots(doc, p); } catch { list = []; }
        for (const s of list) if (!out.has(s.key)) out.set(s.key, s);
    });
    return [...out.values()];
}

// 커서 자리 → 칸 글에서 몇 번째 글자인지 (칸 안 문단 사이는 줄바꿈 한 글자)
export function offIn(doc, s, pos) {
    if (s.kind !== 'cell') return pos.off;
    const path = pos.cell.path, n = path[path.length - 1].cellParaIndex;
    let at = pos.off;
    for (let i = 0; i < n; i++) at += paraLen(doc, { ...pos, off: 0, cell: { ...pos.cell, path: [...path.slice(0, -1), { ...path[path.length - 1], cellParaIndex: i }] } }) + 1;
    return at;
}

// 거꾸로: 칸 글에서 몇 번째 글자 → 커서 자리
export function posAt(doc, s, n) {
    if (s.kind === 'para') return { sec: s.sec, para: s.para, off: n, cell: null };
    const at = i => { const path = s.path.map(x => ({ ...x })); if (i) path[path.length - 1].cellParaIndex = i; return { sec: s.sec, para: s.para, off: 0, cell: { pp: s.para, path } }; };
    if (s.kind !== 'cell') return { ...at(0), off: n };
    for (let i = 0; ; i++) {
        const pos = at(i), len = paraLen(doc, pos);
        if (n <= len) return { ...pos, off: n };
        n -= len + 1;
        if (i > 500) return pos;
    }
}
// 글 일부만 고른 댓글의 화면 네모들 [{ pageIndex, x, y, width, height }]
export const partRects = (doc, s, t) => rects(doc, posAt(doc, s, t.from), posAt(doc, s, t.to));

// 끌어서 고른 글 → 걸린 곳들. 한 칸 안의 일부면 from·to, 본문 여러 문단이면 그 문단들 통째로
export function fromSelection(doc, slots, slotOf, a, b) {
    const rng = normalize(a, b);
    if (!rng) return [];
    const s = slotOf(rng.start), e = slotOf(rng.end);
    if (!s || !e) return [s || e].filter(Boolean).map(refOf);
    if (s.key === e.key) {
        const from = offIn(doc, s, rng.start), to = offIn(doc, s, rng.end);
        return [from <= 0 && to >= [...s.text].length ? refOf(s) : { ...refOf(s), from, to }];
    }
    if (s.kind !== 'para' || e.kind !== 'para') return slots.filter(x => x.key === s.key || x.key === e.key).map(refOf);
    const last = rng.end.off === 0 ? e.para - 1 : e.para;   // 다음 문단 맨 앞까지 끌린 것은 그 문단을 고른 게 아님
    return slots.filter(x => x.kind === 'para' && x.sec === s.sec && x.para >= s.para && x.para <= last).map(refOf);
}

// 칸 블록 → 걸린 칸들
export function fromBlock(doc, slots, b) {
    const r = tableRef(b.table), by = new Map(slots.map(s => [s.key, s]));
    return cellsIn(doc, b).map(k => by.get(`c|${r.sec}|${r.pp}|${JSON.stringify(cellPath(r, k.cellIdx))}`)).filter(Boolean).map(refOf);
}

export const pieceOf = t => (t.from == null ? t.text : cut(t.text, t.from, t.to));
// 수식까지 보이는 글 (AI 에게 보내고 견주는 것): 있는 수식은 ⟦한글 수식 글⟧ 로
export const pieceWith = (t, eqs) => (eqs.length ? withEqs(t.text, eqs, t.from ?? 0, t.to ?? undefined) : pieceOf(t));
export const wholeOf = (t, piece, eqs = []) => (t.from == null ? piece : withEqs(t.text, eqs, 0, t.from) + piece + withEqs(t.text, eqs, t.to));

// 문서가 바뀐 뒤 댓글을 옮김: 앞 칸 목록 → 지금 칸 목록 (위에 문단이 늘어도 제자리를 따라감).
// 돌려줌: { targets, edited(그 글을 직접 고침) } 또는 null(자리가 없어짐)
export function carry(link, before, now, targets) {
    const old = new Map(before.map(s => [s.key, s])), cur = new Map(now.map(s => [s.key, s]));
    let edited = false;
    const out = [];
    for (const t of targets) {
        const key = link.get(t.key);
        if (key) { out.push({ ...t, key }); continue; }
        // 글이 달라졌음: 칸 수가 그대로면 같은 자리의 고친 글
        const s = old.has(t.key) && before.length === now.length ? cur.get(t.key) : null;
        if (!s || s.kind !== t.kind) return null;
        edited = true;
        out.push(refOf(s));
    }
    return { targets: out, edited };
}
export function linkOf(before, now) {
    const map = list => ({ entries: list.map((s, i) => ({ id: i + 1, kind: s.kind, row: s.row, col: s.col, idx: s.idx, text: s.text })), tables: [] });
    const { ids } = follow(map(before), map(now));
    return new Map([...ids].map(([a, b]) => [before[a - 1].key, now[b - 1].key]));
}

// 고친 글 넣기: targets 와 같은 차례의 texts(고른 조각의 새 글, 안 바뀐 곳은 null). slots 는 지금 칸 목록. 넣은 칸 열쇠를 돌려줌
export function apply(doc, slots, targets, texts) {
    const by = new Map(slots.map(s => [s.key, s]));
    const todo = targets.map((t, i) => ({ t, s: by.get(t.key), text: texts[i] })).filter(x => x.text != null);
    for (const { t, s } of todo) if (!s || readSlot(doc, s) !== t.text) throw new Error('그사이 이 부분의 글이 바뀌었어요');
    todo.sort((a, b) => b.s.sec - a.s.sec || b.s.para - a.s.para);   // 아래부터 — 문단이 늘거나 줄어도 위 번호가 안 밀리게
    batch(doc, () => {
        for (const { t, s, text } of todo) {
            const eqs = eqsIn(doc, s), whole = wholeOf(t, text, eqs);
            writeKeep(doc, s, whole, eqs.length ? { known: lift(doc, s) } : {});
            if (s.kind === 'para' && !whole && t.text) dropEmptyPara(doc, { sec: s.sec, para: s.para, off: 0, cell: null });   // 지운 문단은 빈 줄도 없앰
        }
    });
    for (const { s } of todo) if (s.kind !== 'para') fitAt(doc, { sec: s.sec, para: s.para, off: 0, cell: { pp: s.para, path: s.path.map(x => ({ ...x })) } });   // 칸이 쪽보다 길어지면 나뉘게
    return todo.map(x => x.s.key);
}
