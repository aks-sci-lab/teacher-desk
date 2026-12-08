// ⬅ 뒤로 (12-08 갤럭시·아이폰식 사용성 점검 ⑤, 선생님 '묶음 1 작게 바로'): 폰의 뒤로 단추처럼
// 마우스 옆 '뒤로' 단추·Alt+← = 맨 위에 떠 있는 것(팝업·작은 메뉴·찾기 결과·쪽지 창·밀려나온 칸) 하나 닫기 → 떠 있는 게 없으면 바로 전 메뉴.
// 닫기는 그 창의 Esc 와 똑같이(입력 중인 팝업은 '입력한 내용이 있어요' 확인). 브라우저 뒤로 가기로 앱을 떠나지 않게 막음.
// 한글·엑셀 편집기가 Alt+← 를 쓰면(표 칸 너비) 그쪽이 먼저: 편집기가 처리한(preventDefault) 키는 건드리지 않음.
import { on, showView } from './shell.js';
import { toast } from './ui.js';
import { makeTrail } from './backtrail.js';

const trail = makeTrail();
on('view', id => trail.push(id));

const LAYERS = '[role="dialog"], [role="menu"], .slid';
const openLayers = () => [...document.querySelectorAll(LAYERS)].filter(n => !n.closest('[hidden]') && n.getClientRects().length > 0).length;
let lastAt = 0;

export function goBack() {
    lastAt = performance.now();
    const before = openLayers();
    if (before) {
        const ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
        (document.activeElement || document.body).dispatchEvent(ev);
        if (ev.defaultPrevented || openLayers() !== before) return 'closed';
    }
    const prev = trail.back();
    if (prev) { showView(prev); return 'view'; }
    toast('더 돌아갈 곳이 없어요', 'info', 1500);
    return 'none';
}

// 마우스 옆 '뒤로' 단추(4번째 단추): 누를 때 브라우저 뒤로 가기를 막고 앱 안에서 뒤로
window.addEventListener('mousedown', e => { if (e.button === 3 || e.button === 4) e.preventDefault(); }, true);
window.addEventListener('mouseup', e => {
    if (e.button === 3) { e.preventDefault(); goBack(); } else if (e.button === 4) e.preventDefault();   // 앞으로 단추는 아무 일 없음
}, true);
// Alt+← (편집기 등이 먼저 처리했으면 그대로)
window.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || e.isComposing) return;
    e.preventDefault();
    goBack();
});
// 그래도 브라우저 뒤로 가기가 일어나면(노트북 터치패드 쓸기·브라우저 뒤로 단추) 앱을 떠나지 않고 같은 일:
// 처음 누를 때 같은 주소 기록을 하나 더 쌓아 두고, 뒤로 가서 돌아오면 다시 쌓은 뒤 goBack.
let armed = false;
const arm = () => { if (armed) return; armed = true; history.pushState({ deskBack: true }, ''); };
window.addEventListener('pointerdown', arm, { capture: true });
window.addEventListener('keydown', arm, { capture: true });
window.addEventListener('popstate', e => {
    if (!armed || e.state?.deskBack) return;
    history.pushState({ deskBack: true }, '');
    if (performance.now() - lastAt > 500) goBack();   // 마우스 단추로 이미 처리한 것은 두 번 하지 않음
});
