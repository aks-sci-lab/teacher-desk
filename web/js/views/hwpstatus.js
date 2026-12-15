// 한글 편집기 아래 상태 줄 (D4 2026-12-15): 지금 쪽 / 전체 쪽 · 글자 수(고른 글 → 커서가 있는 표 칸 → 문서 전체)와 나이스 바이트 · 확대.
// 틀은 엑셀과 같은 ../edkit/status.js. 문서 오른쪽 아래 떠 있던 확대 상자를 이 줄 오른쪽으로 옮김.
// hwpedit.js 는 status()·drawSelection() 에서 refresh() 만 부름(쪽은 굴릴 때도) — 세는 일은 손을 멈춘 뒤 한 번.
import { el } from '../ui.js';
import * as ST from '../edkit/status.js';
import * as S from '../hwp/selection.js';

export function mountStatus(ed) {
    const st = ST.statusBar('hwp-status');
    const page = el('span.ed-st-page', { title: '지금 보는 쪽 / 전체 쪽' });
    st.where.append(page);
    st.sum.title = ST.COUNT_TIP;
    ed.zoomBar = ST.zoomBox({ fitPage: () => ed.fit('page'), fitWidth: () => ed.fit('width'), step: d => ed.zoom(d), reset: () => ed.zoomTo(1), value: ed.scale });
    st.tail.append(ed.zoomBar);
    let raf = 0, timer = 0;
    const refresh = () => {
        if (!raf) raf = requestAnimationFrame(() => { raf = 0; pageAt(ed, page); });
        clearTimeout(timer);
        timer = setTimeout(() => count(ed, st.sum), 150);
    };
    ed.desk.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; pageAt(ed, page); }); }, { passive: true });
    return { bar: st.bar, refresh, dispose() { cancelAnimationFrame(raf); clearTimeout(timer); } };
}

// 화면 위쪽 3분의 1 줄에 걸린 쪽
function pageAt(ed, out) {
    const n = ed.doc?.pageCount?.() || 0;
    const pages = ed.pageCache || [];
    if (!n || !pages.length) { out.textContent = ''; return; }
    const mid = ed.desk.scrollTop + ed.desk.clientHeight / 3;
    let i = pages.findIndex(c => c.pageEl.offsetTop + c.pageEl.offsetHeight > mid);
    if (i < 0) i = pages.length - 1;
    out.textContent = `${i + 1} / ${n}쪽`;
}

function count(ed, out) {
    if (!ed.doc) { out.textContent = ''; return; }
    let what = '문서', text = '';
    try {
        if (ed.hasSel()) { what = '고른 글'; text = S.selectedText(ed.doc, ed.anchor, ed.caret); }
        else if (ed.caret?.cell) { what = '이 칸'; text = cellText(ed.doc, ed.caret); }
        else text = docText(ed);
    } catch { out.textContent = ''; return; }
    if (text == null) { setTimeout(() => count(ed, out), 600); return; }   // 아직 안 그린 쪽이 있으면 다 그린 뒤
    out.textContent = ST.countLine(what, ST.countText(text));
}

// 문서 전체 글: 본문 문단 + 표 칸(칸 안 표는 글 문단만). 두 쪽에 걸친 문단은 한 번만. 안 그린 쪽이 남았으면 null
function docText(ed) {
    const pages = ed.pageCache || [];
    if (pages.some(c => c.unrendered || c.hitsDirty)) return null;
    const seen = new Map();
    for (const c of pages) for (const s of c.slots) {
        if ((s.kind === 'para' || s.kind === 'cell' || s.kind === 'cellpara') && !seen.has(s.key)) seen.set(s.key, s.text || '');
    }
    return [...seen.values()].join('\n');
}

// 커서가 있는 표 칸의 글 전체 (칸 안 문단 모두, 엔진에서 바로 — 치는 중에도 맞게)
export function cellText(doc, pos) {
    const path = pos.cell.path.map(x => ({ ...x }));
    const last = path[path.length - 1];
    const n = doc.getCellParagraphCountByPath(pos.sec, pos.cell.pp, JSON.stringify(path));
    const lines = [];
    for (let i = 0; i < n; i++) {
        last.cellParaIndex = i;
        const j = JSON.stringify(path);
        const len = doc.getCellParagraphLengthByPath(pos.sec, pos.cell.pp, j);
        lines.push(len ? doc.getTextInCellByPath(pos.sec, pos.cell.pp, j, 0, len) : '');
    }
    return lines.join('\n');
}
