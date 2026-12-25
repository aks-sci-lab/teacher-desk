// '설정 → ○○ 에서 켜세요' 글 옆의 [설정 열기] (업무 흐름 검토 2026-12-25): 글만 읽고 메뉴를 찾아가지 않게, 누르면 그 칸이 바로 열림.
// 떠 있던 작은 창·팝업은 설정을 가리므로 닫음(글을 쓰던 팝업은 그대로 둠 — closeModals).
import { el, closeModals, settingsIn } from './ui.js';
import { showView } from './shell.js';
import { closePopover } from './popover.js';
import { openSettings } from './lazyviews.js';

// group: 설정 묶음 id (settings.js GROUPS — ai·folder·evalcloud·telegram …)
export function goSettings(group) {
    closePopover();
    closeModals();
    showView('settings');
    openSettings(group);
}

export const settingsBtn = (group, label = '설정 열기') =>
    el('button.btn.small', { type: 'button', onclick: () => goSettings(group) }, label);

// AI 채팅의 답 말풍선({ node, body })에 오류 글. '설정 → ○○' 을 가리키는 글이면 [설정 열기]도 (aidock.js)
export function showFail({ node, body }, e) {
    node.classList.remove('wait');
    node.classList.add('err');
    body.textContent = e.message || String(e);
    const set = settingsIn(body.textContent);
    if (set) node.append(settingsBtn(set));
}
