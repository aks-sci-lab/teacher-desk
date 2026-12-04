import { h } from '../dom.js';
import { showModal } from '../modal.js';
import { UNIT, PEN_COLORS, PEN_WIDTHS, toUnit, addPoint, newStroke, paintStrokes } from '../drawing.js';

export function mount(item, ctx) {
    const strokes = ctx.get(item.id).strokes;
    const tool = { name: 'pen', color: PEN_COLORS[0][0], width: PEN_WIDTHS[0][0] };
    const cv = h('canvas', { class: 'draw-cv', 'aria-label': item.ask || '그리기 칸' });
    const wrap = h('div', { class: 'draw-wrap' }, cv);
    wrap.style.aspectRatio = `${UNIT} / ${Math.round(UNIT * item.ratio)}`;
    const c2 = cv.getContext('2d');
    const scale = () => cv.width / UNIT;
    const redraw = () => {
        c2.fillStyle = '#fff';
        c2.fillRect(0, 0, cv.width, cv.height);
        paintStrokes(c2, strokes, scale());
    };
    const fit = () => {
        const r = wrap.getBoundingClientRect();
        if (!r.width) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(r.width * dpr), hh = Math.round(r.width * item.ratio * dpr);
        if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; redraw(); }
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(wrap);
    requestAnimationFrame(fit);

    let cur = null, penSeen = false;
    const seg = (s, i) => { // 방금 더한 점까지 선 한 토막
        const p = s.p, k = scale();
        paintStrokes(c2, [{ ...s, p: i >= 2 ? [p[i - 2], p[i - 1], p[i], p[i + 1]] : [p[0], p[1]] }], k);
    };
    cv.addEventListener('pointerdown', (e) => {
        if (cur || (e.pointerType === 'mouse' && e.button !== 0)) return;
        if (e.pointerType === 'pen') penSeen = true;
        else if (e.pointerType === 'touch' && penSeen) return; // 펜을 쓰는 중 손바닥은 무시
        e.preventDefault();
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 가짜 환경 */ }
        const [x, y] = toUnit(e.clientX, e.clientY, cv.getBoundingClientRect());
        cur = { id: e.pointerId, s: newStroke(tool.name, tool.color, tool.width, x, y) };
        strokes.push(cur.s);
        seg(cur.s, 0);
    });
    cv.addEventListener('pointermove', (e) => {
        if (!cur || e.pointerId !== cur.id) return;
        e.preventDefault();
        const evs = typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e];
        const rect = cv.getBoundingClientRect();
        for (const ev of evs) {
            const [x, y] = toUnit(ev.clientX, ev.clientY, rect);
            if (addPoint(cur.s, x, y)) seg(cur.s, cur.s.p.length - 2);
        }
    });
    const end = (e) => {
        if (!cur || e.pointerId !== cur.id) return;
        cur = null;
        ctx.set(item.id, { strokes });
        paintTools();
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);

    const tools = h('div', { class: 'draw-tools' });
    const wbar = h('div', { class: 'draw-w' });
    const paintTools = () => {
        tools.querySelectorAll('[data-t]').forEach((b) => {
            const t = b.getAttribute('data-t');
            const on = tool.name === 'eraser' ? t === 'eraser' : t === `pen:${tool.color}`;
            b.classList.toggle('on', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        wbar.querySelectorAll('[data-w]').forEach((b) => b.classList.toggle('on', tool.name !== 'eraser' && Number(b.getAttribute('data-w')) === tool.width));
        undo.disabled = !strokes.length;
        wipe.disabled = !strokes.length;
        wrap.classList.toggle('erasing', tool.name === 'eraser');
    };
    const undo = h('button', { type: 'button', class: 'btn ghost', onClick: () => { strokes.pop(); redraw(); ctx.set(item.id, { strokes }); paintTools(); } }, '↩ 되돌리기');
    const wipe = h('button', {
        type: 'button', class: 'btn ghost',
        onClick: async () => {
            const ok = await showModal({
                title: '그림을 모두 지울까요?', body: '지운 그림은 되살릴 수 없어요.',
                buttons: [{ label: '아니요', value: false, kind: 'ghost' }, { label: '모두 지우기', value: true, kind: 'danger' }],
            });
            if (ok) { strokes.length = 0; redraw(); ctx.set(item.id, { strokes }); paintTools(); }
        },
    }, '전체 지우기');
    for (const [color, nm] of PEN_COLORS) {
        const dot = h('i', { class: 'dot' });
        dot.style.background = color;
        tools.appendChild(h('button', { type: 'button', class: 'btn tool swatch', 'data-t': `pen:${color}`, 'aria-label': `${nm} 펜`, onClick: () => { tool.name = 'pen'; tool.color = color; paintTools(); } }, dot));
    }
    for (const [w, nm] of PEN_WIDTHS) {
        wbar.appendChild(h('button', { type: 'button', class: 'btn tool', 'data-w': w, onClick: () => { tool.name = 'pen'; tool.width = w; paintTools(); } }, nm));
    }
    tools.appendChild(h('button', { type: 'button', class: 'btn tool', 'data-t': 'eraser', onClick: () => { tool.name = 'eraser'; paintTools(); } }, '지우개'));
    paintTools();
    return h('div', { class: 'draw' }, h('div', { class: 'draw-bar' }, tools, wbar, undo, wipe), wrap);
}
