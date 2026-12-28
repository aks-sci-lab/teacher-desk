// '설정 → ○○ 에서 켜세요' 글 옆의 [설정 열기] (업무 흐름 검토 2026-12-25): 글만 읽고 메뉴를 찾아가지 않게, 누르면 그 칸이 바로 열림.
// 화면을 옮기지 않고 그 설정 창만 지금 화면 위에 뜸(2026-12-25 네 칸). 팝업 안에서 눌렀으면 닫을 때 그 팝업으로 돌아옴.
import { el, settingsIn } from './ui.js';
import { closePopover } from './popover.js';
import { openSettings } from './lazyviews.js';

// group: 설정 줄 이름이나 예전 묶음 이름 (setrows.js ROWS·OLD_IDS — ai·folder·evalcloud·telegram …)
export function goSettings(group) {
    closePopover();
    openSettings(group);
}

export const settingsBtn = (group, label = '설정 열기') =>
    el('button.btn.small', { type: 'button', onclick: () => goSettings(group) }, label);

// AI 채팅의 답 말풍선({ node, body })에 오류 글. '설정 → ○○' 을 가리키는 글이면 [설정 열기]도 (aidock.js)
export function showFail({ node, body }, e) {
    node.classList.remove('wait');
    node.classList.toggle('err', e.data?.kind !== 'halted');   // [그만]을 누른 것은 오류가 아님
    body.textContent = e.message || String(e);
    const set = settingsIn(body.textContent);
    if (set) node.append(settingsBtn(set));
}
