// 한글 편집기 → AI 채팅창 '문서에 넣기·표 고치기' 도우미 (2026-12-15, hwpedit.js 가 더 길어지지 않게 따로).
// 문서 지도(표 모양 그대로·표 안의 표 포함, tableplan.js)·미리보기·한 번에 넣기(되돌리기 한 번).
// ed: 편집기(Editor) — doc·pageCache·rev·flushTyping()·change(fn)·flashAi(keys) 를 씀
import { pageSlots } from './core.js';
import { docMap, runPlan, previewPlan } from './tableplan.js';

export function planHelper(ed, labelOf) {
    // 아직 안 그린 쪽의 표도 지도에 (여러 쪽 양식)
    const slots = () => (ed.pageCache || []).flatMap((c, p) => {
        if (c.slots?.length) return c.slots;
        try { return pageSlots(ed.doc, p); } catch { return []; }
    });
    const map = () => docMap(ed.doc, slots(), labelOf);
    return {
        cells: () => map().entries,
        docMap: map,
        rev: () => ed.rev,
        alive: () => !!ed.doc,   // 탭을 닫은 뒤의 옛 카드인지
        previewPlan: (m, plan) => { if (!ed.doc) throw new Error('문서를 닫았어요'); ed.flushTyping(); return previewPlan(ed.doc, m, plan); },
        // → { done, rev } 또는 { done: 0, error }. 하나라도 안 되면 통째로 안 함(Editor.change 가 스냅숏으로 되돌림)
        applyPlan: (m, plan) => {
            if (!ed.doc) return { done: 0, closed: true };
            ed.flushTyping();
            let r = null;
            try { ed.change(() => { r = runPlan(ed.doc, m, plan); }); } catch (e) { return { done: 0, error: e.message || String(e) }; }
            if (!r) return { done: 0 };
            ed.flashAi(r.keys);
            return { done: r.keys.length + (plan.ops || []).filter(o => o.on !== false).length, rev: ed.rev, fitted: r.fitted };
        },
    };
}
