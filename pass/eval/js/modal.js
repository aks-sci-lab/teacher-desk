import { h } from './dom.js';

// 가운데 팝업(body 는 글·화면 조각, 또는 close(값)를 받는 함수). 단추 값(value)으로 풀리는 약속(Promise)을 돌려준다. 바깥을 누르거나 Esc 면 null.
// buttons: [{label, value, kind:'primary'|'ghost'|'danger'}]
export function showModal({ title, body, buttons }) {
    return new Promise((resolve) => {
        const prevFocus = document.activeElement;
        let box;
        const close = (v) => {
            document.removeEventListener('keydown', onKey, true);
            overlay.remove();
            if (prevFocus && prevFocus.focus) { try { prevFocus.focus(); } catch (e) { /* 이미 사라진 칸 */ } }
            resolve(v);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); close(null); }
        };
        const btns = (buttons || [{ label: '확인', value: true, kind: 'primary' }]).map((b) =>
            h('button', { type: 'button', class: `btn ${b.kind || 'ghost'}`, onClick: () => close(b.value) }, b.label));
        box = h('div', { class: 'modal-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '알림' },
            title ? h('h2', { class: 'modal-title' }, title) : null,
            h('div', { class: 'modal-body' }, typeof body === 'function' ? body(close) : body),
            h('div', { class: 'modal-actions' }, btns));
        const overlay = h('div', { class: 'modal-back', onPointerdown: (e) => { if (e.target === overlay) close(null); } }, box);
        document.body.appendChild(overlay);
        document.addEventListener('keydown', onKey, true);
        const first = box.querySelector('.btn.primary, .btn.danger') || box.querySelector('.btn');
        if (first) first.focus();
    });
}
