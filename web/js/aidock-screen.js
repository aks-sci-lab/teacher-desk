// 오른쪽 AI 채팅창 '지금 화면 같이 보내기'에 보낼 화면 글 (aidock.js 에서 나눔, 0.6.171 — 600줄 넘지 않게)
const $ = id => document.getElementById(id);
export const SCREEN_LIMIT = 12000;   // 서버가 업무자료 AI 에 맞춰 다시 자름 (LM Studio 6,000자 · CLI 12,000자)

// 보이는 글만 (단추·고르기 칸 글자는 빼서 AI 가 읽기 쉽게)
// 12-10 점검: 학급 자리처럼 내용이 든 단추(data-ai-keep)는 넣고, 한글 문서 쪽 그림(글자 하나씩 쪼개짐)·눈금자·접힌 도움말은 뺌
const SKIP = 'button:not([data-ai-keep]), select, script, style, svg, .hwp-page, .hwp-ruler, details:not([open]) > :not(summary), [data-ai-skip], [aria-hidden="true"]';
function visibleText(root) {
    if (!root) return '';
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.nodeValue.trim();
        const p = n.parentElement;
        if (!t || !p || p.closest(SKIP)) continue;
        if (!p.getClientRects().length) continue;   // 숨은 칸
        out.push(t);
    }
    return out.join('\n');
}

// 지금 보고 있는 화면: 열린 팝업 > 앞에 있는 떠 있는 문서 창(0.6.136) > 작업 영역의 탭 > 목록 패널
// docText: 화면에 한글 문서가 열려 있으면 그 글(문단 그대로)을 쪽 그림 대신 한 번만 넣음
// 12-10 점검 부장 고-7: 팝업을 닫고 채팅을 열 때(공문 [보고서 초안]) 닫기 전 화면을 한 번 붙들어 둠 — 다음 질문 한 번에만 씀
let held = null;
export function holdScreen(shot) { held = shot && shot.text ? { shot, at: Date.now() } : null; }

export function screenText(docText = null) {
    if (held) { const h = held; held = null; if (Date.now() - h.at < 10 * 60e3) return h.shot; }   // 10분 지나면 지금 화면
    const popup = [...document.querySelectorAll('.popup-pane')].pop();
    const win = !popup ? document.querySelector('#dw-layer .dw.focus:not([hidden])') : null;
    const tab = document.querySelector('#tab-list .tab.on');
    const pane = popup || win?.querySelector('.dw-body > *') || document.querySelector('#editor .pane.on');
    let title = popup ? (popup.closest('.modal')?.querySelector('.modal-head h2')?.textContent || '')
        : win ? (win.querySelector('.dw-title')?.textContent || '') : (tab?.title || '');
    let text = visibleText(pane);
    const doc = pane?.querySelector('.hwp-page') && docText ? String(docText() || '').trim() : '';
    if (doc) text += '\n[열린 문서 글]\n' + doc;
    // 다른 창(iframe)으로 든 화면은 글을 읽을 수 없어 그 화면이 건네는 글을 씀 (교육과정: 열어 둔 편제표 + 점검표 결과)
    const framed = [...(pane?.querySelectorAll('iframe') || [])].map(f => f.aiText?.() || '').filter(Boolean).join('\n');
    if (framed) text = framed;
    if (pane) {
        // 입력 칸에 쓴 글(문서 작성 등)도 함께. 비밀번호·숨은 칸은 뺌
        const typed = [...pane.querySelectorAll('textarea, input[type=text], input[type=search]')]
            .filter(f => f.value.trim() && f.offsetParent !== null).map(f => f.value.trim());
        if (typed.length) text += '\n[입력한 글]\n' + typed.join('\n');
    }
    // 목록 패널(수신함 목록·출석부 반 목록 등)이 보이면 그 글도 뒤에 붙임
    const side = $('side');
    const sideText = !popup && side && side.offsetParent !== null ? visibleText($('side-body')).trim() : '';
    if (sideText) text = `${text.trim()}\n[왼쪽 목록: ${$('side-title')?.textContent || ''}]\n${sideText.slice(0, 2500)}`;
    if (!title) title = $('side-title')?.textContent || '';
    text = text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    return { title: title.trim(), text: text.length > SCREEN_LIMIT ? text.slice(0, SCREEN_LIMIT) : text, full: text.length };
}
