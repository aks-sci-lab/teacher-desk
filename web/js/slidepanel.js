// 화면 끝에서 밀려나오는 칸 (0.6.51 오른쪽 AI 채팅창에서 나눔 → 0.6.145 왼쪽 💬 메신저 칸도 같이 씀)
// 선생님 제안: 마우스가 화면 끝에 가면 옆에서 밀려나오는 창.
// - 끝의 얇은 띠에 마우스를 1초 올려 두면 밀려나옴 → 5초 동안 누르거나 쓰지 않으면 다시 들어감
//   (칸 위에 마우스가 있는 동안은 읽는 중으로 보고 기다렸다가, 칸 밖으로 나간 뒤 5초)
// - 칸 안을 누르거나 글을 쓰기 시작하면 저절로 닫히지 않음 → 바깥을 누르거나 Esc 로 닫기
// - 파일을 끌어 띠에 대면 바로 열림
// - 화면이 좁으면(15.6인치 노트북) 한쪽을 펼칠 때 다른 쪽 칸은 저절로 접힘 (24인치는 둘 다 펼쳐 둘 수 있음)
import { on, emit } from './shell.js';
import { hasFileDrag } from './filedrag.js';

const OPEN_DELAY = 1000;
const IDLE_CLOSE = 5000;
export const BOTH_PANELS_FROM = 1600;   // 창 너비가 이보다 좁으면 왼쪽·오른쪽 칸 중 하나만 펼침

/**
 * slidePanel({ name, app, panel, rail, slidClass, floating(), stayOpen?(), ignore?, keepOnClick?(target, engaged), onShown?(v) })
 * floating(): 밀려나오는 모양일 때 true (📌 고정이면 false — 늘 붙어 있으므로 열고 닫지 않음)
 * stayOpen(): 저절로 닫히면 안 될 때 true (쓰는 중·답 기다리는 중)
 * ignore: 눌러도 닫히지 않는 바깥 자리 (CSS 선택자)
 */
export function slidePanel({ name, app, panel, rail, slidClass, floating, stayOpen = () => false, ignore = '', keepOnClick = () => false, onShown = () => {} }) {
    let shown = false;
    let engaged = false;   // 누르거나 썼으면 저절로 닫히지 않음
    let over = false;
    let openTimer = 0;
    let closeTimer = 0;

    function setShown(v) {
        shown = v;
        panel.classList.toggle('slid', v);
        app.classList.toggle(slidClass, v);
        rail.querySelector('button')?.setAttribute('aria-expanded', String(v));
        if (v) emit('side-panel-open', name);
        onShown(v);
    }
    function armClose() {
        clearTimeout(closeTimer);
        if (!shown || engaged || over || !floating()) return;
        closeTimer = setTimeout(() => {
            if (engaged || over || stayOpen()) return;   // 쓰는 중·답 기다리는 중이면 그대로
            close();
        }, IDLE_CLOSE);
    }
    function open({ hover = false } = {}) {
        clearTimeout(openTimer);
        if (!floating()) return;
        if (!shown) setShown(true);
        if (!hover) engaged = true;
        armClose();
    }
    function close() {
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        engaged = false;
        if (!shown) return;
        if (panel.contains(document.activeElement)) document.activeElement.blur();
        setShown(false);
    }
    function engage() {
        if (!shown || !floating()) return;
        engaged = true;
        clearTimeout(closeTimer);
    }

    // 끝의 띠: 1초 머물면 열림 · 파일을 끌어오면 바로 열림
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
    // 칸 위에 있는 동안은 기다리고, 나가면 다시 5초
    panel.addEventListener('pointerenter', () => { over = true; clearTimeout(closeTimer); });
    panel.addEventListener('pointerleave', () => { over = false; armClose(); });
    panel.addEventListener('dragenter', e => { if (hasFileDrag(e)) { over = true; clearTimeout(closeTimer); } });
    panel.addEventListener('pointerdown', engage);
    panel.addEventListener('keydown', engage);
    panel.addEventListener('input', engage);
    // 단추·칸으로 들어오면(Tab, 한글 편집기 'AI 도움') 열어 둠
    panel.addEventListener('focusin', () => { if (floating() && !shown) setShown(true); engage(); });

    // 바깥을 누르면 닫힘 (누른 채 끌기 — 문서 창 아이콘·파일을 칸으로 끌어 올 때 — 는 닫지 않게 pointerdown 이 아니라 click)
    document.addEventListener('click', e => {
        if (!shown || !floating()) return;
        const t = e.target;
        if (panel.contains(t) || rail.contains(t) || (ignore && t.closest?.(ignore))) return;
        if (keepOnClick(t, engaged)) return;
        close();
    }, true);
    window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && shown && floating() && !e.isComposing) {
            const inPanel = panel.contains(e.target);
            if (!inPanel && document.querySelector('.modal-back')) return;   // 확인 창이 떠 있으면 그 창부터
            if (!inPanel && e.target.closest?.('.dw')) return;   // 12-10 점검: 위에 떠 있는 문서 창에서 누른 Esc 는 그 창 몫(밑의 쪽지 창을 닫지 않음)
            if (inPanel) e.preventDefault();
            close();
        }
    });
    // 고정을 켜고 끌 때
    on('layout', () => { if (!floating()) { clearTimeout(closeTimer); setShown(false); engaged = false; } });
    // 좁은 화면: 다른 쪽 칸이 펼쳐지면 이쪽은 접음
    on('side-panel-open', who => { if (who !== name && shown && floating() && window.innerWidth < BOTH_PANELS_FROM) close(); });

    return { open, close, engage, isShown: () => shown, isEngaged: () => engaged };
}
