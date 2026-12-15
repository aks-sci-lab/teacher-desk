// 한글 편집기 표 칸 블록 화면 (0.6.117, 한글 F5 셀 블록과 같게) — 엔진 일은 ../hwp/cellblock.js
// F5 한 번: 지금 칸 · 두 번: 방향키로 넓히기 · 세 번: 표 전체 · 칸을 끌거나 Shift+누르기로도 블록.
// 표 일 단추는 왼쪽 [표] 묶음과 오른쪽 클릭에만 (칸 위 작은 막대는 12-15 뺌). 블록에서: M 합치기 · S 나누기 · W 너비 같게 · H 높이 같게 · C 배경색 · Delete 지우기 창(줄·칸·글만·표, 선생님 12-11 "그냥 del 키로") · Backspace 글만 지우기 ·
//           Ctrl+방향키 칸 크기(표도 커짐) · Alt+방향키 칸 크기(표 크기 그대로) · Esc 풀기
import { el, toast, guarded } from '../ui.js';
import * as B from '../hwp/cellblock.js';

export const FILLS = [['#fff2cc', '연노랑'], ['#e2efda', '연초록'], ['#ddebf7', '연파랑'], ['#fce4d6', '연주황'], ['#ededed', '연회색'], [null, '없음']];
const STEP = 4;   // 칸 크기 한 번에 4px (약 1mm)

const cellOf = pos => pos?.cell ? { table: B.tableKey(pos), idx: pos.cell.path[pos.cell.path.length - 1].cellIndex } : null;   // 표 속 표도 (12-15)

// 지금 커서·고른 칸에서 블록 시작
export function start(ed, mode = 1) {
    let at = cellOf(ed.caret);
    if (!at) {
        const s = ed.curSlot();
        if (s?.table != null && Number.isInteger(s.cellBox?.cellIdx)) at = { table: s.table, idx: s.cellBox.cellIdx };
    }
    if (!at && ed.cellBlock) at = { table: ed.cellBlock.b.table, idx: null };
    if (!at) { toast('표 칸을 먼저 누르세요.'); return; }
    let b = at.idx != null ? B.blockOf(ed.doc, at.table, at.idx) : ed.cellBlock.b;
    if (!b) return;
    if (mode === 3) b = B.whole(ed.doc, b);
    set(ed, b, mode);
    toast(mode === 1 ? '칸 블록: 방향키로 옮기기, F5 한 번 더 누르면 넓히기 · M 합치기 · S 나누기 · C 배경색 · Esc 풀기'
        : mode === 2 ? '칸 블록 넓히기: 방향키로 넓혀요 (F5 한 번 더 = 표 전체)' : '표 전체를 골랐어요.');
}

// 지금 블록, 없으면 커서 칸(표 속 표도)·고른 칸 하나의 블록 — 블록을 켜지는 않음
export function blockAt(ed) {
    if (ed.cellBlock) return ed.cellBlock.b;
    const at = cellOf(ed.caret);
    if (at) return B.blockOf(ed.doc, at.table, at.idx);
    const s = ed.curSlot();
    return s?.table != null && Number.isInteger(s.cellBox?.cellIdx) ? B.blockOf(ed.doc, s.table, s.cellBox.cellIdx) : null;
}

export function set(ed, b, mode = 2) {
    ed.flushTyping();
    ed.caret = null; ed.anchor = null;
    ed.cellBlock = b ? { b, mode } : null;
    ed.drawSelection(); ed.drawCaret();
    draw(ed);
    ed.refreshTools();
    if (b) ed.desk.focus({ preventScroll: true });
}
export const clear = ed => { if (ed.cellBlock) set(ed, null); };

// 끌기: 다른 칸으로 넘어가면 블록으로 (같은 표만). 블록이 되면 true
export function dragTo(ed, anchorPos, pos) {
    const a = cellOf(anchorPos), p = cellOf(pos);
    if (!a || !p || a.table !== p.table || a.idx === p.idx) return false;
    const b = B.span(ed.doc, a.table, a.idx, p.idx);
    if (!b) return false;
    ed.cellBlock = { b, mode: 2 };
    ed.caret = null;
    ed.drawSelection(); ed.drawCaret();
    draw(ed);
    ed.refreshTools();
    return true;
}

// 고친 뒤(합치기·나누기 등) 표 격자가 바뀌어도 같은 자리를 덮게 다시 맞춤. 표가 없어지면 풂
function refit(ed) {
    const cb = ed.cellBlock;
    if (!cb) return null;
    try {
        const cells = B.tableCells(ed.doc, cb.b.table);
        if (!cells.length) throw new Error('표 없음');
        const { rows, cols } = B.size(ed.doc, cb.b);
        const r = { ...cb.b, r1: Math.min(cb.b.r1, rows - 1), r2: Math.min(cb.b.r2, rows - 1), c1: Math.min(cb.b.c1, cols - 1), c2: Math.min(cb.b.c2, cols - 1) };
        cb.b = B.normalize(cells, r);
        return cb.b;
    } catch { ed.cellBlock = null; return null; }
}

export function draw(ed) {
    ed.pane?.querySelectorAll('.hwp-cblock').forEach(n => n.remove());
    const b = ed.cellBlock && ed.doc && ed.pageCache ? refit(ed) : null;
    // 고른 칸 수는 왼쪽 [표] 묶음 이름 옆에 (선생님 12-15 "메뉴 파편화" — 칸 위에 뜨던 작은 막대를 없애고 표 일은 [표] 묶음·오른쪽 클릭 두 곳만)
    if (ed.blockCount) ed.blockCount.textContent = b ? `${B.count(ed.doc, b)}칸 고름` : '';
    if (!b) { ed.wrap?.querySelector('.hwp-fill-menu')?.remove(); return; }
    for (const x of B.boxes(ed.doc, b)) {
        const inner = ed.pageCache[x.page]?.inner;
        if (inner) inner.append(el('div.hwp-cblock', { style: `left:${x.x}px;top:${x.y}px;width:${x.w}px;height:${x.h}px` }));
    }
}

// 블록에 한 일 = 되돌리기 한 번 (Editor.change), 끝나면 블록을 새 격자에 맞춰 다시 그림
export function act(ed, fn) {
    if (!ed.cellBlock) return;
    guarded(() => ed.change(() => fn(ed.doc, ed.cellBlock.b)))();
    draw(ed);
    ed.refreshTools();
}

export function splitDialog(ed) {
    const rows = el('input', { type: 'number', min: 1, max: 20, value: 1 });
    const cols = el('input', { type: 'number', min: 1, max: 20, value: 2 });
    ed.dialog('셀 나누기', el('div.hwp-dlg-body',
        el('label.hwp-field', el('span', '줄 수'), rows), el('label.hwp-field', el('span', '칸 수'), cols),
        el('p.small.muted', '고른 칸마다 이만큼 나눠요. 합친 칸을 1줄 1칸으로 나누면 합치기가 풀려요.')),
    () => { act(ed, (d, b) => B.split(d, b, +rows.value || 1, +cols.value || 1)); });
    setTimeout(() => cols.select(), 0);
}

// 칸 배경색 고르기: 누른 단추([표] 묶음) 바로 아래, 글쇠 C·오른쪽 클릭이면 고른 칸 바로 아래
export function fillMenu(ed, near) {
    ed.wrap.querySelector('.hwp-fill-menu')?.remove();
    if (!ed.cellBlock) return;
    const now = B.props(ed.doc, ed.cellBlock.b);
    const cur = now.fillType && now.fillType !== 'none' ? String(now.fillColor || '').toLowerCase() : null;
    const away = e => { if (!menu.contains(e.target)) close(); };
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', away, true); };
    const menu = el('div.hwp-fill-menu', { role: 'menu', 'aria-label': '칸 배경색' }, ...FILLS.map(([v, name]) => el(`button${(v || null) === cur ? '.on' : ''}`, {
        type: 'button', title: `칸 배경: ${name}`, style: v ? `--c:${v}` : '',
        onclick: e => { e.stopPropagation(); close(); act(ed, (d, b) => B.fill(d, b, v)); ed.desk.focus({ preventScroll: true }); },
    }, v ? '' : '없음')));
    for (const ev of ['mousedown', 'pointerdown']) menu.addEventListener(ev, e => e.stopPropagation());
    menu.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); ed.desk.focus({ preventScroll: true }); } });
    ed.wrap.append(menu);
    const rs = near?.isConnected && near.offsetParent ? [near.getBoundingClientRect()] : [...ed.pane.querySelectorAll('.hwp-cblock')].map(n => n.getBoundingClientRect());
    const at = rs.length ? { left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), bottom: Math.max(...rs.map(r => r.bottom)) } : null;
    if (at) {
        const wr = ed.wrap.getBoundingClientRect(), w = menu.offsetWidth, h = menu.offsetHeight;
        const top = at.bottom - wr.top + 4 + h <= wr.height ? at.bottom - wr.top + 4 : Math.max(4, at.top - wr.top - h - 4);
        Object.assign(menu.style, { left: `${Math.max(4, Math.min(at.left - wr.left, wr.width - w - 4))}px`, top: `${top}px` });
    }
    setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
    menu.querySelector('button')?.focus({ preventScroll: true });
}

// 블록일 때 글쇠. 처리하면 true
export function key(ed, e, go) {
    if (!ed.cellBlock) return false;
    const c = e.code, ctrl = e.ctrlKey || e.metaKey, alt = e.altKey, shift = e.shiftKey;
    const d = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[c];
    if (d && (ctrl || alt) && !(ctrl && alt)) {
        const [dr, dc] = d;
        return go(() => act(ed, (doc, b) => dc ? B.resize(doc, b, 'w', dc * STEP * (shift ? 4 : 1), alt) : B.resize(doc, b, 'h', dr * STEP * (shift ? 4 : 1)))), true;
    }
    if (ctrl || alt) return false;   // Ctrl+Z 등은 원래대로
    if (d) return go(() => set(ed, B.moveBlock(ed.doc, ed.cellBlock.b, d[0], d[1], shift || ed.cellBlock.mode >= 2), ed.cellBlock.mode)), true;
    if (c === 'F5') return go(() => (ed.cellBlock.mode >= 2 ? start(ed, 3) : (ed.cellBlock.mode = 2, toast('칸 블록 넓히기: 방향키로 넓혀요 (F5 한 번 더 = 표 전체)')))), true;
    if (c === 'Escape') return go(() => clear(ed)), true;
    const m = {
        KeyM: () => act(ed, (doc, b) => B.merge(doc, b)),
        KeyS: () => splitDialog(ed),
        KeyW: () => act(ed, (doc, b) => B.equalize(doc, b, 'width')),
        KeyH: () => act(ed, (doc, b) => B.equalize(doc, b, 'height')),
        KeyC: () => fillMenu(ed),
        Delete: () => import('./hwprowcol.js').then(m => m.dialog(ed)),
        Backspace: () => act(ed, (doc, b) => B.clearText(doc, b)),
    }[c];
    if (m) return go(m), true;
    if (c === 'Enter' || c === 'F2') return go(() => clear(ed)), true;
    return false;
}
