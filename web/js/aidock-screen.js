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

// 입력 칸에 쓴 글(문서 작성·쪽지 답장 등). 비밀번호·숨은 칸은 뺌
function typedText(root) {
    const typed = [...root.querySelectorAll('textarea, input[type=text], input[type=search]')]
        .filter(f => f.value.trim() && f.offsetParent !== null).map(f => f.value.trim());
    return typed.length ? '\n[입력한 글]\n' + typed.join('\n') : '';
}

// 앞에 뜬 쪽지·공문 창의 번호 — '이 쪽지·이 공문' 을 알아듣는 데 씀
export const frontItemId = () => frontMemo()?.id || Number(document.querySelector('#ipop:not([hidden], .behind, .under)')?.dataset.item) || null;

// 쪽지 글은 화면 글자 대신 그 쪽지 것(box.aiText, messenger.js): 화면에는 앞뒤 대화 말풍선이 섞이고 날짜는 단추라 빠짐
// 앞에 떠 있는 쪽지 창(또는 크게 펼친 메신저의 쪽지 칸) → { box, id: 자료 번호(새 쪽지를 쓰는 중이면 null) }. 없으면 null
// 12-24 검증 A17: 쪽지를 열어 두고 '이 쪽지에서 내가 할 일은?' 이라고 물어도 뒤의 화면만 AI 에게 갔음
export function frontMemo() {
    const pop = $('mpop'), dock = $('mdock');
    const box = (pop && !pop.hidden && !pop.classList.contains('behind') && !pop.classList.contains('under') && pop.querySelector('.mcol-detail'))
        || (dock?.classList.contains('slid') && dock.querySelector('.mcol-detail'));
    if (!box || document.querySelector('.popup-pane')) return null;
    const id = Number(box.dataset.item) || null;
    return id || box.querySelector('.mc-body') ? { box, id } : null;
}

// 지금 보고 있는 화면: 열린 팝업 > 앞에 있는 떠 있는 문서 창(0.6.136) > 작업 영역의 탭 > 목록 패널
// docText: 화면에 한글 문서가 열려 있으면 그 글(문단 그대로)을 쪽 그림 대신 한 번만 넣음
export function screenText(docText = null) {
    // 앞에 떠 있는 공문 창도 팝업처럼 그 글을 (12-25 itemwin.js, 쪽지 창·문서 창 뒤로 가 있으면 빼고)
    const popup = [...document.querySelectorAll('.popup-pane')].pop() || document.querySelector('#ipop:not([hidden], .behind, .under) .ip-pane');
    const win = !popup ? document.querySelector('#dw-layer .dw.focus:not([hidden])') : null;
    const tab = document.querySelector('#tab-list .tab.on');
    const pane = popup || win?.querySelector('.dw-body > *') || document.querySelector('#editor .pane.on');
    let title = popup ? (popup.closest('.modal')?.querySelector('.modal-head h2')?.textContent || popup.closest('#ipop')?.getAttribute('aria-label') || '')
        : win ? (win.querySelector('.dw-title')?.textContent || '') : (tab?.title || '');
    let text = visibleText(pane);
    const doc = pane?.querySelector('.hwp-page') && docText ? String(docText() || '').trim() : '';
    if (doc) text += '\n[열린 문서 글]\n' + doc;
    // 다른 창(iframe)으로 든 화면은 글을 읽을 수 없어 그 화면이 건네는 글을 씀 (교육과정: 열어 둔 편제표 + 점검표 결과)
    const framed = [...(pane?.querySelectorAll('iframe') || [])].map(f => f.aiText?.() || '').filter(Boolean).join('\n');
    if (framed) text = framed;
    if (pane) {
        text += typedText(pane);
    }
    // 목록 패널(수신함 목록·출석부 반 목록 등)이 보이면 그 글도 뒤에 붙임
    const side = $('side');
    const sideText = !popup && side && side.offsetParent !== null ? visibleText($('side-body')).trim() : '';
    if (sideText) text = `${text.trim()}\n[왼쪽 목록: ${$('side-title')?.textContent || ''}]\n${sideText.slice(0, 2500)}`;
    if (!title) title = $('side-title')?.textContent || '';
    // 쪽지 창이 앞에 있으면 그 쪽지를 맨 앞에, 뒤의 화면은 그다음에
    const memo = frontMemo();
    if (memo) {
        text = `[앞에 열어 둔 쪽지]\n${((memo.id && memo.box.aiText?.() || visibleText(memo.box)) + typedText(memo.box)).slice(0, 8000)}\n[뒤에 보이는 화면: ${title.trim()}]\n${text}`;
        title = '열어 둔 쪽지';
    }
    text = text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    return { title: title.trim(), text: text.length > SCREEN_LIMIT ? text.slice(0, SCREEN_LIMIT) : text, full: text.length };
}
