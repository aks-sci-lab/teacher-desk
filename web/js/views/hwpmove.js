// 커서 멀리 옮기기 (12-25 기능 검증 32): PageUp·PageDown(보이는 만큼) · Ctrl+Home·End(문서 처음·끝, 한컴 Ctrl+PageUp·PageDown 도) · Ctrl+←→(낱말).
// extend = 고르며 옮기기(Shift·F3 블록) — 고르기는 같은 칸·본문 안에서만 됨 (selection.js)
import * as C from '../hwp/caret.js';
import * as S from '../hwp/selection.js';
import * as HO from '../hwp/hanops.js';

export function page(ed, d, extend) {
    ed.flushTyping();
    const r = ed.caretRect(), inner = r && ed.pageCache[r.pageIndex]?.inner;
    if (!inner) return;
    const x = ed.prefX >= 0 ? ed.prefX : r.x, view = Math.max(80, ed.desk.clientHeight - 60), k = ed.scale, top0 = ed.desk.getBoundingClientRect().top - ed.desk.scrollTop,
        tops = ed.pageCache.map(c => c.inner.getBoundingClientRect().top - top0);
    const from = tops[r.pageIndex] + (r.y + r.height / 2) * k, max = tops.at(-1) + ed.pageCache.at(-1).info.height * k;
    const ok = p => p && (!extend || S.sameContainer(ed.anchor || ed.caret, p)) && !C.same(p, ed.caret);
    let pos = null, y = from + d * view;
    // 고칠 수 없는 자리(글상자)나 다른 칸이면 조금씩 더 가 봄
    for (let i = 0; i < 40 && !pos && y > 0 && y < max; i++, y += d * 24) {
        const n = Math.max(0, tops.findLastIndex(t => t <= y)), p = C.hit(ed.doc, n, x, Math.min((y - tops[n]) / k, ed.pageCache[n].info.height));
        if (ok(p)) pos = p;
    }
    if (!pos) return edge(ed, d > 0, extend);
    ed.desk.scrollTop += d * view;
    ed.prefX = x;
    ed.setCaret(pos, true, extend);
}

export function edge(ed, end, extend) {
    ed.flushTyping();
    let p;
    if (extend) { const a = S.allRange(ed.doc, ed.anchor || ed.caret); p = end ? a.caret : a.anchor; }
    else p = C.docEdge(ed.doc, end);
    if (!p) return;
    ed.setCaret(p, false, extend);
    ed.caretEl?.scrollIntoView({ block: 'center' });
}

export function word(ed, d, extend) {
    ed.flushTyping();
    const r = HO.wordRange(ed.doc, ed.caret, d > 0);
    ed.setCaret(r ? (d > 0 ? r.end : r.start) : C.moveH(ed.doc, ed.caret, d, !extend), false, extend);
}

// Ctrl 과 함께 누르는 옮기기 글쇠이면 할 일, 아니면 null
export function ctrlMove(ed, code, extend) {
    if (code === 'Home' || code === 'PageUp') return () => edge(ed, false, extend);
    if (code === 'End' || code === 'PageDown') return () => edge(ed, true, extend);
    if (code === 'ArrowLeft' || code === 'ArrowRight') return () => word(ed, code === 'ArrowRight' ? 1 : -1, extend);
    return null;
}
