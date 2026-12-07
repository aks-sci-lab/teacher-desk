// 📂 업무 폴더 떠 있는 창: 메뉴를 바꾸면 저절로 접기·Esc 로 접기 (선생님 2026-12-07 가상 교사 점검 '정할 것 B'
// "파일을 업로드하는 메뉴가 없으면 접고 있으면 esc로 접기").
// - 옮겨 간 메뉴에 파일을 올리거나 끌어다 놓을 자리(파일 고르기 칸, 업무 폴더 파일을 받는 끌어 놓기 칸)가 없으면 창을 접음
//   (아래 '열린 창' 줄에 남아 다시 누르면 펼침). 있으면 그대로 두어 끌어다 놓을 수 있게.
// - Esc: 앱 팝업·작은 창이 떠 있지 않을 때 누르면 창을 접음.
import { on } from '../shell.js';
import { modalCount } from '../ui.js';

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

document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || !win || win.min) return;
    if (modalCount() > 0 || document.querySelector('.pop-card, .ctx-menu')) return;   // 팝업·작은 창이 먼저
    fold();
});
