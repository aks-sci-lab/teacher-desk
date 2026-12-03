// 오른쪽 클릭 메뉴 (0.6.94). items: [{label, onclick, danger, disabled, title}] 또는 '-' (구분선).
// 바깥 클릭·Esc·스크롤·창 크기 바뀜이면 닫힘. 화면 밖으로 안 나가게 자리를 맞춤.
import { el } from './ui.js';

let current = null;

export function closeMenu() {
    if (!current) return;
    current.remove();
    current = null;
    document.removeEventListener('mousedown', onAway, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('blur', closeMenu);
    window.removeEventListener('resize', closeMenu);
    window.removeEventListener('scroll', closeMenu, true);
}
const onAway = e => { if (current && !current.contains(e.target)) closeMenu(); };
const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } };

export function showMenu(x, y, items) {
    closeMenu();
    const menu = el('div.ctx-menu', { role: 'menu' }, items.map(it => it === '-'
        ? el('div.ctx-sep', { role: 'separator' })
        : el(`button.ctx-item${it.danger ? '.danger' : ''}`, {
            type: 'button', role: 'menuitem', disabled: !!it.disabled, title: it.title || '',
            onclick: () => { closeMenu(); it.onclick?.(); },
        }, it.label)));
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
    current = menu;
    document.addEventListener('mousedown', onAway, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', closeMenu);
    window.addEventListener('resize', closeMenu);
    window.addEventListener('scroll', closeMenu, true);
    menu.querySelector('.ctx-item:not([disabled])')?.focus();
    menu.addEventListener('keydown', e => {
        const list = [...menu.querySelectorAll('.ctx-item:not([disabled])')];
        const i = list.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    });
    return menu;
}
