import { h, clear } from '../dom.js';
import { resizePhoto } from '../image.js';

export function mount(item, ctx) {
    const grid = h('div', { class: 'photo-grid' });
    const msg = h('p', { class: 'photo-msg', role: 'status' });
    const input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
    const btn = h('button', { type: 'button', class: 'btn primary', onClick: () => input.click() }, '📷 사진 올리기');
    const paint = () => {
        const list = ctx.get(item.id);
        clear(grid);
        list.forEach((p, i) => grid.appendChild(h('figure', { class: 'photo-fig' },
            h('img', { src: p.data, alt: `올린 사진 ${i + 1}` }),
            h('button', { type: 'button', class: 'btn ghost small', 'aria-label': `사진 ${i + 1} 지우기`, onClick: () => { ctx.set(item.id, list.filter((_, k) => k !== i)); paint(); } }, '지우기'))));
        btn.disabled = list.length >= item.max;
        btn.textContent = list.length ? (list.length >= item.max ? '사진을 모두 올렸어요' : '📷 사진 더 올리기') : '📷 사진 올리기';
    };
    input.addEventListener('change', async () => {
        const files = [...input.files];
        input.value = '';
        for (const f of files) {
            const list = ctx.get(item.id);
            if (list.length >= item.max) break;
            msg.textContent = '사진을 줄이는 중…';
            try {
                const p = await resizePhoto(f);
                ctx.set(item.id, [...ctx.get(item.id), p]);
                msg.textContent = '';
            } catch (e) {
                msg.textContent = e.message || '사진을 올리지 못했어요.';
            }
            paint();
        }
    });
    paint();
    return h('div', { class: 'photo' }, h('p', { class: 'ex' }, `사진은 ${item.max}장까지 올릴 수 있어요. 큰 사진은 알아서 줄여요.`), h('div', { class: 'photo-bar' }, btn, input), msg, grid);
}
