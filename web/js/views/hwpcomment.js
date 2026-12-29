// 한글 편집기 [댓글] — 누른 문단·표 칸, 끌어 고른 글·칸 블록에 AI 에게 할 말을 다는 곳. 댓글 칸·견주기는 ../edkit/comments.js(엑셀과 공통), 계산은 ../hwp/comment.js.
// 한컴 [메모](hwpmemo.js)와 다름: 메모는 파일에 남는 글, 댓글은 이 화면에서 AI 에게 고쳐 달라는 말이라 파일에 안 들어감.
import { el, toast } from '../ui.js';
import { icon } from '../icons.js';
import { slotLabel, readSlot } from '../hwp/core.js';
import { headsOf } from '../hwp/docput.js';
import * as X from '../hwp/comment.js';
import { eqsIn, readable } from '../hwp/mathtext.js';
import * as BL from './hwpblock.js';
import { Comments, PIN } from '../edkit/comments.js';

const short = t => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 16 ? `${s.slice(0, 16)}…` : s; };
const slotsNow = ed => X.allSlots(ed.doc, ed.pageCache);
// 고른 글 + 그 안의 수식 (AI 가 수식을 알고 고치게)
function withEq(ed, slots, t) {
    const s = slots.find(x => x.key === t.key);
    try { return X.pieceWith(t, s ? eqsIn(ed.doc, s) : []); } catch { return X.pieceOf(t); }
}
// 댓글이 걸린 곳의 네모들 [{ p, x1, y1, x2, y2 }]. 쪽을 넘는 칸은 여러 조각, 글 일부만 골랐으면 그 글 자리만
function spots(ed, t) {
    const all = (ed.pageCache || []).flatMap((c, p) => c.slots.filter(s => s.key === t.key).map(s => ({ p, s, x1: s.x1, y1: s.y1, x2: Math.min(s.x2, c.info.width), y2: s.y2 })));
    if (t.from == null || !all.length) return all;
    try {
        const part = X.partRects(ed.doc, all[0].s, t).map(r => ({ p: r.pageIndex, x1: r.x, y1: r.y, x2: r.x + r.width, y2: r.y + r.height }));
        return part.length ? part : all;
    } catch { return all; }
}

function hostOf(ed) {
    return {
        wrap: ed.wrap, area: ed.desk,
        alive: () => !!ed.doc,
        hint: '고칠 곳을 누르고 댓글을 적으세요 · 글을 끌면 그 글만',
        docName: () => ed.savedName || ed.src.name,
        focus: () => (ed.caret ? ed.ime : ed.desk).focus({ preventScroll: true }),
        redraw: () => ed.pageCache?.forEach((c, p) => { if (!c.unrendered) drawPage(ed, p); }),
        name(ts) {
            const s = slotsNow(ed).find(x => x.key === ts[0].key);
            const what = ts[0].from != null ? '고른 글' : s && s.kind !== 'para' ? (s.label && !s.isLabel ? slotLabel(s) : '표 칸') : '문단';
            const n = ts.length > 1 ? ` ${ts.length}곳` : '';
            const text = short(X.pieceOf(ts[0]));
            return `${what}${n}${text ? ` “${text}”` : ' (빈칸)'}`;
        },
        items(ts) {
            const slots = slotsNow(ed);
            return ts.map(t => {
                const s = slots.find(x => x.key === t.key), { head, top } = s ? headsOf(slots, s) : {};
                const where = t.kind === 'para' ? '본문 문단' : ['표 칸', head && `줄: ${head}`, top && `열: ${top}`].filter(Boolean).join(' · ');
                return { text: withEq(ed, slots, t), where: t.from != null ? `${where}의 일부` : where, around: t.from != null ? X.pieceWith({ text: t.text }, s ? eqsIn(ed.doc, s) : []) : '' };
            });
        },
        piece(ts) { const slots = slotsNow(ed); return ts.map(t => withEq(ed, slots, t)); },
        shown: readable,   // 카드에서는 수식을 읽기 쉬운 한 줄로
        rect(ts) {
            let r = null;
            for (const t of ts) for (const s of spots(ed, t)) {
                const p = s.p, b = ed.pageCache[p].inner.getBoundingClientRect(), k = ed.scale || 1;
                const q = { left: b.left + s.x1 * k, right: b.left + s.x2 * k, top: b.top + s.y1 * k, bottom: b.top + s.y2 * k };
                r = r ? { left: Math.min(r.left, q.left), right: Math.max(r.right, q.right), top: Math.min(r.top, q.top), bottom: Math.max(r.bottom, q.bottom) } : q;
            }
            return r;
        },
        reveal(ts) {
            const at = spots(ed, ts[0])[0];
            if (at) ed.select(ts[0].key, true);
        },
        put(c, texts) {
            if (ed.viewing) ed.setViewing(false);
            ed.flushTyping();
            sync(ed, true);   // 아직 못 따라간 자리가 있으면 c.targets 를 옮김
            if (c.state === 'fail') throw new Error('그사이 이 부분의 글이 바뀌었어요');
            let keys = [];
            BL.clear(ed);
            ed.caret = ed.anchor = null;   // 커서가 든 문단이 없어질 수 있음
            ed.change(() => { keys = X.apply(ed.doc, slotsNow(ed), c.targets, texts); });
            const rev = ed.rev;
            ed.flashAi(keys);
            return () => { if (ed.doc && ed.rev === rev) ed.undo(); else if (ed.doc) toast('그 뒤에 더 고친 것이 있어요. 왼쪽 [되돌리기]를 눌러 차례로 돌아가세요.'); };
        },
    };
}

const cm = ed => (ed.cmt ||= new Comments(hostOf(ed)));
export const isOn = ed => !!ed.cmt?.on;
export function toggle(ed) {
    if (!ed.doc) return;
    if (ed.viewing) ed.setViewing(false);
    ed.flushTyping();
    const c = cm(ed), t = !c.on && (ed.hasSel() || ed.cellBlock) ? grab(ed) : null;   // 글이나 칸을 골라 둔 채 누르면 바로 그곳에
    c.toggle();
    if (t) c.start(t);
    ed.refreshTools();
}
export function dispose(ed) { ed.cmt?.dispose(); }

// 지금 고른 것(칸 블록 → 고른 글 → 커서가 든 칸) → 댓글 달 곳. 고르기는 풀고 댓글 표시만 남김
function grab(ed) {
    const slots = slotsNow(ed), at = pos => { const s = ed.slotOf(pos); return s && slots.find(x => x.key === s.key); };
    let ts = [];
    if (ed.cellBlock) ts = X.fromBlock(ed.doc, slots, ed.cellBlock.b);
    else if (ed.hasSel()) ts = X.fromSelection(ed.doc, slots, at, ed.anchor, ed.caret);
    else { const s = at(ed.caret); if (s) ts = [{ key: s.key, kind: s.kind, text: readSlot(ed.doc, s) }]; }
    BL.clear(ed);
    ed.caret = ed.anchor = null;
    ed.drawSelection(); ed.drawCaret();
    return ts;
}

// 오른쪽 클릭 [댓글로 고치기…]: 켜지 않고 이곳에만
export function here(ed) { ed.flushTyping(); cm(ed).start(grab(ed)); }

// 문서를 누름 (hwpedit.js 쪽 mousedown). 댓글 중이면 보통 누르기·끌기가 끝난 뒤 고른 곳에 댓글 칸을 띄움. true = 편집기가 더 하지 않음
export function down(ed, e) {
    if (!isOn(ed) || ed.viewing || e.target.closest('.hwp-pic-hit, button, input, textarea')) return false;
    if (e.detail > 1) { e.preventDefault(); return true; }   // 두 번 누르기: 첫 번째에 이미 칸이 떴음
    window.addEventListener('mouseup', () => setTimeout(() => { if (ed.doc && isOn(ed)) cm(ed).start(grab(ed)); }), { once: true });
    return false;
}

// 문서가 바뀔 때마다 댓글 자리를 따라 옮김 (hwpedit.js mark 가 부름). 쪽을 다 그리기 전이면 다음에
export function sync(ed, force = false) {
    const c = ed.cmt;
    if (!c || !ed.doc) return;
    if (!c.list.length) { c.seen = null; return; }
    if (c.seen?.rev === ed.rev && c.seen.doc === ed.doc) return;
    if (!force && ed.pageCache?.some(p => p.unrendered || p.stale || p.hitsDirty)) return;
    const now = slotsNow(ed), before = c.seen?.slots;
    c.seen = { rev: ed.rev, doc: ed.doc, slots: now };
    if (!before) return;
    const link = X.linkOf(before, now);
    for (const x of [...c.list]) if (!x.gone) c.moved(x, X.carry(link, before, now, x.targets));
    c.h.redraw();
    c.place();
}

// 한 쪽에 댓글 표시: 고른 곳 테두리 + 오른쪽 위 번호표
export function drawPage(ed, p) {
    const c = ed.pageCache?.[p], list = ed.cmt?.list;
    if (!c?.inner) return;
    c.inner.querySelectorAll('.hwp-cmt-hl, .hwp-cmt-pin').forEach(n => n.remove());
    if (!list?.length) return;
    if (!ed.cmt.seen) sync(ed, true);   // 첫 댓글: 지금 칸 목록을 기억
    for (const m of list) {
        if (m.gone) continue;
        const at = m.targets.flatMap(t => spots(ed, t)).filter(s => s.p === p);
        if (!at.length) continue;
        for (const s of at) c.inner.append(el(`div.hwp-cmt-hl${ed.cmt.open === m ? '.on' : ''}`, { style: `left:${s.x1 - 3}px;top:${s.y1 - 3}px;width:${s.x2 - s.x1 + 6}px;height:${s.y2 - s.y1 + 6}px` }));
        const right = Math.max(...at.map(s => s.x2)), top = Math.min(...at.map(s => s.y1));   // 번호표는 고른 곳 오른쪽 위
        const [mark, tip] = PIN[m.state];
        const pin = el(`button.hwp-cmt-pin.${m.state}`, { type: 'button', title: `댓글 ${m.n}: ${tip}${m.say || m.said ? ` — ${short(m.say || m.said)}` : ''}`, 'aria-label': `댓글 ${m.n} ${tip}`,
            style: `left:${Math.min(right + 4, c.info.width - 44)}px;top:${Math.max(0, top - 10)}px`, onclick: e => { e.stopPropagation(); ed.cmt.show(m); } }, icon('comment'), mark || String(m.n));
        pin.addEventListener('mousedown', e => e.stopPropagation());
        c.inner.append(pin);
    }
}
