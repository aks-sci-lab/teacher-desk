// 작은 화면 부품: 알림(toast)·아래서 올라오는 팝업. 글은 늘 textContent 로만(h 도우미).
import { h, clear } from '../../eval/js/dom.js';
export { h, clear };

let tt = null;
export function toast(msg, bad) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = `toast on${bad ? ' bad' : ''}`;
    clearTimeout(tt);
    tt = setTimeout(() => { el.className = 'toast'; }, bad ? 4200 : 2400);
}

// popup({title, body, foot:[단추…], wide}) → {close}. Esc·바깥 누르기로 닫힘
export function popup({ title, body, foot = [], wide = false, onClose }) {
    const close = () => { dim.remove(); document.removeEventListener('keydown', esc); if (onClose) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    const x = h('button', { class: 'btn sm', type: 'button', 'aria-label': '닫기', onClick: close }, '✕');
    const box = h('div', { class: `pop${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true' },
        h('div', { class: 'pop-h' }, h('h2', null, title), x),
        h('div', { class: 'pop-b' }, body),
        foot.length ? h('div', { class: 'pop-f' }, foot) : null);
    const dim = h('div', { class: 'dim' }, box);
    dim.addEventListener('click', (e) => { if (e.target === dim) close(); });
    document.addEventListener('keydown', esc);
    document.body.append(dim);
    return { close, box };
}

// 묻기 → Promise<boolean>
export function ask(title, text, yes = '예', danger = false) {
    return new Promise((resolve) => {
        let done = false;
        const fin = (v) => { if (!done) { done = true; p.close(); resolve(v); } };
        const p = popup({
            title, body: h('p', null, text), onClose: () => { if (!done) { done = true; resolve(false); } },
            foot: [h('button', { class: 'btn', type: 'button', onClick: () => fin(false) }, '아니요'),
                h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, type: 'button', onClick: () => fin(true) }, yes)],
        });
    });
}
