// 🖨 엑셀 인쇄 — 인쇄 창(무엇을·용지·방향·크기 + 쪽 미리 보기)과 쪽 그리기. 쪽 나누기 셈은 xlsxprintcalc.js, 인쇄는 docprint.js.
// 처음 값은 파일에 저장된 인쇄 영역·방향·배율·쪽 나눔. 시트 자료(ed.sheets)에서 바로 그리므로 저장하지 않은 고침도 나옴.
import { el, clear, toast } from '../ui.js';
import { editDialog } from '../edkit/dialog.js';
import { icon } from '../icons.js';
import { effStyle, formatValue } from './xlsxfmt.js';
import { isNumericText, keepsText } from './xlsxcalc.js';
import { PAPERS, digitWidth, colPx, rowPx, defaults, paperBox, paginate, headText } from './xlsxprintcalc.js';
import { printPages, isPrintKey } from './docprint.js';

const PAD = 3, LINE_H = 1.3, EXTRA_COLS = 12;
const RANK = { hair: 1, dotted: 2, dashed: 3, thin: 4, medium: 6, thick: 8, double: 7 };
const LINE = { hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', thin: '1px solid', medium: '2px solid', thick: '3px solid', double: '3px double', grid: '1px solid' };
const ruler = document.createElement('canvas').getContext('2d');
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

function fontOf(st, base) {
    const family = `"${String(st.font || base.font || '맑은 고딕').replace(/["\\]/g, '')}", "Malgun Gothic", "맑은 고딕", sans-serif`;
    return { px: (st.size || base.size || 11) * 4 / 3, family };
}

// 시트 하나를 종이에 옮길 자리로: 열·줄 자리(X·Y), 칸(글·바탕), 테두리. picked = 고른 범위 [r1,c1,r2,c2]
function measure(ed, sh, picked) {
    const base = ed.xfs?.[0] || {}, dw = digitWidth(base.font, base.size), nR = sh.rows.length, nC = sh.rows[0].length + EXTRA_COLS;
    const gone = r => sh.hiddenRows?.has(r) || sh.filterHidden?.has(r);
    const X = [0], Y = [0];
    for (let c = 0; c < nC; c++) X.push(X[c] + (sh.hiddenCols?.has(c) ? 0 : colPx(sh, c, dw)));

    const anchor = new Map(), covered = new Set();
    for (const m of sh.merges || []) {
        anchor.set(`${m[0]},${m[1]}`, m);
        for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) if (r !== m[0] || c !== m[1]) covered.add(`${r},${c}`);
    }

    // 칸 글·모양 읽기 + 자료가 있는 끝 찾기 (글·테두리·바탕이 있는 칸까지, 엑셀과 같음)
    const cells = [], end = [-1, -1], need = new Map(), wraps = [];
    let uncalc = 0;
    ed.withCalc(() => {
        for (let r = 0; r < nR; r++) for (let c = 0; c < sh.rows[0].length; c++) {
            const key = `${r},${c}`, own = sh.xf[key] != null || sh.fmt[key] != null, raw = sh.rows[r][c];
            if (!own && raw === '') continue;
            const st = effStyle(ed, sh, r, c), asText = keepsText(sh, r, c);
            let val = '', text = '';
            if (raw !== '' && !covered.has(key)) {
                ed.uncalc = false;
                val = asText ? raw : ed.displayValue(sh, r, c);
                if (ed.uncalc) uncalc++;
                text = asText ? val : formatValue(val, st.nf);
            }
            const bd = st.bd && Object.values(st.bd).some(Boolean);
            if (text === '' && !st.fill && !bd) continue;
            const m = anchor.get(key);
            end[0] = Math.max(end[0], text !== '' && m ? m[2] : r); end[1] = Math.max(end[1], text !== '' && m ? m[3] : c);
            const num = !asText && isNumericText(val), date = !asText && /^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}|$)/.test(val);
            const f = fontOf(st, base), cell = { r, c, m, st, text, f, num: num || date, h: st.h || (num || date ? 'right' : /^(TRUE|FALSE|#.+[!?A0])$/.test(val) ? 'center' : 'left') };
            cells.push(cell);
            if (text === '' || gone(r)) continue;
            if (!m) need.set(r, Math.max(need.get(r) || 0, Math.ceil(f.px * LINE_H)));
            if (st.wrap && !m) wraps.push(cell);
        }
    });
    // 줄 바꿈 칸은 실제로 몇 줄이 되는지 재어 줄 높이를 늘림
    if (wraps.length) {
        const box = el('div.xp-measure', ...wraps.map(k => { const d = el('div.xp-txt.wrap', { style: `${textCss(k)};width:${Math.max(8, X[k.c + 1] - X[k.c])}px` }, k.text); k.probe = d; return d; }));
        document.body.append(box);
        for (const k of wraps) { need.set(k.r, Math.max(need.get(k.r), Math.ceil(k.probe.getBoundingClientRect().height))); delete k.probe; }
        box.remove();
    }
    for (let r = 0; r < nR; r++) Y.push(Y[r] + (gone(r) ? 0 : rowPx(sh, r, need.get(r))));

    // 칸보다 긴 글: 엑셀처럼 옆 빈 칸 위로 이어 씀. 숫자는 잘리면 틀린 값이 되므로 글자를 줄여 다 보이게
    const busy = new Set(cells.filter(k => k.text !== '').map(k => `${k.r},${k.c}`));
    const blocked = (r, c) => c < 0 || c >= nC || busy.has(`${r},${c}`) || covered.has(`${r},${c}`);
    for (const k of cells) {
        const [r2, c2] = k.m ? [k.m[2], k.m[3]] : [k.r, k.c];
        Object.assign(k, { x: X[k.c], w: X[c2 + 1] - X[k.c], y: Y[k.r], ht: Y[r2 + 1] - Y[k.r] });
        k.x0 = k.x; k.x1 = k.x + k.w; k.shrink = 1;
        if (k.text === '' || k.st.wrap) continue;
        ruler.font = `${k.st.i ? 'italic ' : ''}${k.st.b ? 700 : 400} ${k.f.px}px ${k.f.family}`;
        const over = ruler.measureText(k.text).width + PAD * 2 - k.w;
        if (over <= 0 || !k.w) continue;
        if (k.num) { k.shrink = Math.max(0.3, k.w / (k.w + over)); continue; }
        if (k.m) continue;
        const goR = k.h === 'left' ? over : k.h === 'center' ? over / 2 : 0, goL = k.h === 'right' ? over : k.h === 'center' ? over / 2 : 0;
        for (let c = k.c + 1; k.x1 < k.x + k.w + goR && !blocked(k.r, c); c++) { k.x1 = X[c + 1]; if (!picked) end[1] = Math.max(end[1], c); }
        for (let c = k.c - 1; k.x0 > k.x - goL && !blocked(k.r, c); c--) k.x0 = X[c];
    }

    const lines = borders(cells, sh, X, Y, covered);
    const p = sh.print || {};
    const areas = picked ? [picked] : p.area?.length ? p.area : end[0] < 0 ? [] : [[0, 0, end[0], end[1]]];
    return { X, Y, cells, lines, areas, uncalc };
}

// 테두리: 맞닿은 두 칸이 같은 선을 나눠 가지므로 선 자리마다 굵은 쪽 하나만 남기고, 이어진 선은 하나로
function borders(cells, sh, X, Y, covered) {
    const H = new Map(), V = new Map();
    const put = (map, line, at, kind) => {
        const key = `${line},${at}`;
        if ((RANK[kind] || 0) > (RANK[map.get(key)] || 0)) map.set(key, kind);
    };
    const inside = new Map();   // 합친 칸 안쪽 선은 그리지 않음
    for (const m of sh.merges || []) for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) inside.set(`${r},${c}`, m);
    for (const k of cells) {
        const bd = k.st.bd, m = inside.get(`${k.r},${k.c}`);
        if (!bd || X[k.c + 1] === X[k.c] || Y[k.r + 1] === Y[k.r]) continue;
        if (!m || m[0] === k.r) put(H, k.r, k.c, bd.t);
        if (!m || m[2] === k.r) put(H, k.r + 1, k.c, bd.b);
        if (!m || m[1] === k.c) put(V, k.c, k.r, bd.l);
        if (!m || m[3] === k.c) put(V, k.c + 1, k.r, bd.r);
    }
    const runs = (map, horizontal) => {
        const list = [...map].map(([key, kind]) => { const [line, at] = key.split(',').map(Number); return { line, at, to: at, kind }; })
            .sort((a, b) => a.line - b.line || a.at - b.at), out = [];
        for (const s of list) {
            const last = out[out.length - 1];
            if (last && last.line === s.line && last.kind === s.kind && last.to + 1 === s.at) last.to = s.at;
            else out.push(s);
        }
        const [A, B] = horizontal ? [Y, X] : [X, Y];
        return out.map(s => ({ horizontal, kind: s.kind, pos: A[s.line], a: B[s.at], b: B[s.to + 1] }));
    };
    return [...runs(H, true), ...runs(V, false)];
}

function gridLines(M, sh) {
    const out = [], hidden = new Set();
    for (const m of sh.merges || []) {
        for (let r = m[0]; r <= m[2]; r++) for (let c = m[1]; c <= m[3]; c++) { if (r > m[0]) hidden.add(`h${r},${c}`); if (c > m[1]) hidden.add(`v${r},${c}`); }
    }
    for (const [r1, c1, r2, c2] of M.areas) {
        for (let r = r1; r <= r2 + 1; r++) for (let c = c1; c <= c2; c++) if (!hidden.has(`h${r},${c}`) || r > r2) out.push({ horizontal: true, kind: 'grid', pos: M.Y[r], a: M.X[c], b: M.X[c + 1] });
        for (let c = c1; c <= c2 + 1; c++) for (let r = r1; r <= r2; r++) if (!hidden.has(`v${r},${c}`) || c > c2) out.push({ horizontal: false, kind: 'grid', pos: M.X[c], a: M.Y[r], b: M.Y[r + 1] });
    }
    return out;
}

function textCss(k) {
    const st = k.st, out = [`font-size:${(k.f.px * (k.shrink || 1)).toFixed(2)}px`, `font-family:${k.f.family}`, `line-height:${LINE_H}`];
    if (st.b) out.push('font-weight:700');
    if (st.i) out.push('font-style:italic');
    if (st.u || st.s) out.push(`text-decoration:${[st.u && 'underline', st.s && 'line-through'].filter(Boolean).join(' ')}`);
    if (st.color) out.push(`color:${st.color}`);
    if (st.wrap) out.push(`text-align:${k.h}`);
    return out.join(';');
}

const px = n => `${Math.round(n * 100) / 100}px`;

function drawCell(k) {
    const out = [];
    if (k.st.fill) out.push(el('div.xp-fill', { style: `left:${px(k.x)};top:${px(k.y)};width:${px(k.w)};height:${px(k.ht)};background:${k.st.fill}` }));
    if (k.text === '') return out;
    const v = { top: 'flex-start', center: 'center' }[k.st.v] || 'flex-end';
    const side = k.st.wrap ? '' : k.h === 'right' ? `right:${px(k.x1 - k.x - k.w)}` : k.h === 'center' ? `left:${px(k.x + k.w / 2 - k.x0)};transform:translateX(-50%)` : `left:${px(k.x - k.x0)}`;
    out.push(el('div.xp-cell', { style: `left:${px(k.x0)};top:${px(k.y)};width:${px(k.x1 - k.x0)};height:${px(k.ht)};align-items:${v}` },
        el(`div.xp-txt${k.st.wrap ? '.wrap' : '.one'}`, { style: `${textCss(k)};${side}` }, k.text)));
    return out;
}

function drawLine(l) {
    const w = parseInt(LINE[l.kind], 10), at = px(l.pos - w / 2), len = px(l.b - l.a);
    return el(`div.xp-line${l.kind === 'grid' ? '.grid' : ''}`, { style: l.horizontal ? `left:${px(l.a)};top:${at};width:${len};border-top:${LINE[l.kind]}` : `left:${at};top:${px(l.a)};height:${len};border-left:${LINE[l.kind]}` });
}

// 시트의 네모 창 하나 (left·top = 쪽 안 자리)
function pane(M, lines, col, row, left, top, s) {
    const hit = (a0, a1, b0, b1) => a0 < b1 - 0.01 && a1 > b0 + 0.01;
    const kids = [];
    for (const k of M.cells) if (hit(k.y, k.y + k.ht, row.a, row.b) && hit(Math.min(k.x, k.x0), Math.max(k.x + k.w, k.x1), col.a, col.b)) kids.push(...drawCell(k));
    for (const l of lines) {
        const [along, across] = l.horizontal ? [col, row] : [row, col];
        if (l.pos >= across.a - 0.01 && l.pos <= across.b + 0.01 && hit(l.a, l.b, along.a, along.b)) {
            kids.push(drawLine({ ...l, a: Math.max(l.a, along.a), b: Math.min(l.b, along.b) }));
        }
    }
    kids.sort((a, b) => layer(a) - layer(b));
    return el('div.xp-pane', { style: `left:${px(left - 1)};top:${px(top - 1)};width:${px((col.b - col.a) * s + 2)};height:${px((row.b - row.a) * s + 2)}` },
        el('div.xp-in', { style: `transform:translate(1px,1px) scale(${s}) translate(${px(-col.a)},${px(-row.a)})` }, ...kids));
}
const layer = n => (n.classList.contains('xp-fill') ? 0 : n.classList.contains('xp-cell') ? 1 : 2);

// 준비한 시트(M) + 고른 값(o) → 쪽을 그리는 함수들
function layout(ed, sh, M, o) {
    const box = paperBox(sh, o), p = sh.print || {}, plan = paginate({ X: M.X, Y: M.Y, areas: M.areas, box, o, print: p }), s = plan.scale / 100;
    const lines = o.grid ? [...gridLines(M, sh), ...M.lines] : M.lines, now = new Date(), two = n => String(n).padStart(2, '0');
    const span = (T, t) => ({ a: T[t[0]], b: T[t[1] + 1] });
    const draw = i => {
        const { rows, cols } = plan.pages[i];
        const tR = rows.title ? span(M.Y, p.titleRows) : null, tC = cols.title ? span(M.X, p.titleCols) : null;
        const tw = tC ? (tC.b - tC.a) * s : 0, th = tR ? (tR.b - tR.a) * s : 0;
        const w = tw + (cols.b - cols.a) * s, h = th + (rows.b - rows.a) * s;
        const left = box.m.left + (p.hc ? Math.max(0, (box.innerW - w) / 2) : 0), top = box.m.top + (p.vc ? Math.max(0, (box.innerH - h) / 2) : 0);
        const ctx = { P: String(i + 1), N: String(plan.pages.length), D: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, T: `${two(now.getHours())}:${two(now.getMinutes())}`, A: sh.name, F: ed.name };
        const band = (code, css) => { const t = headText(code, ctx); return code ? el('div.xp-band', { style: `left:${px(box.m.left)};right:${px(box.m.right)};${css}` }, ...['L', 'C', 'R'].map(k => el(`div.${k}`, t[k]))) : null; };
        return el('div.xp-page', { style: `width:${px(box.w)};height:${px(box.h)}` },
            band(p.head, `top:${px(box.m.header)}`), band(p.foot, `bottom:${px(box.m.footer)}`),
            tR && tC ? pane(M, lines, tC, tR, left, top, s) : null,
            tR ? pane(M, lines, cols, tR, left + tw, top, s) : null,
            tC ? pane(M, lines, tC, rows, left, top + th, s) : null,
            pane(M, lines, cols, rows, left + tw, top + th, s));
    };
    return { box, scale: plan.scale, count: plan.pages.length, draw };
}

const over = (sh, M) => Math.max(0, ...M.areas.map(([, c1, , c2]) => (M.X[c2 + 1] - M.X[c1] - 0.5) / paperBox(sh, defaults(sh)).innerW));

export function openXlsxPrint(ed) {
    if (!ed.sheets?.length || ed.printOpen) return;
    if (ed.editing) ed.finishEdit(true);
    const cur = ed.sheet(), b = ed.bounds(), pickRange = [b.r1, b.c1, b.r2, b.c2], many = !same([b.r1, b.c1, b.r1, b.c1], pickRange);
    const shown = ed.sheets.filter(s => !s.sheetHidden);
    const made = new Map();
    const get = (sh, picked = null) => { const key = picked ? 'pick' : sh; if (!made.has(key)) made.set(key, measure(ed, sh, picked)); return made.get(key); };
    ed.printOpts ||= new Map();   // 시트마다 이 창에서 마지막에 고른 값 (닫았다 다시 열어도 그대로, 파일에는 안 적음)
    const optKey = cur.part || cur.name;
    const o = { ...(ed.printOpts.get(optKey) || defaults(cur, over(cur, get(cur)))) };
    let what = 'sheet', at = 0, parts = [];

    const field = (label, node) => el('label.hwp-field', el('span', label), node);
    const select = (opts, value, onPick) => { const s = el('select', { onchange: e => { onPick(e.target.value); at = 0; redraw(); } }, ...opts.map(([v, l]) => el('option', { value: v }, l))); s.value = String(value); return s; };
    const sizes = [...(o.fileSize ? [['file', '파일에 정한 대로']] : []), ['real', '원래 크기 (100%)'], ['width', '폭에 맞추기'], ['one', '한 쪽에 모두']];
    const f = {
        what: select([['sheet', `이 시트 (${cur.name})`], ...(many ? [['pick', '고른 칸만']] : []), ...(shown.length > 1 ? [['all', `모든 시트 (${shown.length}개)`]] : [])], what, v => { what = v; }),
        size: select(sizes, o.size, v => { o.size = v; }),
        dir: select([['', '세로'], ['1', '가로']], o.landscape ? '1' : '', v => { o.landscape = !!v; }),
        paper: select(Object.entries(PAPERS).filter(([k]) => k !== '1' && k !== '5' || Number(k) === o.paper).map(([k, v]) => [k, v[0]]), o.paper, v => { o.paper = Number(v); }),
        grid: el('input', { type: 'checkbox', checked: o.grid, onchange: e => { o.grid = e.target.checked; redraw(); } }),
    };
    const note = el('div.xp-note'), view = el('div.xp-view'), count = el('span.xp-count');
    const turn = d => { const n = total(); if (n) { at = Math.max(0, Math.min(n - 1, at + d)); showPage(); } };
    const prev = el('button.btn.small', { type: 'button', 'aria-label': '앞 쪽', title: '앞 쪽', onclick: () => turn(-1) }, '‹');
    const next = el('button.btn.small', { type: 'button', 'aria-label': '다음 쪽', title: '다음 쪽', onclick: () => turn(1) }, '›');
    const total = () => parts.reduce((n, p) => n + p.count, 0);
    const pageAt = i => { for (const p of parts) { if (i < p.count) return { part: p, node: p.draw(i) }; i -= p.count; } return null; };

    function showPage() {
        const n = total(), hit = n ? pageAt(at) : null;
        count.textContent = n ? `${at + 1} / ${n}쪽` : '0쪽';
        prev.disabled = at <= 0; next.disabled = at >= n - 1;
        if (!hit) return clear(view, el('p.hint', '인쇄할 내용이 없어요'));
        const { box } = hit.part, k = Math.min(((view.clientWidth || 440) - 24) / box.w, ((view.clientHeight || 440) - 24) / box.h);
        hit.node.style.transform = `scale(${k})`;
        clear(view, el('div.xp-thumb', { style: `width:${px(box.w * k)};height:${px(box.h * k)}` }, hit.node));
    }
    function redraw() {
        const all = what === 'all', list = all ? shown : [cur], Ms = list.map(sh => get(sh, what === 'pick' ? pickRange : null));
        for (const k of ['size', 'dir', 'paper', 'grid']) f[k].disabled = all;
        parts = list.map((sh, i) => (Ms[i].areas.length ? layout(ed, sh, Ms[i], all && sh !== cur ? ed.printOpts.get(sh.part || sh.name) || defaults(sh, over(sh, Ms[i])) : o) : null)).filter(Boolean);
        const missing = [...new Set(list.flatMap(sh => sh.print?.missing || []))], uncalc = Ms.reduce((n, M) => n + M.uncalc, 0);
        const scale = !all && parts[0] && parts[0].scale !== 100 ? `${parts[0].scale}% 크기로 줄여 인쇄해요.` : '';
        clear(note, ...[
            all ? '시트마다 정해 둔 용지와 크기대로 인쇄해요.' : scale,
            !all && parts[0]?.scale < 50 ? '글씨가 많이 작아요. 가로 방향이나 A3 로 바꿔 보세요.' : '',
            missing.length ? `${missing.join('·')}은 여기서 인쇄되지 않아요. 필요하면 엑셀에서 인쇄해 주세요.` : '',
            uncalc ? `앱이 계산하지 못하는 수식 ${uncalc}칸은 수식 글자로 나와요.` : '',
            list.some(sh => sh.truncated) ? '큰 시트라 앱이 읽은 앞부분(2,000줄·60열)만 인쇄돼요.' : '',
        ].filter(Boolean).map(t => el('p', t)));
        at = Math.min(at, Math.max(0, total() - 1));
        dlg && (dlg.okBtn.disabled = !total());
        showPage();
    }
    const run = () => {
        const n = total();
        if (!n) { toast('인쇄할 내용이 없어요'); return false; }
        ed.printOpts.set(optKey, o);
        const pages = [];
        for (let i = 0; i < n; i++) { const hit = pageAt(i); pages.push({ w: hit.part.box.w, h: hit.part.box.h, node: hit.node }); }
        setTimeout(() => printPages(ed.name, pages));   // 창을 닫은 뒤 브라우저 인쇄 창
        return true;
    };
    let dlg = null;
    ed.printOpen = true;
    dlg = editDialog({
        title: '인쇄', wide: true, cls: 'xp-dlg', okLabel: '인쇄', back: () => ed.keyIn || ed.gridWrap, focus: null, ok: run, onClose: () => { ed.printOpen = false; },
        body: [el('div.xp-side', field('무엇을', f.what), field('크기', f.size), field('방향', f.dir), field('용지', f.paper), el('label.xlsx-dlg-chk', f.grid, '칸 선도 인쇄'), note),
            el('div.xp-prev', view, el('div.xp-nav', prev, count, next))],
        keys: e => {
            if (isPrintKey(e)) { e.preventDefault(); dlg.run(); return true; }
            if (e.key === 'PageDown' || e.key === 'PageUp') { e.preventDefault(); turn(e.key === 'PageDown' ? 1 : -1); return true; }
            return false;
        },
    });
    dlg.okBtn.prepend(icon('print'));
    dlg.okBtn.focus({ preventScroll: true });
    redraw();
}
