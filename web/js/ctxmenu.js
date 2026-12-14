// 오른쪽 클릭 메뉴 하나 (0.6.94, D1 2026-12-14 에 한글 편집기 빠른 메뉴와 합침 — 파일 줄·문서 창·탭·한글·엑셀 편집기가 모두 씀).
// items: '-'(구분선) 또는 {
//   label, onclick(또는 fn) — 누르면 메뉴를 닫고 부름(오류는 빨간 알림, guarded)
//   keys   — 오른쪽 칸 단축키 글 (예 'Ctrl+C')
//   on     — 켜진 것 앞에 ✓
//   need() — true 면 씀, 글이면 흐리게 + 그 글이 까닭 풍선 / disabled·title 도 그대로 받음
//   tip, danger
// } — 빈 값(false·null)은 건너뛰고, 구분선이 겹치거나 끝에 오면 뺌.
// 바깥 클릭·Esc·스크롤·창 크기 바뀜이면 닫힘. 화면 밖으로 안 나가게 자리를 맞춤. 위아래 화살표로 옮겨 다님.
import { el, guarded } from './ui.js';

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

function row(it) {
    const why = it.need ? it.need() : it.disabled ? (it.title || '지금은 쓸 수 없어요') : true;
    const run = it.onclick || it.fn;
    return el(`button.ctx-item${it.on ? '.on' : ''}${it.danger ? '.danger' : ''}`, {
        type: 'button', role: it.on != null ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': it.on != null ? String(!!it.on) : null,
        disabled: why !== true, title: why === true ? (it.tip || it.title || '') : why,
        onclick: e => { e.stopPropagation(); closeMenu(); if (run) guarded(run)(); },
    }, el('span.ctx-label', it.label), it.keys ? el('kbd.ctx-keys', it.keys) : null);
}

export function showMenu(x, y, items) {
    closeMenu();
    const menu = el('div.ctx-menu', { role: 'menu' });
    for (const it of items) {
        if (it === '-') { if (menu.lastChild && !menu.lastChild.classList.contains('ctx-sep')) menu.append(el('div.ctx-sep', { role: 'separator' })); continue; }
        if (it) menu.append(row(it));
    }
    if (menu.lastChild?.classList.contains('ctx-sep')) menu.lastChild.remove();
    menu.classList.toggle('has-on', !!menu.querySelector('.ctx-item[role=menuitemcheckbox]'));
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
    menu.querySelector('.ctx-item:not([disabled])')?.focus({ preventScroll: true });
    menu.addEventListener('keydown', e => {
        const list = [...menu.querySelectorAll('.ctx-item:not([disabled])')];
        const i = list.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    });
    return menu;
}
