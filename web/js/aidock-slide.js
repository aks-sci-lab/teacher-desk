// 오른쪽 AI 채팅창의 밀려나오는 창 (0.6.51, 0.6.142 aidock.js 에서 나눔 — 600줄 넘지 않게)
// 움직임(마우스 1초 → 열림, 5초 안 쓰면 들어감, 바깥 누르기·Esc 로 닫기, 좁은 화면이면 왼쪽 💬 메신저 칸과 하나만)은
// 왼쪽 💬 메신저 칸과 같이 쓰는 slidepanel.js 에 있음 (0.6.145)
// - 띠를 누르거나 Ctrl+J (또는 Ctrl+Shift+Space) 로도 바로 열고 입력 칸으로
// - 📌 고정을 켜면 예전처럼 오른쪽에 늘 붙어 있음 (화면 배치에 저장)
import { el } from './ui.js';
import { getLayout } from './shell.js';
import { slidePanel } from './slidepanel.js';

const $ = id => document.getElementById(id);

export function createSlide({ isBusy }) {
    const app = $('app');
    const dock = $('dock');
    const textarea = () => dock.querySelector('.dock-input textarea');
    const rail = el('div#dock-rail', { title: 'AI 채팅 (마우스를 올려 두거나 누르기 · Ctrl+J)', onclick: () => open({ hover: false, focus: true }) },
        el('button.dock-rail-tab', { type: 'button', 'aria-label': 'AI 채팅 열기 (Ctrl+J)' },
            el('span.dock-rail-ico', '✦'), el('span.dock-rail-lbl', 'AI')));
    app.append(rail);
    const panel = slidePanel({
        name: 'ai', app, panel: dock, rail, slidClass: 'dock-slid',
        floating: () => !getLayout().dockPinned && app.classList.contains('dock-float'),
        stayOpen: () => isBusy() || !!textarea()?.value.trim(),   // 쓰는 중·답 기다리는 중이면 그대로
        // AI 채팅창에서 띄운 확인 창 안을 누를 때, 또는 문서 작성 중 직접 연 채팅은 문서 편집 클릭에도 유지
        ignore: '#ipop, .modal-back, .sr-pop, #find, #toasts',
        keepOnClick: (t, engaged) => engaged && app.dataset?.view === 'documents' && !!t.closest?.('#main'),
    });
    function open({ hover = false, focus = false } = {}) {
        panel.open({ hover });
        if (focus) setTimeout(() => textarea()?.focus(), 0);
    }
    window.addEventListener('keydown', e => {
        // Ctrl+J: 열고 입력 칸으로 (열려 있고 입력 칸에 있으면 닫기). 한글 편집기 단축키와 겹치지 않음
        const ctrlJ = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyJ';
        const ctrlSpace = e.ctrlKey && e.shiftKey && e.code === 'Space';
        if (!ctrlJ && !ctrlSpace) return;
        e.preventDefault();
        if (ctrlJ && panel.isShown() && panel.isEngaged() && dock.contains(document.activeElement)) panel.close();
        else open({ focus: true });
    });
    return { open, close: panel.close };
}
