// 척도 블록(0.6.167, 학생 자기 평가서): 문장 한 줄마다 '아주 그렇다 ~ 전혀 아니다' 단계 하나를 손가락으로 고른다.
// 답 = 줄마다 고른 단계 번호(-1 = 아직). 다시 누르면 고른 것이 풀린다. 태블릿 세로에서는 문장 아래에 단계 줄.
import { h } from '../dom.js';

export function mount(item, ctx) {
    const cur = () => {
        const a = ctx.get(item.id);
        return Array.isArray(a) ? a.slice() : item.rows.map(() => -1);
    };
    const rows = item.rows.map((text, r) => {
        const btns = item.lv.map((label, i) => h('button', {
            type: 'button', class: 'scale-opt', 'data-i': i, 'aria-label': `${text}: ${label}`,
            onClick: () => {
                const a = cur();
                a[r] = a[r] === i ? -1 : i;
                ctx.set(item.id, a);
                paint();
            },
        }, label));
        // 칸 수는 글(style="…")이 아니라 코드로 넣음: 학생 페이지의 보안 설정이 style 글을 막아 5단계가 두 줄로 나뉘었음
        const opts = h('div', { class: 'scale-opts' }, btns);
        opts.style.setProperty('--n', String(item.lv.length));
        return { btns, el: h('div', { class: 'scale-row', role: 'radiogroup', 'aria-label': text },
            h('div', { class: 'scale-q' }, `${r + 1}. ${text}`), opts) };
    });
    const paint = () => {
        const a = cur();
        rows.forEach((row, r) => row.btns.forEach((b, i) => {
            const on = a[r] === i;
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        }));
    };
    paint();
    return h('div', { class: 'scale' }, rows.map((x) => x.el));
}
