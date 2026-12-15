// 📄 쪽 모양 창 (K3 2026-12-15, 선생님 "한컴 편집기도 거의 한컴 기능과 비슷하게 맞추고"):
// 한컴 편집 용지(F7)·쪽 번호 매기기(Ctrl+N,P)·머리말/꼬리말(Ctrl+N,H)을 창 하나에 펼침 — 여는 글쇠에 따라 그 칸에 초점.
// 왼쪽 작은 쪽 그림이 고치는 대로 바뀌고, 그림 위 점을 누르면 쪽 번호가 그 자리로(스마트폰처럼 눌러서 고르기).
// [설정] 한 번 = 되돌리기 한 번(ed.change, 엔진 스냅숏이 용지·머리말·쪽 번호까지 되돌림). 계산은 ../hwp/pageops.js.
import { el, toast } from '../ui.js';
import * as P from '../hwp/pageops.js';
import * as C from '../hwp/caret.js';

// 지금 고칠 구역·보는 쪽: 커서 → 고른 칸 → 화면 맨 위에 보이는 쪽
export function here(ed) {
    let page = -1;
    if (ed.caret) { try { page = C.rect(ed.doc, ed.caret)?.pageIndex ?? -1; } catch { /* 자리 못 찾음 */ } }
    if (page < 0 && ed.curSlot()) page = ed.curSlot().page;
    if (page < 0) {
        const top = ed.desk?.scrollTop || 0;
        page = Math.max(0, (ed.pageCache || []).findIndex(c => c.pageEl.offsetTop + c.pageEl.offsetHeight > top));
    }
    let sec = ed.caret?.sec;
    if (sec == null) { try { sec = JSON.parse(ed.doc.getPageInfo(page)).sectionIndex ?? 0; } catch { sec = 0; } }
    return { sec, page };
}

const num = (v, min, max, step = 0.1) => el('input', { type: 'number', min, max, step, value: v });
const seg = (items, cur, onPick, label) => {
    const box = el('div.hwp-seg', { role: 'group', 'aria-label': label });
    const set = v => { box.dataset.v = v; for (const b of box.children) { b.classList.toggle('on', b.dataset.v === v); b.setAttribute('aria-pressed', String(b.dataset.v === v)); } };
    for (const [v, n] of items) box.append(el('button', { type: 'button', dataset: { v }, onclick: () => { set(v); onPick?.(v); } }, n));
    set(cur);
    return box;
};
const FIRST = { 0: '1', 1: '①', 2: 'I', 3: 'i', 4: 'A', 5: 'a', 8: '가', 13: '一' };
const SPOTS = [[1, 'top', 'left'], [2, 'top', 'center'], [3, 'top', 'right'], [4, 'bottom', 'left'], [5, 'bottom', 'center'], [6, 'bottom', 'right']];
// 바깥쪽·안쪽은 첫 쪽(홀수 쪽) 기준: 바깥쪽 = 오른쪽, 안쪽 = 왼쪽
const spotOf = pos => ({ 7: [3], 8: [6], 9: [1], 10: [4] }[pos]?.[0] ?? pos);

// 화면에 보이는 쪽 크기 [가로, 세로] mm (가로 용지면 긴 쪽이 가로)
const shown = r => {
    const a = Math.min(r.w, r.h) || 210, b = Math.max(r.w, r.h) || 297;
    return r.landscape ? [b, a] : [a, b];
};
// 을/를 (받침 있으면 '을')
const josa = word => { const c = (word || '').charCodeAt(word.length - 1) - 0xAC00; return c >= 0 && c < 11172 && c % 28 ? '을' : '를'; };

// part: 'paper'(F7) · 'num'(Ctrl+N,P) · 'head'(Ctrl+N,H)
export function open(ed, part = 'paper') {
    if (!ed.doc) return;
    ed.flushTyping();
    const { sec, page } = here(ed);
    let a;
    try { a = P.readPage(ed.doc, sec, page); } catch (e) { return toast(`쪽 모양을 읽지 못했어요: ${e.message || e}`, 'error'); }
    const p0 = a.paper;

    // ① 편집 용지
    const kind = el('select', { 'aria-label': '용지 종류' }, ...P.PAPERS.map(([n, w, h]) => el('option', { value: n }, `${n} (${w}×${h}mm)`)), el('option', { value: '' }, '사용자 정의'));
    kind.value = P.paperName(p0.w, p0.h);
    const w = num(Math.min(p0.w, p0.h), 50, 1000), h = num(Math.max(p0.w, p0.h), 50, 1000);   // 폭·길이는 세로 기준 (한컴과 같음)
    let land = p0.landscape;
    const orient = seg([['portrait', '세로'], ['landscape', '가로']], land ? 'landscape' : 'portrait', v => { land = v === 'landscape'; draw(); }, '용지 방향');
    const m = Object.fromEntries(P.MARGINS.map(([k]) => [k, num(p0[k], 0, P.MARGIN_MAX)]));
    const all = a.sections > 1 ? el('input', { type: 'checkbox' }) : null;
    kind.onchange = () => { const f = P.PAPERS.find(x => x[0] === kind.value); if (f) { w.value = f[1]; h.value = f[2]; } draw(); };
    for (const x of [w, h]) x.oninput = () => { kind.value = P.paperName(+w.value, +h.value); draw(); };
    for (const x of Object.values(m)) x.oninput = () => draw();

    // ② 쪽 번호
    const pos = el('select', { 'aria-label': '쪽 번호 자리' }, ...P.PN_POS.map(([v, n]) => el('option', { value: v }, n)));
    pos.value = String(a.num.pos);
    const known = P.PN_FMT.some(([v]) => v === a.num.fmt);
    const fmt = el('select', { 'aria-label': '번호 모양' }, ...(known ? [] : [el('option', { value: a.num.fmt }, '문서에 있던 모양')]),
        ...P.PN_FMT.map(([v, n]) => el('option', { value: v }, n)));
    fmt.value = String(a.num.fmt);
    const dash = el('input', { type: 'checkbox', checked: a.num.dash });
    const start = el('input', { type: 'number', min: 1, max: 9999, step: 1, value: a.num.start || '', placeholder: a.sec ? '이어서' : '1', 'aria-label': '시작 번호' });
    for (const x of [pos, fmt, dash, start]) x.addEventListener(x.tagName === 'SELECT' || x.type === 'checkbox' ? 'change' : 'input', () => draw());

    // ③ 머리말·꼬리말 (그 쪽에 나오는 것 — 홀수·짝수 쪽만 있으면 그것)
    const hf = (h0, name) => {
        const text = el('textarea', { rows: 2, placeholder: `${name} 글 (비우면 ${name} 없음)`, 'aria-label': name });
        text.value = h0.text;
        const al = seg(P.HF_ALIGN, h0.align, () => draw(), `${name} 정렬`);
        text.oninput = () => draw();
        return { text, al, row: el('div.hwp-pg-hf', el('div.hwp-pg-hfhead', el('span', h0.side ? `${name} (${h0.side})` : name), al), text) };
    };
    const head = hf(a.head, '머리말'), foot = hf(a.foot, '꼬리말');

    // 작은 쪽 그림 (왼쪽) — 용지 비율·여백·머리말·꼬리말·쪽 번호 자리
    const paper = el('div.hwp-pg-paper');
    const caption = el('p.hwp-pg-cap');
    const mini = el('div.hwp-pg-mini', paper, caption);
    const spots = SPOTS.map(([v, y, x]) => el('button.hwp-pg-dot', { type: 'button', dataset: { y, x }, title: `쪽 번호를 ${P.PN_POS[v][1]}에`, 'aria-label': `쪽 번호 ${P.PN_POS[v][1]}`,
        onclick: () => { pos.value = String(v); draw(); } }));
    function read() {
        const r = { w: +w.value, h: +h.value, landscape: land };
        if (r.w === Math.min(p0.w, p0.h) && r.h === Math.max(p0.w, p0.h)) { r.w = p0.w; r.h = p0.h; }   // 안 고쳤으면 문서 값 그대로
        for (const [k] of P.MARGINS) r[k] = +m[k].value;
        return r;
    }
    function draw() {
        const r = read();
        const [W, H] = shown(r);
        const s = Math.min(190 / W, 250 / H);
        const px = v => `${Math.max(0, v * s)}px`;
        const top = r.marginTop + r.marginHeader, bottom = r.marginBottom + r.marginFooter;
        paper.style.cssText = `width:${px(W)};height:${px(H)}`;
        const bodyBox = el('div.hwp-pg-body', { style: `left:${px(r.marginLeft)};right:${px(r.marginRight)};top:${px(top)};bottom:${px(bottom)}` });
        const JUST = { left: 'flex-start', center: 'center', right: 'flex-end' };
        const band = (cls, t, y, ht, align) => el(`div.${cls}`, { style: `left:${px(r.marginLeft)};right:${px(r.marginRight)};top:${px(y)};height:${px(ht)};justify-content:${JUST[align] || 'flex-start'}` },
            el('span', t.split('\n')[0]));
        const kids = [bodyBox,
            band('hwp-pg-band', head.text.value, r.marginTop, r.marginHeader, head.al.dataset.v),
            band('hwp-pg-band', foot.text.value, H - bottom, r.marginFooter, foot.al.dataset.v)];
        const pv = +pos.value, sp = spotOf(pv), at = SPOTS.find(x => x[0] === sp);
        if (at) {
            const n = +fmt.value === 0 ? String(+start.value || 1) : FIRST[+fmt.value] || '1';
            kids.push(band('hwp-pg-num', dash.checked ? `- ${n} -` : n, at[1] === 'top' ? r.marginTop : H - bottom, at[1] === 'top' ? r.marginHeader : r.marginFooter, at[2]));
        }
        for (const d of spots) {
            const [v, y, x] = SPOTS[spots.indexOf(d)];
            d.classList.toggle('on', v === sp);
            d.style.cssText = `left:${px(x === 'left' ? r.marginLeft : x === 'right' ? W - r.marginRight : W / 2)};top:${px(y === 'top' ? r.marginTop + r.marginHeader / 2 : H - bottom + r.marginFooter / 2)}`;
        }
        paper.replaceChildren(...kids, ...spots);
        const name = kind.value || '사용자 정의';
        caption.textContent = `${name} · ${land ? '가로' : '세로'} · ${Math.round(W * 10) / 10}×${Math.round(H * 10) / 10}mm`;
        fmt.disabled = dash.disabled = !pv;
    }
    draw();

    const field = (name, input, title) => el('label.hwp-field', { title }, el('span', name), input);
    const body = el('div.hwp-pg',
        mini,
        el('section.hwp-pg-col', { 'aria-label': '편집 용지' },
            el('h4', '편집 용지', el('small', 'F7')),
            field('용지 종류', kind),
            el('div.hwp-dlg-row2', field('폭 mm', w), field('길이 mm', h)),
            el('div.hwp-field', el('span', '방향'), orient),
            el('div.hwp-dlg-row2', ...P.MARGINS.map(([k, n]) => field(`${n} mm`, m[k], k === 'marginHeader' ? '위쪽 여백 아래 머리말이 들어가는 높이' : k === 'marginFooter' ? '아래쪽 여백 위 꼬리말이 들어가는 높이' : ''))),
            all && el('label.hwp-pg-all', all, `모든 구역에 (이 문서는 구역 ${a.sections}개, 지금 ${a.sec + 1}번째)`)),
        el('section.hwp-pg-col', { 'aria-label': '쪽 번호·머리말' },
            el('h4', '쪽 번호', el('small', 'Ctrl+N,P')),
            el('div.hwp-dlg-row2.hwp-pg-tight', field('자리', pos), field('모양', fmt)),
            el('div.hwp-dlg-row2.hwp-pg-tight', el('label.hwp-pg-all', dash, '줄표 넣기 (- 1 -)'), field('시작 번호', start, '비우면 앞 쪽에 이어서')),
            el('h4', '머리말·꼬리말', el('small', 'Ctrl+N,H')),
            head.row, foot.row));

    const focus = part === 'num' ? pos : part === 'head' ? head.text : kind;
    ed.dialog(a.sections > 1 ? `쪽 모양 — 구역 ${a.sec + 1}/${a.sections}` : '쪽 모양', body, () => {
        const r = read(), [W, H] = shown(r);
        const bad = [r.w, r.h].some(v => !(v >= 50 && v <= 1000)) ? '폭·길이는 50~1000mm 로 적어 주세요.'
            : P.MARGINS.some(([k]) => !(r[k] >= 0 && r[k] <= P.MARGIN_MAX)) ? `여백은 0~${P.MARGIN_MAX}mm 로 적어 주세요.`
                : r.marginLeft + r.marginRight > W - 20 || r.marginTop + r.marginHeader + r.marginBottom + r.marginFooter > H - 20 ? '여백이 너무 커서 글 쓸 자리가 없어요.' : '';
        if (bad) { toast(bad, 'error'); return false; }
        const b = { paper: r, all: !!all?.checked,
            num: { pos: +pos.value, fmt: +fmt.value, dash: dash.checked, start: start.value === '' ? 0 : Math.max(1, Math.round(+start.value)) },
            head: { text: head.text.value, align: head.al.dataset.v }, foot: { text: foot.text.value, align: foot.al.dataset.v } };
        const wide0 = ed.pageCache?.[page]?.info?.width;
        let done = [];
        ed.change(() => { done = P.writePage(ed.doc, a, b); return done.length ? true : null; });
        if (!done.length) return;
        toast(`${done.join('·')}${josa(done.at(-1))} 바꿨어요. Ctrl+Z 로 되돌릴 수 있어요.`, 'ok');
        fitWide(ed, page, wide0);
    }, { wide: true, cls: 'hwp-pg-dlg', focus, note: '설정 한 번 = 되돌리기(Ctrl+Z) 한 번' });
}

// 가로로 바뀌어 쪽이 화면보다 넓어지면 폭 맞춤 (한 번만)
function fitWide(ed, page, wide0) {
    const info = ed.pageCache?.[Math.min(page, (ed.pageCache?.length || 1) - 1)]?.info;
    if (info && wide0 && info.width > wide0 + 1 && info.width * ed.scale > ed.desk.clientWidth - 28) ed.fit('width');
}

// 빠른 단추 '가로': 지금 구역 용지를 눕히거나 세움
export function toggleLandscape(ed) {
    if (!ed.doc) return;
    ed.flushTyping();
    const { sec, page } = here(ed);
    const wide0 = ed.pageCache?.[page]?.info?.width;
    let on = false;
    ed.change(() => { on = P.toggleLandscape(ed.doc, sec); });
    toast(on ? '용지를 가로로 눕혔어요. Ctrl+Z 로 되돌릴 수 있어요.' : '용지를 세로로 세웠어요.', 'ok');
    fitWide(ed, page, wide0);
}

// 막대 '가로' 단추 켜짐 상태
export function isLandscape(ed) {
    try { return !!JSON.parse(ed.doc.getPageDef(ed.caret?.sec ?? ed.curSlot()?.sec ?? 0)).landscape; } catch { return false; }
}
