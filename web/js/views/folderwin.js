// 📂 업무 폴더 떠 있는 창: 메뉴를 바꾸면 저절로 접기·Esc 로 접기 (선생님 2026-12-07 가상 교사 점검 '정할 것 B'
// "파일을 업로드하는 메뉴가 없으면 접고 있으면 esc로 접기").
// - 옮겨 간 메뉴에 파일을 올리거나 끌어다 놓을 자리(파일 고르기 칸, 업무 폴더 파일을 받는 끌어 놓기 칸)가 없으면 창을 접음
//   (아래 '열린 창' 줄에 남아 다시 누르면 펼침). 있으면 그대로 두어 끌어다 놓을 수 있게.
// - Esc: 앱 팝업·작은 창이 떠 있지 않을 때 누르면 맨 위 창부터 (🧹 정리 팝업은 닫고, 업무 폴더 창은 접음).
import { on } from '../shell.js';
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

// 지금 보이는 화면에 파일을 올릴 자리가 있는지
export function hasUploadSpot(root = document) {
    const panes = [...root.querySelectorAll('#editor > .pane.on')];
    for (const pane of panes) {
        if (pane.querySelector('input[type=file], [data-drop-desk]')) return true;
        for (const fr of pane.querySelectorAll('iframe')) {   // 교육과정(같은 주소 iframe) 안 올리기 칸
            try { if (fr.contentDocument?.querySelector('input[type=file]')) return true; } catch (e) { /* 다른 주소 */ }
        }
    }
    return false;
}

const fold = () => { if (win && !win.min) win.minimize(); };

on('view', id => {
    if (!win || win.min || id === 'files') return;
    setTimeout(() => { if (!hasUploadSpot()) fold(); }, 800);   // 화면이 그려질 때까지 조금 기다림
});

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
