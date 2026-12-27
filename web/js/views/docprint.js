// 🖨 문서 작성 인쇄 (선생님 2026-12-22 "문서 작성에서 프린트 기능도 넣어줘") — 한글·엑셀 편집기가 같이 씀.
// 앱 화면이 아니라 문서 쪽만: 쪽마다 용지 크기 그대로의 네모를 #print-area 에 넣고 브라우저 인쇄 창(미리 보기·프린터·쪽 범위)을 띄움.
// 여백은 쪽 그림 안에 이미 있으므로 종이 여백은 0. 크기·방향이 다른 쪽이 섞여도 되게 크기마다 @page 이름을 따로 줌.
import { el, clear, toast, guarded } from '../ui.js';
import { scopeSvgIds } from '../hwp/core.js';

const mm = px => `${(px * 25.4 / 96).toFixed(2)}mm`;
const YIELD_EVERY = 12;   // 긴 문서는 이만큼 그릴 때마다 화면에 숨 돌릴 틈을 줌

// pages: [{w, h (px, 96dpi), node}]
export function printPages(name, pages) {
    const sizes = new Map();
    const sheets = pages.map(p => {
        const key = `${mm(p.w)} ${mm(p.h)}`;
        if (!sizes.has(key)) sizes.set(key, `dp${sizes.size}`);
        // 높이를 조금 줄임: 반올림으로 종이보다 커지면 빈 쪽이 하나씩 더 나옴
        return el('div.dp-page', { style: `page:${sizes.get(key)};width:${mm(p.w)};height:calc(${mm(p.h)} - 0.3mm)` }, p.node);
    });
    const css = [...sizes].map(([size, id]) => `@page ${id} { size: ${size}; margin: 0; }`).join('\n');
    const area = document.getElementById('print-area'), title = document.title;
    clear(area, el('style', css), ...sheets);
    document.title = name.replace(/\.(hwpx?|xlsx)$/i, '');   // PDF 로 저장할 때 파일 이름
    window.addEventListener('afterprint', () => { document.title = title; clear(area); }, { once: true });
    window.print();
}

// 한글: 엔진이 그린 쪽 그림(SVG) 그대로 — 저장하지 않은 고침도 지금 문서에서 그리므로 같이 나옴
export async function printHwp(ed) {
    if (!ed.doc || ed.printing) return;
    ed.printing = true;
    try {
        ed.flushTyping();
        ed.pendingApply?.();
        const doc = ed.doc, n = doc.pageCount(), pages = [];
        if (n > YIELD_EVERY) toast(`인쇄할 ${n}쪽을 준비하고 있어요…`, 'info', 2000);
        for (let p = 0; p < n; p++) {
            if (p && p % YIELD_EVERY === 0) await new Promise(r => setTimeout(r));
            if (ed.doc !== doc) return;   // 준비하는 동안 문서를 닫거나 판을 되돌림
            const info = JSON.parse(doc.getPageInfo(p)), node = el('div.dp-hwp');
            if (ed.codes) doc.setShowControlCodes(false);   // 조판 부호는 화면에만
            try { node.innerHTML = scopeSvgIds(doc.renderPageSvg(p), `pr${p}-`); }
            finally { if (ed.codes) doc.setShowControlCodes(true); }
            pages.push({ w: info.width, h: info.height, node });
        }
        printPages(ed.savedName || ed.src.name || '문서', pages);
    } finally { ed.printing = false; }
}

// Ctrl+P: 편집 칸 안팎(칸에 쓰는 중·왼쪽 막대·오른쪽 칸) 어디서 눌러도 브라우저가 앱 화면을 찍지 않고 보이는 문서를 인쇄.
// 한글을 조합하는 중이면 브라우저 창만 막고, 편집기에 맡겨 조합이 끝난 뒤 한 번(waitIme — hwpkeys.js replayKey).
export function printKeyAnywhere(ed, run, { waitIme = false } = {}) {
    const onKey = e => {
        if (!ed.pane.isConnected) return document.removeEventListener('keydown', onKey, true);
        const other = e.target.closest?.('.hwp-wrap, .modal');   // 다른 문서 창 안이면 그 문서의 몫, 팝업 안은 팝업의 몫
        if (!isPrintKey(e) || e.defaultPrevented || !ed.pane.offsetParent || (other && !ed.pane.contains(other))) return;
        e.preventDefault();
        if (waitIme && (e.isComposing || e.keyCode === 229)) return;
        e.stopPropagation();
        guarded(run)();
    };
    document.addEventListener('keydown', onKey, true);
}

export const isPrintKey = e => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyP';
