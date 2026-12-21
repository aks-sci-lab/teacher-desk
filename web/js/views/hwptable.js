// ▦ 표/셀 속성 창·블록 계산 (K4b 2026-12-21, 선생님 "한컴 편집기도 거의 한컴 기능과 비슷하게 맞추고" · "K4 시작")
// 한컴 셀 테두리/배경(블록 L)·표/셀 속성(블록 P, Ctrl+N,K)을 창 하나에 — 여는 글쇠에 따라 그 칸에 초점(K3 쪽 모양 창과 같은 틀).
// 왼쪽 작은 표 그림의 선을 누르면 고른 선 모양이 그 선에(스마트폰처럼 눌러서 고르기), 아래 [바깥쪽][안쪽][모두][없음] 은 한 번에.
// [설정] 한 번 = 되돌리기 한 번. 블록 계산(Ctrl+Shift+S·A·P)은 블록 맨 아래 빈 줄·맨 오른쪽 빈 칸에 계산식(값을 고치면 다시 계산).
// 계산은 ../hwp/tableprops.js
import { el, toast } from '../ui.js';
import * as TP from '../hwp/tableprops.js';
import * as BL from './hwpblock.js';
import * as COL from '../edkit/colors.js';

const CSS_LINE = { 1: 'solid', 2: 'dotted', 3: 'dashed', 4: 'dashed', 6: 'dashed', 8: 'double', 9: 'double', 10: 'double' };
const px = w => Math.max(1, Math.min(6, Math.round(parseFloat(TP.WIDTHS[w] || '0.12') * 3)));   // 그림 속 선 굵기 (0.12mm → 1px, 1mm → 3px)
const lineCss = v => (v && v.type ? `${v.type >= 8 ? Math.max(3, px(v.width)) : px(v.width)}px ${CSS_LINE[v.type] || 'solid'} ${v.color}` : '');
const sample = t => {   // 선 종류 단추 그림
    const dash = { 2: '1.5 2.5', 3: '5 3', 4: '6 2 1.5 2', 6: '9 3' }[t];
    const ys = t >= 8 ? (t === 8 ? [[7, 1.2], [11, 1.2]] : t === 9 ? [[7, 1], [11, 2.4]] : [[7, 2.4], [11, 1]]) : [[9, 1.6]];
    return el('span.hwp-tp-ln', { innerHTML: `<svg viewBox="0 0 44 18" aria-hidden="true">${ys.map(([y, w]) => `<line x1="2" y1="${y}" x2="42" y2="${y}" stroke="currentColor" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`).join('')}</svg>` });
};

// part: 'border'(블록 L) · 'table'(블록 P · Ctrl+N,K)
export function open(ed, part = 'border') {
    if (!ed.doc) return;
    ed.flushTyping();
    const b = BL.blockAt(ed);
    if (!b) return toast('표 칸을 먼저 누르세요 (여러 칸은 F5 나 끌어서 고르기).');
    let a;
    try { a = TP.read(ed.doc, b); } catch (e) { return toast(`표 속성을 읽지 못했어요: ${e.message || e}`, 'error'); }

    // ① 선 모양 (지금 바깥 선이 있으면 그 모양에서 시작)
    const first = TP.EDGES.map(e => a.edges[e]).find(v => v && v.type) || { type: 1, width: 1, color: '#000000' };
    const style = { type: TP.LINES.some(([v]) => v === first.type) ? first.type : 1, width: first.width, color: first.color };
    const lines = el('div.hwp-tp-lines', { role: 'group', 'aria-label': '선 종류' },
        ...TP.LINES.map(([v, n]) => el('button', { type: 'button', title: n, 'aria-label': n, dataset: { v }, onclick: () => pickStyle({ type: v }) }, sample(v))));
    const width = el('select', { 'aria-label': '선 굵기' }, ...TP.WIDTHS.map((mm, i) => el('option', { value: i }, `${mm} mm`)));
    width.value = String(style.width);
    width.onchange = () => pickStyle({ width: +width.value });
    const color = COL.swatchRow([...COL.TEXT], { current: style.color, other: true, onPick: v => pickStyle({ color: v || '#000000' }) });

    // ② 선 그림: 바꾼 선(set)만 씀, 나머지는 문서 값(a.edges) 그대로
    const set = {};
    const has = { innerH: a.rows > 1, innerV: a.cols > 1 };
    const now = e => set[e] || a.edges[e];
    const R = a.rows > 1 ? 2 : 1, Cn = a.cols > 1 ? 2 : 1;   // 그림은 2×2 까지(안쪽 선 하나씩)
    const grid = el('div.hwp-tp-grid', { style: `grid-template-columns:repeat(${Cn},1fr);grid-template-rows:repeat(${R},1fr)` },
        ...Array.from({ length: R * Cn }, () => el('span')));
    const edgeBtn = (e, name) => el(`button.hwp-tp-edge.${e}`, { type: 'button', title: `${name} 선`, 'aria-label': `${name} 선`, onclick: () => toggle(e) }, el('i'));
    const edges = { top: edgeBtn('top', '위쪽'), bottom: edgeBtn('bottom', '아래쪽'), left: edgeBtn('left', '왼쪽'), right: edgeBtn('right', '오른쪽'),
        innerH: has.innerH ? edgeBtn('innerH', '안쪽 가로') : null, innerV: has.innerV ? edgeBtn('innerV', '안쪽 세로') : null };
    const box = el('div.hwp-tp-box', grid, ...Object.values(edges).filter(Boolean));
    const hint = el('p.hwp-pg-cap', a.n > 1 ? `고른 ${a.n}칸` : '지금 칸');
    const presets = el('div.hwp-tp-pre', ...[['out', '바깥쪽'], ['in', '안쪽'], ['all', '모두'], ['none', '없음']].map(([k, n]) =>
        el('button', { type: 'button', disabled: k === 'in' && !has.innerH && !has.innerV, onclick: () => preset(k) }, n)));
    const live = e => !!edges[e];
    function toggle(e) { set[e] = TP.sameLine(now(e), style) ? { ...TP.NONE } : { ...style }; draw(); }   // 같은 선이 있으면 지우고, 없거나 다르면 고른 모양으로
    function preset(k) {
        const pick = { out: ['top', 'bottom', 'left', 'right'], in: ['innerH', 'innerV'], all: TP.EDGES, none: TP.EDGES }[k].filter(live);
        for (const e of pick) set[e] = k === 'none' ? { ...TP.NONE } : { ...style };
        draw();
    }
    function pickStyle(p) {
        Object.assign(style, p);
        for (const e of Object.keys(set)) if (set[e].type) set[e] = { ...style };   // 이미 고른 선은 새 모양으로
        draw();
        if (!Object.keys(set).length) hint.textContent = '그림의 선을 누르거나 [바깥쪽]·[모두]를 누르세요';
    }

    // ③ 배경·안 여백 · ④ 표
    let fill;   // undefined = 그대로
    const fillRow = COL.swatchRow([...COL.FILL], { current: a.fill, none: '색 없음', other: true, onPick: v => { fill = v; draw(); } });
    const pad = Object.fromEntries(['left', 'right', 'top', 'bottom'].map(s => [s, el('input', { type: 'number', min: 0, max: 50, step: 0.1, value: a.pad[s] })]));
    const repeat = el('input', { type: 'checkbox', checked: a.repeat });
    const heads = el('input', { type: 'number', min: 1, max: 10, step: 1, value: a.headRows, 'aria-label': '제목 줄 수' });
    const brk = el('div.hwp-seg', { role: 'group', 'aria-label': '쪽 경계에서' }, ...TP.BREAKS.map(([v, n]) => el('button', { type: 'button', dataset: { v },
        onclick: () => { brk.dataset.v = v; draw(); } }, n)));
    brk.dataset.v = String(a.pageBreak);
    repeat.onchange = () => draw();

    function draw() {
        for (const [e, btn] of Object.entries(edges)) {
            if (!btn) continue;
            const v = now(e);
            btn.firstChild.style[e === 'innerV' || e === 'left' || e === 'right' ? 'borderLeft' : 'borderTop'] = lineCss(v) || '1px dashed var(--line-strong)';
            btn.classList.toggle('off', !v?.type);
            btn.classList.toggle('on', !!set[e]);
        }
        grid.style.background = fill === undefined ? (a.fill || '') : fill || '';
        for (const btn of lines.children) btn.classList.toggle('on', +btn.dataset.v === style.type);
        for (const x of brk.children) { x.classList.toggle('on', x.dataset.v === brk.dataset.v); x.setAttribute('aria-pressed', String(x.dataset.v === brk.dataset.v)); }
        heads.disabled = !repeat.checked;
        if (Object.keys(set).length) hint.textContent = a.n > 1 ? `고른 ${a.n}칸` : '지금 칸';
    }
    draw();

    const field = (name, input, title) => el('label.hwp-field', { title }, el('span', name), input);
    const body = el('div.hwp-pg.hwp-tp',
        el('div.hwp-pg-mini.hwp-tp-mini', box, hint, presets),
        el('section.hwp-pg-col', { 'aria-label': '셀 테두리·배경' },
            el('h4', '셀 테두리', el('small', '블록 L')),
            el('div.hwp-field', el('span', '선 종류'), lines),
            field('굵기', width),
            el('div.hwp-field', el('span', '색'), color),
            el('h4', '셀 배경', el('small', '블록 C')), fillRow),
        el('section.hwp-pg-col', { 'aria-label': '칸 안 여백·표' },
            el('h4', '칸 안 여백', el('small', 'mm')),
            el('div.hwp-dlg-row2', field('왼쪽', pad.left), field('오른쪽', pad.right), field('위', pad.top), field('아래', pad.bottom)),
            el('h4', '표', el('small', a.nested ? '표 속 표 — 바깥 표는 그대로' : '블록 P · Ctrl+N,K')),
            el('label.hwp-pg-all', repeat, '쪽이 넘어가면 제목 줄 반복'),
            field('맨 위 제목 줄 수', heads, '이 줄들이 다음 쪽 표 맨 위에 다시 나와요 (한컴 제목 셀)'),
            el('div.hwp-field', el('span', '쪽 경계에서'), brk)));

    const focus = part === 'table' ? repeat : lines.querySelector('.on') || lines.firstChild;
    ed.dialog(a.n > 1 ? `표/셀 속성 — ${a.n}칸` : '표/셀 속성', body, () => {
        const w = { edges: set, fill, pad: Object.fromEntries(Object.entries(pad).map(([s, x]) => [s, +x.value])),
            repeat: repeat.checked, headRows: +heads.value, pageBreak: +brk.dataset.v };
        if (Object.values(w.pad).some(v => !(v >= 0 && v <= 50))) { toast('안 여백은 0~50mm 로 적어 주세요.', 'error'); return false; }
        let done = [];
        ed.change(() => { done = TP.write(ed.doc, b, w, a); return done.length ? true : null; });
        if (!done.length) return;
        BL.draw(ed);
        ed.refreshTools();
        toast(`${done.join('·')} 바꿨어요. Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
    }, { wide: true, cls: 'hwp-pg-dlg', focus, note: '설정 한 번 = 되돌리기(Ctrl+Z) 한 번' });
}

// 블록 계산 (한컴 Ctrl+Shift+S 합계 · A 평균 · P 곱)
export function calc(ed, kind) {
    if (!ed.cellBlock) return toast('계산할 칸을 F5 나 끌어서 고른 뒤 누르세요 (결과 넣을 빈 줄·빈 칸까지).');
    let r = null;
    try { ed.change(() => { r = TP.blockCalc(ed.doc, ed.cellBlock.b, kind); return r.n ? true : null; }); } catch (e) { return toast(e.message || String(e), 'error'); }
    if (!r?.n) return;
    BL.draw(ed);
    const where = { down: '맨 아래 줄', right: '맨 오른쪽 칸', both: '맨 아래 줄·맨 오른쪽 칸' }[r.dir];
    toast(`블록 ${TP.CALC[kind]}를 ${where}에 넣었어요 (칸 ${r.n}개, 숫자를 고치면 다시 계산). Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
}
