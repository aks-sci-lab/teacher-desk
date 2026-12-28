// 단추 옆에 뜨는 작은 창 (0.6.181, 선생님 2026-12-07 "좀 더 간소화시켜" — 화면을 바꾸지 않고 그 자리에서 고르기)
// openPopover(단추, { title, body, width, keepIn: ['#dw-layer'] }) → { close() }. 바깥 클릭·Esc·창 크기 바뀜이면 닫히고,
// 화면 밖으로 나가지 않게 단추 아래(자리가 없으면 위)에 붙습니다.
import { el } from './ui.js';

let current = null;

export function closePopover() {
    if (!current) return;
    const { box, onClose } = current;
    current = null;
    box.remove();
    document.removeEventListener('mousedown', onAway, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', closePopover);
    onClose?.();
}
const onAway = e => {
    if (!current || current.box.contains(e.target) || current.anchor?.contains?.(e.target)) return;
    if (e.target.closest?.('#toasts')) return;   // 이 창에서 넣은 것을 알림의 [되돌리기]로 되돌릴 때 창이 닫히지 않게
    if (current.keepIn?.some(sel => e.target.closest?.(sel))) return;   // 예: 옆에 띄운 미리 보기 문서 창 안을 눌러도 닫히지 않게
    closePopover();
};
const onKey = e => {
    if (e.key !== 'Escape' || !current) return;
    e.stopPropagation();
    const back = current.anchor;
    closePopover();
    back?.focus?.();
};

const rectOf = anchor => {
    const r = anchor?.isConnected === false ? null : anchor?.getBoundingClientRect?.();
    return r && (r.width || r.height) ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } : null;
};

// 단추 자리를 기억해 둔 가짜 단추 — 화면을 다시 그려 단추가 바뀐 뒤에도 같은 자리에 다시 띄울 때
export function anchorAt(anchor) {
    const r = rectOf(anchor);
    return r ? { getBoundingClientRect: () => r } : null;
}

export function openPopover(anchor, { title = '', body = null, width = 360, onClose, keepIn = null } = {}) {
    const at = rectOf(anchor);   // 누른 단추가 지금 떠 있는 작은 창 안에 있으면 닫으면서 사라지므로 자리를 먼저 재 둠
    closePopover();
    const box = el('div.pop-card', { role: 'dialog', 'aria-label': title || '고르기', style: `width: ${width}px` },
        title ? el('h4.pop-title', title) : null, body);
    document.body.append(box);
    current = { box, anchor, at, onClose, keepIn };
    place(box, anchor, at);
    document.addEventListener('mousedown', onAway, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closePopover);
    (box.querySelector('input, button') || box).focus?.();
    return { close: closePopover, box };
}

// 내용이 늦게 채워져 키가 바뀐 뒤 다시 자리 잡기
export function replacePopover() {
    if (current) place(current.box, current.anchor, current.at);
}

function place(box, anchor, at) {
    const a = rectOf(anchor) || at || { left: innerWidth / 2 - 180, right: innerWidth / 2 + 180, top: 80, bottom: 80 };
    const h = box.offsetHeight, w = box.offsetWidth;
    let top = a.bottom + 6;
    if (top + h > innerHeight - 8) top = a.top - h - 6;          // 아래가 좁으면 위로
    if (top < 8) top = Math.max(8, innerHeight - h - 8);          // 위아래 다 좁으면 화면 안으로
    box.style.top = `${Math.round(top)}px`;
    box.style.left = `${Math.round(Math.max(8, Math.min(a.left, innerWidth - w - 8)))}px`;
}
