import { h } from '../dom.js';

export function mount(item) {
    const paras = String(item.text || '').split(/\n+/).filter(Boolean).map((t) => h('p', null, t));
    return h('div', { class: 'info' }, paras, item.img ? h('img', { class: 'info-img', src: item.img, alt: item.alt || '' }) : null);
}
