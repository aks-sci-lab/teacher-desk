// 📊 엑셀 편집기 [댓글] — 누른 칸·끌어 고른 칸들에 AI 에게 할 말을 다는 곳 (2026-12-28, 선생님 "엑셀 문서도 같은 기능 추가").
// 댓글 칸·견주기는 ../edkit/comments.js(한글과 공통), 계산은 xlsxcommentcalc.js. 엑셀의 [메모]와 달리 파일에는 안 들어감.
import { el, toast } from '../ui.js';
import { icon } from '../icons.js';
import { Comments, PIN } from '../edkit/comments.js';
import { rangeRefText } from './xlsxcalc.js';
import { effStyle, formatValue, parsePasted, timeInput } from './xlsxfmt.js';
import { writeCells } from './xlsxkeys.js';
import { scrollToCell } from './xlsxgrid.js';
import * as X from './xlsxcommentcalc.js';

const short = t => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > 16 ? `${s.slice(0, 16)}…` : s; };
const sheetAt = (ed, t) => ed.sheets.findIndex(s => s.name === t.sheet);
// 칸을 고칠 때 보이는 글 (지금 시트가 아니어도)
function textAt(ed, sh, r, c) {
    const was = ed.active, i = ed.sheets.indexOf(sh);
    if (i === was) return ed.editText(r, c);
    ed.active = i;
    try { return ed.editText(r, c); } finally { ed.active = was; }
}

function show(ed, t) {   // 그 시트로 옮겨 칸이 보이게
    const i = sheetAt(ed, t);
    if (i < 0) return;
    if (i !== ed.active) { ed.active = i; ed.sel = { r: t.r, c: t.c }; ed.selEnd = { ...ed.sel }; ed.renderSheets(); ed.renderGrid(); }
    ed.select(t.r, t.c);
    scrollToCell(ed, t.r, t.c);
}

function hostOf(ed) {
    return {
        wrap: ed.wrap, area: ed.gridWrap,
        alive: () => !ed.gone,
        hint: '고칠 칸을 누르고 댓글을 적으세요 · 끌면 여러 칸을 한꺼번에',
        docName: () => ed.savedName || ed.name,
        focus: () => ed.focusGrid(),
        redraw: () => draw(ed),
        label: t => X.refOf(t),
        name(ts) {
            const a = ts[0], b = ts[ts.length - 1], text = short(a.text);
            return ts.length > 1 ? `${rangeRefText(a, b)} · ${ts.length}칸` : `${X.refOf(a)} 칸${text ? ` “${text}”` : ' (빈칸)'}`;
        },
        items: ts => ts.map(t => {
            const sh = ed.sheets[sheetAt(ed, t)];
            if (!sh) return { text: t.text, where: X.refOf(t), around: '' };
            const h = X.headsOf(sh, t), shown = formatValue(ed.displayValue(sh, t.r, t.c), effStyle(ed, sh, t.r, t.c).nf);
            return { text: t.text, around: '', where: [`${X.refOf(t)} 칸`, h.row && `줄: ${h.row}`, h.top && `열: ${h.top}`, shown !== t.text && `화면에 보이는 값: ${shown.slice(0, 40)}`].filter(Boolean).join(' · ').slice(0, 200) };
        }),
        extra: ts => { const sh = ed.sheets[sheetAt(ed, ts[0])]; return { kind: 'xlsx', about: sh ? X.headsOf(sh, ts[0]).about.slice(0, 1500) : '' }; },
        piece: ts => ts.map(t => t.text),
        check: (ts, old, texts) => X.check(ed.sheets, ts, old, texts),
        rect: ts => boxOf(ed, ts),
        reveal: ts => show(ed, ts[0]),
        put(c, texts) {
            if (ed.viewing) ed.setViewing(false);
            if (ed.editing) ed.finishEdit(true);
            sync(ed);
            const now = c.targets, sh = ed.sheets[sheetAt(ed, now[0])];
            if (!sh || c.state === 'fail') throw new Error('그사이 이 칸의 글이 바뀌었어요');
            show(ed, now[0]);
            const list = now.map((t, i) => {
                if (texts[i] === null) return null;
                const time = timeInput(texts[i], effStyle(ed, sh, t.r, t.c).nf);
                return { r: t.r, c: t.c, ...(time !== null ? { v: time } : parsePasted(texts[i])) };
            }).filter(Boolean);
            ed.cmt.putting = c;   // 제 손으로 넣는 동안은 '직접 고쳤어요' 로 보지 않음
            let mine = null;
            try { if (writeCells(ed, list, { select: false })) mine = ed.undoStack.at(-1); } finally { ed.cmt.putting = null; }
            return () => {
                if (ed.gone) return;
                if (mine && ed.undoStack.at(-1) === mine) ed.undo(); else toast('그 뒤에 더 고친 것이 있어요. 왼쪽 [되돌리기]를 눌러 차례로 돌아가세요.');
            };
        },
    };
}

const cm = ed => (ed.cmt ||= new Comments(hostOf(ed)));
export const isOn = ed => !!ed.cmt?.on;
export function toggle(ed) {
    if (!ed.loaded) return;
    if (ed.viewing) ed.setViewing(false);
    ed.leaveFx();
    if (ed.editing) ed.finishEdit(true);
    const c = cm(ed), many = !c.on && (ed.sel.r !== ed.selEnd.r || ed.sel.c !== ed.selEnd.c);   // 여러 칸을 골라 둔 채 누르면 바로 그 칸들에
    c.toggle();
    ed.cmtBtn?.classList.toggle('on', c.on);
    ed.cmtBtn?.setAttribute('aria-pressed', String(c.on));
    if (many) here(ed);
}
export function dispose(ed) { ed.cmt?.dispose(); }

// 고른 칸들에 댓글 (오른쪽 클릭 [댓글로 고치기…] 도)
export function here(ed) {
    if (ed.viewing) ed.setViewing(false);
    ed.leaveFx();
    if (ed.editing) ed.finishEdit(true);
    const sh = ed.sheet(), { cells, locked } = X.cellsOf(sh, ed.bounds(), (r, c) => ed.editText(r, c));
    if (!cells.length) return toast(locked ? '배열 수식 칸은 엑셀에서 고쳐 주세요' : '댓글을 달 칸이 없어요', 'error');
    cm(ed).start(cells);
}

// 표를 누름 (xlsxgrid.js wireTable). 댓글 중이면 고르기·끌기가 끝난 뒤 댓글 칸을 띄움. true = 편집기가 더 하지 않음
export function down(ed, e) {
    if (!isOn(ed)) return false;
    if (e.detail > 1) { e.preventDefault(); return true; }
    window.addEventListener('mouseup', () => setTimeout(() => { if (!ed.gone && isOn(ed)) here(ed); }), { once: true });
    return false;
}

// 줄·열을 넣고 지우면(되돌리기도) 댓글이 그 칸을 따라감 (xlsxstruct.js)
export function shift(ed, sheet, axis, at, n) {
    const c = ed.cmt;
    if (!c) return;
    for (const m of [...c.list]) if (!m.gone) { const ts = m.targets.map(t => X.shifted(t, sheet, axis, at, n)); c.moved(m, ts.some(t => !t) ? null : { targets: ts }); }
}

// 고칠 때마다 (xlsxedit.js markDirty): 댓글 단 칸을 직접 고쳤거나 시트가 없어졌는지
export function sync(ed) {
    const c = ed.cmt;
    if (!c?.list.length) return;
    for (const m of [...c.list]) {
        if (m.gone || m === c.putting) continue;
        const sh = ed.sheets[sheetAt(ed, m.targets[0])];
        if (!sh || m.targets.some(t => t.r >= sh.rows.length || t.c >= sh.rows[0].length)) { c.moved(m, null); continue; }
        const now = m.targets.map(t => ({ ...t, text: textAt(ed, sh, t.r, t.c) }));
        if (now.some((t, i) => t.text !== m.targets[i].text)) c.moved(m, { targets: now, edited: true });
    }
}

// 그려진 칸들을 감싼 화면 네모 (굴려서 하나도 안 그려졌거나 다른 시트면 null)
function boxOf(ed, ts) {
    if (!ts.length || ts[0].sheet !== ed.sheet()?.name) return null;
    let r = null;
    for (const t of ts) {
        const q = ed.cellMap.get(`${t.r},${t.c}`)?.getBoundingClientRect();
        if (q?.width) r = r ? { left: Math.min(r.left, q.left), right: Math.max(r.right, q.right), top: Math.min(r.top, q.top), bottom: Math.max(r.bottom, q.bottom) } : { left: q.left, right: q.right, top: q.top, bottom: q.bottom };
    }
    return r;
}

// 댓글 단 칸 테두리와 번호표 (표를 그리거나 굴릴 때마다 xlsxkeys.js placeGridExtras 가 부름). 줄 번호·열 머리 밑으로 들어간 것은 안 그림
export function draw(ed) {
    const c = ed.cmt, wrap = ed.gridWrap;
    ed.cmtLayer?.remove();
    ed.cmtLayer = null;
    if (!c?.list.length || !ed.tbl) return;
    const w = wrap.getBoundingClientRect(), corner = ed.tbl.querySelector('th.xlsx-corner')?.getBoundingClientRect();
    const minX = corner?.right ?? w.left, minY = corner?.bottom ?? w.top, x0 = w.left - wrap.scrollLeft, y0 = w.top - wrap.scrollTop;
    const layer = ed.cmtLayer = el('div.xlsx-cmt-layer');
    for (const m of c.list) {
        const b = m.gone ? null : boxOf(ed, m.targets);
        if (!b || b.right <= minX || b.bottom <= minY) continue;
        const left = Math.max(b.left, minX), top = Math.max(b.top, minY), [mark, tip] = PIN[m.state];
        layer.append(el(`div.hwp-cmt-hl${c.open === m ? '.on' : ''}`, { style: `left:${left - x0}px;top:${top - y0}px;width:${b.right - left}px;height:${b.bottom - top}px` }),
            el(`button.hwp-cmt-pin.${m.state}`, { type: 'button', tabIndex: -1, title: `댓글 ${m.n}: ${tip}${m.say || m.said ? ` — ${short(m.say || m.said)}` : ''}`, 'aria-label': `댓글 ${m.n} ${tip}`,
                style: `left:${b.right - x0 + 3}px;top:${top - y0 + (b.bottom - top > 24 ? 0 : (b.bottom - top - 24) / 2)}px`, onmousedown: e => e.stopPropagation(), onclick: e => { e.stopPropagation(); c.show(m); } }, icon('comment'), mark || String(m.n)));
    }
    wrap.append(layer);
    c.place();
}
