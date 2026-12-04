// 손가락·펜·마우스로 카드를 끌어 놓는 도우미(Pointer 이벤트 하나로 모두 처리).
// 살짝 눌렀다 떼면 onTap, 8px 넘게 움직이면 끌기가 되어 놓은 자리의 대상(targetAt)에 onDrop.
export const DRAG_START_PX = 8;

export function enableDrag(card, { targetAt, onDrop, onTap, onHover }) {
    let st = null;
    const finish = () => {
        if (!st) return;
        if (st.ghost) st.ghost.remove();
        card.classList.remove('dragging');
        if (st.raf) cancelAnimationFrame(st.raf);
        if (onHover) onHover(null);
        try { card.releasePointerCapture(st.id); } catch (e) { /* 이미 풀림 */ }
        st = null;
    };
    const pick = (x, y) => {
        const el = document.elementFromPoint(x, y);
        return targetAt ? targetAt(el) : el;
    };
    const autoscroll = () => {
        if (!st || !st.ghost) return;
        const edge = 72, y = st.y;
        const vh = window.innerHeight;
        if (y < edge) window.scrollBy(0, -Math.ceil((edge - y) / 5));
        else if (y > vh - edge) window.scrollBy(0, Math.ceil((y - (vh - edge)) / 5));
        st.raf = requestAnimationFrame(autoscroll);
    };
    card.addEventListener('pointerdown', (e) => {
        if (st || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const r = card.getBoundingClientRect();
        st = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, w: r.width, ghost: null, target: null, raf: 0 };
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* 가짜 환경 */ }
    });
    card.addEventListener('pointermove', (e) => {
        if (!st || e.pointerId !== st.id) return;
        st.x = e.clientX; st.y = e.clientY;
        if (!st.ghost) {
            if (Math.hypot(st.x - st.sx, st.y - st.sy) < DRAG_START_PX) return;
            const g = card.cloneNode(true);
            g.classList.add('drag-ghost');
            g.style.width = `${st.w}px`;
            document.body.appendChild(g);
            st.ghost = g;
            card.classList.add('dragging');
            st.raf = requestAnimationFrame(autoscroll);
        }
        e.preventDefault();
        st.ghost.style.transform = `translate(${st.x - st.ox}px, ${st.y - st.oy}px)`;
        const t = pick(st.x, st.y);
        if (t !== st.target) { st.target = t; if (onHover) onHover(t); }
    });
    card.addEventListener('pointerup', (e) => {
        if (!st || e.pointerId !== st.id) return;
        const dragged = !!st.ghost;
        const t = dragged ? pick(e.clientX, e.clientY) : null;
        finish();
        if (!dragged) { if (onTap) onTap(); } else if (t && onDrop) onDrop(t);
    });
    card.addEventListener('pointercancel', finish);
    card.addEventListener('contextmenu', (e) => e.preventDefault()); // 길게 눌러도 메뉴가 안 뜨게
}
