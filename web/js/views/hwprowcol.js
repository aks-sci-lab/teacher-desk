// 한글 편집기 '줄·칸 지우기' 팝업 (2026-12-11 선생님 "셀 삭제도 만들어줘", 한글 Alt+Delete 처럼) — 엔진 일은 ../hwp/rowcol.js
// 칸 블록(F5·끌기)에서 Delete(선생님 12-11 "그냥 del 키로", 글 쓰는 중 Delete 는 글자 지우기 그대로) · 지금 칸에서 Alt+Delete · 오른쪽 클릭 · [표] 탭 · 블록 막대 [지우기…]
// 팝업에서 단추에 마우스를 올리면(또는 방향키로 옮기면) 지워질 곳이 문서 위에 빨갛게 보임.
// 글쇠: R 줄 · C 칸 · D 글만 · T 표 · Esc 닫기.
// K4(12-21): '줄/칸 추가하기' 창(Alt+Insert, 한컴처럼 위·아래·왼·오른 + 개수, 넣을 자리가 파랗게 보임)·Ctrl+Enter 줄 추가·표 나누기/붙이기 — 합친 칸 표·표 속 표도
import { el, toast, guarded } from '../ui.js';
import * as B from '../hwp/cellblock.js';
import * as RC from '../hwp/rowcol.js';
import * as BL from './hwpblock.js';
import { editDialog } from '../edkit/dialog.js';

// 지울 곳: 칸 블록, 없으면 커서·고른 칸 하나(합친 칸이면 그 칸이 걸친 줄·칸)
export function target(ed) {
    if (ed.cellBlock) return ed.cellBlock.b;
    const p = ed.caret;
    if (p?.cell) return B.blockOf(ed.doc, B.tableKey(p), p.cell.path[p.cell.path.length - 1].cellIndex);   // 표 속 표도 (12-15)
    const s = ed.curSlot();
    return s?.table != null && Number.isInteger(s.cellBox?.cellIdx) ? B.blockOf(ed.doc, s.table, s.cellBox.cellIdx) : null;
}

const FN = { row: RC.deleteRows, col: RC.deleteCols, table: RC.deleteTable };
const DONE = { row: '줄을 지웠어요', col: '칸을 지웠어요', table: '표를 지웠어요' };

// 지우기 (되돌리기 한 번). what: 'row' | 'col' | 'table' | 'text'
export function run(ed, what, b = target(ed)) {
    if (!b) return toast('표 칸을 먼저 누르세요.');
    if (what === 'text') {
        if (!ed.cellBlock) BL.set(ed, b, 1);
        return BL.act(ed, (d, x) => B.clearText(d, x));
    }
    apply(ed, b, d => FN[what](d, b), DONE[what]);   // K1: Ctrl+Backspace 로도 지우니 바로 되돌리기
}

// 표 짜임을 바꾸는 일 하나 (되돌리기 한 번) → 돌려준 자리에 커서. done 이 있으면 [되돌리기] 알림
function apply(ed, b, fn, done) {
    ed.flushTyping();
    let pos = null;
    guarded(() => ed.change(() => { pos = fn(ed.doc); ed.caret = pos; }))().then(() => {
        if (!pos) return;
        if (ed.cellBlock) BL.set(ed, null);
        ed.setCaret(pos);
        const s = ed.slotOf(pos);
        if (s && s.key !== ed.cur) ed.select(s.key);
        ed.drawSelection();
        ed.refreshTools();
        if (done) toast(`${done}.`, 'ok', 6000, { action: { label: '되돌리기', onClick: () => ed.undo() } });
    });
}

// 줄·칸 넣기: where 'above' | 'below' | 'left' | 'right' (Ctrl+Enter = 아래에 줄 하나)
export function insert(ed, where = 'below', n = 1, b = target(ed)) {
    if (!b) return toast('표 칸을 먼저 누르세요.');
    apply(ed, b, d => RC.insert(d, b, where, n));
}
export function splitTable(ed, b = target(ed)) {
    if (!b) return toast('나눌 표의 칸을 누르세요. 그 줄부터 아래가 새 표가 돼요.');
    apply(ed, b, d => RC.splitTable(d, b), '표를 나눴어요');
}
export function joinTable(ed, b = target(ed)) {
    if (!b) return toast('붙일 위쪽 표의 칸을 누르세요.');
    apply(ed, b, d => RC.joinNext(d, b), '아래 표를 붙였어요');
}

// 한컴 '줄/칸 추가하기' (Alt+Insert): 네 자리 중 하나 + 개수. 단추에 마우스를 올리거나 방향키로 고르면 넣을 자리가 파란 띠로 보임
let lastWhere = 'below';
const ADDS = [['above', '↑', '위쪽에 줄'], ['below', '↓', '아래쪽에 줄'], ['left', '←', '왼쪽에 칸'], ['right', '→', '오른쪽에 칸']];
export function addDialog(ed) {
    ed.flushTyping();
    const b = target(ed);
    if (!b) return toast('표 안의 칸을 먼저 누르세요.');
    let where = lastWhere;
    const count = el('input', { type: 'number', min: 1, max: RC.ADD_MAX, value: 1, 'aria-label': '줄·칸 수' });
    const pick = v => { where = v; for (const o of opts) o.classList.toggle('on', o.dataset.where === v); count.previousElementSibling.textContent = v === 'left' || v === 'right' ? '칸 수' : '줄 수'; addPreview(ed, b, v); };
    const opts = ADDS.map(([v, arrow, name]) => el('button.hwp-rc-opt', { type: 'button', dataset: { where: v }, 'aria-label': `${name} 추가`,
        onclick: () => pick(v), ondblclick: () => m.run(), onmouseenter: () => addPreview(ed, b, v), onmouseleave: () => addPreview(ed, b, where), onfocus: () => pick(v) }, `${name} 추가`, el('kbd', arrow)));
    const keys = e => {
        const v = { ArrowUp: 'above', ArrowDown: 'below', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
        if (e.key === 'Enter' && e.target.dataset?.where && !e.isComposing) { e.preventDefault(); m.run(); return true; }
        if (!v || e.target === count) return false;
        e.preventDefault(); opts.find(o => o.dataset.where === v).focus();
        return true;
    };
    const m = editDialog({ title: '줄/칸 추가하기', cls: 'hwp-rc.hwp-rc-add', peek: true, keys, okLabel: '추가', note: '방향키로 자리 고르기 · 잘못 넣었으면 Ctrl+Z',
        focus: opts.find(o => o.dataset.where === where),
        body: [el('div.hwp-rc-list', ...opts), el('label.hwp-field', el('span', '줄 수'), count)],
        back: () => ed.desk, onClose: () => addPreview(ed, b, null),
        ok: () => { lastWhere = where; insert(ed, where, Math.max(1, Math.min(RC.ADD_MAX, Math.round(+count.value) || 1)), b); } });
    pick(where);
    reveal(ed, b, m.box);
    return m;
}

// 넣을 자리: 고른 줄(칸) 위·아래(왼·오른) 가장자리에 파란 띠 (쪽마다)
function addPreview(ed, b, where) {
    ed.pane?.querySelectorAll('.hwp-rc-addbar').forEach(n => n.remove());
    if (!where) return;
    const axis = where === 'above' || where === 'below' ? 'row' : 'col';
    const by = new Map();
    for (const x of B.boxes(ed.doc, RC.previewBlock(ed.doc, b, axis))) {
        const u = by.get(x.page) || { x1: x.x, y1: x.y, x2: x.x + x.w, y2: x.y + x.h };
        by.set(x.page, { x1: Math.min(u.x1, x.x), y1: Math.min(u.y1, x.y), x2: Math.max(u.x2, x.x + x.w), y2: Math.max(u.y2, x.y + x.h) });
    }
    const pages = [...by.keys()].sort((p, q) => p - q);
    const page = where === 'above' ? pages[0] : where === 'below' ? pages.at(-1) : pages[0];
    const u = by.get(page);
    if (!u) return;
    const T = 4;
    const r = { above: [u.x1, u.y1 - T / 2, u.x2 - u.x1, T], below: [u.x1, u.y2 - T / 2, u.x2 - u.x1, T],
        left: [u.x1 - T / 2, u.y1, T, u.y2 - u.y1], right: [u.x2 - T / 2, u.y1, T, u.y2 - u.y1] }[where];
    ed.pageCache?.[page]?.inner?.append(el('div.hwp-rc-addbar', { style: `left:${r[0]}px;top:${r[1]}px;width:${r[2]}px;height:${r[3]}px` }));
}

// 지워질 곳 미리 보기 (빨간 상자)
function preview(ed, b, axis) {
    ed.pane?.querySelectorAll('.hwp-rc-preview').forEach(n => n.remove());
    if (!axis) return;
    for (const x of B.boxes(ed.doc, RC.previewBlock(ed.doc, b, axis))) {
        ed.pageCache?.[x.page]?.inner?.append(el('div.hwp-rc-preview', { style: `left:${x.x}px;top:${x.y}px;width:${x.w}px;height:${x.h}px` }));
    }
}

export function dialog(ed) {
    ed.flushTyping();
    const b = target(ed);
    if (!b) return toast('표 안의 칸을 먼저 누르세요.');
    const n = RC.counts(ed.doc, b);
    let m = null;
    const tip = el('p.hwp-rc-tip');
    const show = (what, line) => { tip.textContent = line; preview(ed, b, what === 'text' ? 'cell' : what); };
    const opt = (what, key, title, sub, off) => el('button.hwp-rc-opt', {
        type: 'button', disabled: !!off, title: off || sub, dataset: { what },
        onclick: () => { m.close(); run(ed, what, b); },
        onmouseenter: () => show(what, off || sub), onfocus: () => show(what, off || sub),
    }, title, el('kbd', key));
    const all = '표를 통째로 없애려면 [표 지우기]';
    const opts = [
        opt('row', 'R', n.nr > 1 ? `줄 ${n.nr}개 지우기` : '줄 지우기', '고른 칸이 있는 가로줄을 표에서 없애요', n.allRows && `줄을 모두 지울 수는 없어요 — ${all}`),
        opt('col', 'C', n.nc > 1 ? `칸 ${n.nc}개 지우기` : '칸 지우기', '고른 칸이 있는 세로칸을 표에서 없애요', n.allCols && `칸을 모두 지울 수는 없어요 — ${all}`),
        opt('text', 'D', '글만 지우기', '칸은 두고 안의 글만 지워요 (블록에서 Backspace 와 같아요)'),
        opt('table', 'T', '표 지우기', '표를 통째로 없애요'),
    ];
    // D3: 편집기 공통 창. 뒤를 어둡게 하지 않아 지워질 곳(빨간 상자)이 보임 · 글쇠 R 줄 · C 칸 · D 글만 · T 표 · ↑↓ 옮기기
    const keys = e => {
        const live = opts.filter(o => !o.disabled);
        const i = live.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); live[(i + (e.key === 'ArrowDown' ? 1 : -1) + live.length) % live.length]?.focus(); return true; }
        const o = live.find(x => x.dataset.what === { KeyR: 'row', KeyC: 'col', KeyD: 'text', KeyT: 'table' }[e.code]);
        if (o && !e.ctrlKey && !e.altKey) { e.preventDefault(); o.click(); return true; }
        return false;
    };
    // 한글처럼 처음엔 '줄' — 고른 칸이 세로로 한 줄 전체면 '칸'
    const first = (n.allRows && !n.allCols ? opts[1] : opts.find(o => !o.disabled)) || opts[2];
    m = editDialog({ title: '무엇을 지울까요?', body: [el('div.hwp-rc-list', ...opts), tip], note: '잘못 지웠으면 Ctrl+Z', peek: true, keys, focus: first,
        back: () => ed.desk, cls: 'hwp-rc', onClose: () => preview(ed, b, null) });
    reveal(ed, b, m.box);
    return m;
}

// 고른 칸이 아래 창에 가리면 문서를 굴려 보이게 (지워질 곳을 보면서 고르게)
function reveal(ed, b, sheet) {
    const x = B.boxes(ed.doc, b);
    const inner = x.length && ed.pageCache?.[x[0].page]?.inner;
    if (!inner || !ed.desk) return;
    const ir = inner.getBoundingClientRect(), k = ir.width / (inner.offsetWidth || ir.width) || 1;
    const mine = x.filter(q => q.page === x[0].page);
    const top = ir.top + Math.min(...mine.map(q => q.y)) * k, bot = ir.top + Math.max(...mine.map(q => q.y + q.h)) * k;
    const sheetTop = sheet.getBoundingClientRect().top;   // 창 위쪽 (P2 뒤 창은 가운데) — 고른 칸이 그 위로 보이게
    const want = Math.min(bot + 12 - sheetTop, top - ed.desk.getBoundingClientRect().top - 12);
    if (want > 0) ed.desk.scrollTop += want;
}
