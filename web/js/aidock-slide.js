// 오른쪽 AI 채팅창의 밀려나오는 창 (0.6.51, 0.6.140 aidock.js 에서 나눔 — 600줄 넘지 않게)
import { el } from './ui.js';
import { on, getLayout } from './shell.js';
import { hasFileDrag } from './filedrag.js';

const $ = id => document.getElementById(id);
// ---------------------------------------------------------------- 밀려나오는 창 (0.6.51)
// 선생님 제안: 마우스가 오른쪽 끝에 가면 옆에서 밀려나오는 창.
// - 오른쪽 끝 얇은 'AI' 띠에 마우스를 1초 올려 두면 밀려나옴 → 5초 동안 누르거나 쓰지 않으면 다시 들어감
//   (창 위에 마우스가 있는 동안은 읽는 중으로 보고 기다렸다가, 창 밖으로 나간 뒤 5초)
// - 창 안을 누르거나 글을 쓰기 시작하면 저절로 닫히지 않음 → 바깥을 누르거나 Esc·» 로 닫기
// - 띠를 누르거나 Ctrl+J (또는 Ctrl+Shift+Space) 로도 바로 열고 입력 칸으로
// - 📌 고정을 켜면 예전처럼 오른쪽에 늘 붙어 있음 (화면 배치에 저장)
const OPEN_DELAY = 1000;
const IDLE_CLOSE = 5000;
export function createSlide({ isBusy }) {
    const app = $('app');
    const dock = $('dock');
    const rail = el('div#dock-rail', { title: 'AI 채팅 (마우스를 올려 두거나 누르기 · Ctrl+J)', onclick: () => open({ hover: false, focus: true }) },
        el('button.dock-rail-tab', { type: 'button', 'aria-label': 'AI 채팅 열기 (Ctrl+J)' },
            el('span.dock-rail-ico', '✦'), el('span.dock-rail-lbl', 'AI')));
    app.append(rail);
    let shown = false;
    let engaged = false;   // 누르거나 썼으면 저절로 닫히지 않음
    let over = false;
    let openTimer = 0;
    let closeTimer = 0;
    const floating = () => !getLayout().dockPinned && app.classList.contains('dock-float');
    const textarea = () => dock.querySelector('.dock-input textarea');

    function setShown(v) {
        shown = v;
        dock.classList.toggle('slid', v);
        app.classList.toggle('dock-slid', v);
        rail.querySelector('button').setAttribute('aria-expanded', String(v));
    }
    function armClose() {
        clearTimeout(closeTimer);
        if (!shown || engaged || over || !floating()) return;
        closeTimer = setTimeout(() => {
            if (engaged || over || isBusy() || textarea()?.value.trim()) return;   // 쓰는 중·답 기다리는 중이면 그대로
            close();
        }, IDLE_CLOSE);
    }
    function open({ hover = false, focus = false } = {}) {
        clearTimeout(openTimer);
        if (!floating()) { if (focus) setTimeout(() => textarea()?.focus(), 0); return; }
        if (!shown) setShown(true);
        if (!hover) engaged = true;
        armClose();
        if (focus) setTimeout(() => textarea()?.focus(), 0);
    }
    function close() {
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        engaged = false;
        if (!shown) return;
        if (dock.contains(document.activeElement)) document.activeElement.blur();
        setShown(false);
    }
    function engage() {
        if (!shown || !floating()) return;
        engaged = true;
        clearTimeout(closeTimer);
    }

    // 오른쪽 끝 띠: 1초 머물면 열림 · 파일을 끌어오면 바로 열림
    rail.addEventListener('pointerenter', e => {
        if (e.pointerType === 'touch' || shown) return;
        clearTimeout(openTimer);
        openTimer = setTimeout(() => open({ hover: true }), OPEN_DELAY);
    });
    rail.addEventListener('pointerleave', () => clearTimeout(openTimer));
    const onRailDrag = e => {
        if (!hasFileDrag(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        open({ hover: true });
    };
    rail.addEventListener('dragenter', onRailDrag);
    rail.addEventListener('dragover', onRailDrag);
    // 창 위에 있는 동안은 기다리고, 나가면 다시 5초
    dock.addEventListener('pointerenter', () => { over = true; clearTimeout(closeTimer); });
    dock.addEventListener('pointerleave', () => { over = false; armClose(); });
    dock.addEventListener('dragenter', e => { if (hasFileDrag(e)) { over = true; clearTimeout(closeTimer); } });
    dock.addEventListener('pointerdown', engage);
    dock.addEventListener('keydown', engage);
    dock.addEventListener('input', engage);
    // 단추·칸으로 들어오면(Tab, 한글 편집기 'AI 도움') 열어 둠
    dock.addEventListener('focusin', () => { if (floating() && !shown) setShown(true); engage(); });

    // 바깥을 누르면 닫힘 (AI 채팅창에서 띄운 확인 창 안을 누를 때, 또는 문서 작성 중 직접 연 채팅은 문서 편집 클릭에도 유지)
    document.addEventListener('pointerdown', e => {
        if (!shown || !floating()) return;
        const t = e.target;
        if (dock.contains(t) || rail.contains(t) || t.closest?.('.modal-back, .sr-pop, #find, #toasts')) return;
        if (engaged && app.dataset?.view === 'documents' && t.closest?.('#main')) return;
        close();
    }, true);
    window.addEventListener('keydown', e => {
        // Ctrl+J: 열고 입력 칸으로 (열려 있고 입력 칸에 있으면 닫기). 한글 편집기 단축키와 겹치지 않음
        const ctrlJ = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyJ';
        const ctrlSpace = e.ctrlKey && e.shiftKey && e.code === 'Space';
        if (ctrlJ || ctrlSpace) {
            e.preventDefault();
            if (ctrlJ && shown && engaged && dock.contains(document.activeElement)) close();
            else open({ focus: true });
            return;
        }
        if (e.key === 'Escape' && shown && floating() && !e.isComposing) {
            const inDock = dock.contains(e.target);
            if (!inDock && document.querySelector('.modal-back')) return;   // 확인 창이 떠 있으면 그 창부터
            if (inDock) e.preventDefault();
            close();
        }
    });
    // 고정을 켜고 끌 때
    on('layout', () => { if (!floating()) { clearTimeout(closeTimer); setShown(false); engaged = false; } });
    return { open, close };
}
