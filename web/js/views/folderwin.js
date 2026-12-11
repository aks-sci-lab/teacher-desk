// 📂 업무 폴더 떠 있는 창: Esc 로 접기.
// - 12-11 선생님: '메뉴를 바꾸면 저절로 접기'(12-07 정할 것 B)는 없앰. 저절로 바뀌는 동작보다 예측 가능하게 —
//   창은 Esc·✕·접기(–)로만 접히고, 메뉴를 바꿔도 그대로 있음 (같은 메뉴를 다시 눌러 안 접히는 일도 없어짐).
// - Esc: 앱 팝업·작은 창이 떠 있지 않을 때 누르면 맨 위 창부터 (🧹 정리 팝업은 닫고, 업무 폴더 창은 접음).

import { modalCount, toast } from '../ui.js';
import { folderUse, tidyOn } from '../store.js';
import { listWins } from '../docwin.js';

export { tidyOn };   // files.js 가 정리 단추를 숨길 때 (F4)

// F4 (선생님 2026-12-08 "업무 폴더도 사용을 할지 말지 선택하게"): ⚙ 설정 › 📂 업무 폴더 '업무 폴더 쓰기'를 끄면
// 어디서 업무 폴더 창·정리 도우미를 불러도 그 창 대신 설정을 엶. 꺼져 있으면 true.
export function folderOff() {
    if (folderUse()) return false;
    toast('업무 폴더 쓰기가 꺼져 있어요. ⚙ 설정 › 📂 업무 폴더에서 켜면 쓸 수 있어요.');
    import('./settings.js').then(m => m.openSettings('folder'));
    return true;
}

let win = null;   // files.js 가 창을 열고 닫을 때 알려 줌

export function setFolderWin(w) { win = w || null; }

const fold = () => { if (win && !win.min) win.minimize(); };

// Esc 는 맨 위 창부터 (12-09 업무 흐름 검토 '확정 흐름'): 🧹 정리 팝업이 위면 팝업만 닫고, 다음 Esc 에 업무 폴더 창을 접음.
// 문서 창이 맨 위면 아무것도 안 함 (고치던 문서를 Esc 로 잃지 않게)
export function topWin() {
    const open = listWins().filter(w => !w.min && w.box?.isConnected);
    return open.reduce((a, b) => (a && (Number(a.box.style.zIndex) || 0) >= (Number(b.box.style.zIndex) || 0) ? a : b), null);
}
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
    if (modalCount() > 0 || document.querySelector('.pop-card, .ctx-menu')) return;   // 팝업·작은 창이 먼저
    const top = topWin();
    if (top?.id === 'tidy') { top.destroy(); return; }
    if (win && !win.min && top === win) fold();
});
