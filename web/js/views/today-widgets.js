// 📋 브리핑 위젯 바둑판 (12-09 선생님 "브리핑은 갤럭시 위젯처럼 하되 표시 정보를 고를 수 있게 하고 크기 조절도 가능하게해")
// - 6칸 바둑판에 위젯을 빈틈없이 채움(grid dense). 한 화면 = 4줄, 줄 높이는 화면 높이에 맞춤
// - 위젯 머리를 끌어 자리 옮기기, 오른쪽 아래 모서리를 끌어 크기 바꾸기(칸 단위), 머리를 길게 누르거나 ⋯ → 표시할 정보·크기·빼기
// - [위젯] 단추: 뺀 위젯 다시 넣기·처음 배치로. 배치는 화면 배치(layout.brief)에 넣어 이 PC 에 저장
// - 처음 배치는 '먼저 볼 것' 순서(지금 해야 할 것 → 다음 수업 → 새로 받은 자료)
import { el } from '../ui.js';
import { getLayout, setLayout } from '../shell.js';
import { homeroom } from '../store.js';

export const COLS = 6;
export const ROWS = 4;   // 한 화면에 보이는 줄 수 (넘치면 바둑판 안에서 굴림)

// 위젯 종류: 이름 · 크기 범위 [가로, 세로] · 표시할 정보(켜고 끄기) · render(ctx, 켠 정보, 크기) → section.card
const KINDS = new Map();
export function defineWidget(id, def) { KINDS.set(id, { id, min: [1, 1], max: [COLS, ROWS], opts: [], ...def }); }
export const widgetKinds = () => [...KINDS.values()];

// 처음 배치: 6칸 × 4줄을 꼭 채움 (첫 줄: 오늘 수업(넓게) · 오늘까지 할 일 / 아래: 받은 자료 · 오늘 · 할 일 · 다가오는 일정)
// 12-09 학사: 전체 시간표가 학사 팝업으로 가면서 '지금' 을 4칸 '오늘 수업' 으로 넓힘. 숫자 위젯(안 읽은 자료·우리 반)은 [위젯] 에서 다시 넣기
export const DEFAULT_BOARD = [
    { id: 'now', w: 4, h: 1 }, { id: 'must', w: 2, h: 1 },
    { id: 'inbox', w: 2, h: 3 }, { id: 'today', w: 2, h: 3 }, { id: 'todo', w: 2, h: 2 }, { id: 'left', w: 1, h: 1 }, { id: 'later', w: 1, h: 1 },
];
// 12-21 B5: 맨 아래 한 칸에 '오늘 남은 것'(퇴근 전 확인). 담임 배치는 '다가오는 일정' 자리를 내줌([위젯] 에서 다시 넣기). 배치를 손댄 PC(v2 저장)는 그대로
// 12-10 점검 담임 정할 것 사: 담임(학년·반 있음)이면 '우리 반' 도 처음부터 — 다가오는 일정 칸을 반으로 나눠 자리를 냄
export const HOMEROOM_BOARD = [
    { id: 'now', w: 4, h: 1 }, { id: 'must', w: 2, h: 1 },
    { id: 'inbox', w: 2, h: 3 }, { id: 'today', w: 2, h: 3 }, { id: 'todo', w: 2, h: 2 }, { id: 'class', w: 1, h: 1 }, { id: 'left', w: 1, h: 1 },
];
const firstBoard = () => (homeroom() ? HOMEROOM_BOARD : DEFAULT_BOARD);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 저장된 배치 읽기: 모르는 위젯은 빼고, 크기는 범위 안으로, 표시할 정보는 기본값 위에 덮음
// 옛 처음 배치(v1, 12-09 0.6.218) 를 손대지 않은 PC 는 새 처음 배치로. 손댄 PC 는 그대로 두고 '지금' 만 넓은 '오늘 수업' 으로
const OLD_DEFAULT = 'now:2x1,must:2x1,unread:1x1,class:1x1,inbox:2x3,today:2x3,todo:2x2,later:2x1';
const sig = list => list.map(x => `${x.id}:${x.w}x${x.h}`).join(',');
function migrate(saved) {
    if (!Array.isArray(saved?.list)) return firstBoard();
    if ((saved.v || 1) >= 2) return saved.list;
    if (sig(saved.list) === OLD_DEFAULT) return firstBoard();
    return saved.list.map(x => (x?.id === 'now' && (x.w || 0) < 4 ? { ...x, w: 4 } : x));
}

export function loadBoard() {
    const list = migrate(getLayout().brief);
    const seen = new Set();
    return list.filter(x => KINDS.has(x?.id) && !seen.has(x.id) && seen.add(x.id)).map(x => fit({ ...x }));
}
function fit(x) {
    const k = KINDS.get(x.id);
    x.w = clamp(Math.round(Number(x.w) || k.min[0]), k.min[0], k.max[0]);
    x.h = clamp(Math.round(Number(x.h) || k.min[1]), k.min[1], k.max[1]);
    x.opts = { ...Object.fromEntries(k.opts.map(o => [o.k, o.def !== false])), ...(x.opts || {}) };
    return x;
}
function saveBoard(list) {
    setLayout({ brief: { v: 2, list: list.map(({ id, w, h, opts }) => ({ id, w, h, opts })) } });
}

// ---------------------------------------------------------------- 바둑판 그리기
// ctx 는 위젯 render 에 그대로 넘어감. rerender() 는 배치를 바꾼 뒤 브리핑을 다시 그림
export function widgetBoard(ctx, rerender) {
    const list = loadBoard();
    const board = el('div.brief3.wg-board', { role: 'list', 'aria-label': '브리핑 위젯' });
    const commit = next => { saveBoard(next); rerender(); };
    for (const x of list) {
        const k = KINDS.get(x.id);
        let node;
        try { node = k.render(ctx, x.opts, x); } catch (e) { node = el('section.card', el('h3', el('span', k.title)), el('p.muted.small', '이 위젯을 그리지 못했어요.')); }
        node.classList.add('wg');
        node.dataset.wg = x.id;
        node.setAttribute('role', 'listitem');
        node.style.gridColumn = `span ${Math.min(x.w, COLS)}`;
        node.style.gridRow = `span ${x.h}`;
        node.classList.toggle('wg-small', x.w === 1 || x.h === 1);
        const head = node.querySelector(':scope > h3');
        const more = el('button.wg-more', { type: 'button', title: '표시할 정보·크기 바꾸기 (머리를 길게 눌러도 돼요)', 'aria-label': `${k.title} 위젯 설정`,
            onclick: e => { e.stopPropagation(); widgetMenu(more, x, list, commit); } }, '⋯');
        head?.append(more);
        if (head) bindMove(head, node, x, list, board, commit, () => widgetMenu(more, x, list, commit));
        node.append(el('span.wg-resize', { title: '끌어서 크기 바꾸기', 'aria-hidden': 'true' }));
        bindResize(node.lastChild, node, x, list, board, commit);
        board.append(node);
    }
    if (!list.length) board.append(el('div.wg-empty', el('p', '위젯을 모두 뺐어요.'), el('button.btn.primary', { type: 'button', onclick: () => commit(firstBoard()) }, '처음 배치로')));
    fitRows(board);
    return board;
}

// 줄 높이 = (바둑판 높이 - 틈) / 4 → 처음 배치가 노트북·24인치 모두 한 화면에 꼭 맞음
// 다시 그릴 때 줄 높이를 처음부터 알려 줘야 (모서리·머리를 끌어 놓은 뒤) 바둑판이 한 번 쪼그라들었다 펴지는 깜빡임이 없음 (12-11 "끌면 새로고침")
let lastRow = null;
function fitRows(board) {
    if (lastRow) board.style.setProperty('--wg-row', lastRow);
    const set = () => {
        const h = board.clientHeight;
        if (!h) return;
        const gap = parseFloat(getComputedStyle(board).rowGap) || 0;
        lastRow = `${Math.max(96, (h - gap * (ROWS - 1)) / ROWS)}px`;
        board.style.setProperty('--wg-row', lastRow);
    };
    new ResizeObserver(set).observe(board);
    requestAnimationFrame(set);
}

// ---------------------------------------------------------------- 끌어서 자리 옮기기 (머리 줄) · 길게 누르면 메뉴
function bindMove(head, node, x, list, board, commit, longPress) {
    head.classList.add('wg-handle');
    head.title = '끌어서 자리 옮기기 · 길게 누르면 설정';
    head.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.target.closest('button, a, input, select, textarea, label')) return;
        const sx = e.clientX, sy = e.clientY;
        let moving = false, target = null, after = false;
        const press = setTimeout(() => { if (!moving) { cleanup(); longPress(); } }, 550);
        const mark = () => {
            board.querySelectorAll('.wg-drop-before, .wg-drop-after').forEach(n => n.classList.remove('wg-drop-before', 'wg-drop-after'));
            target?.classList.add(after ? 'wg-drop-after' : 'wg-drop-before');
        };
        const move = ev => {
            const dx = ev.clientX - sx, dy = ev.clientY - sy;
            if (!moving && Math.hypot(dx, dy) < 6) return;
            if (!moving) { moving = true; clearTimeout(press); node.classList.add('wg-dragging'); document.body.classList.add('wg-moving'); head.setPointerCapture?.(ev.pointerId); }
            node.style.transform = `translate(${dx}px, ${dy}px)`;
            node.style.pointerEvents = 'none';
            const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.wg');
            node.style.pointerEvents = '';
            target = under && under !== node && board.contains(under) ? under : null;
            if (target) { const r = target.getBoundingClientRect(); after = r.width > r.height ? ev.clientX > r.left + r.width / 2 : ev.clientY > r.top + r.height / 2; }
            mark();
        };
        const up = () => {
            const was = moving, tgt = target, aft = after;
            cleanup();
            if (!was || !tgt) return;
            const next = list.filter(y => y !== x);
            let at = next.findIndex(y => y.id === tgt.dataset.wg);
            if (aft) at += 1;
            next.splice(at, 0, x);
            commit(next);
        };
        const cleanup = () => {
            clearTimeout(press);
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', cleanup);
            node.classList.remove('wg-dragging');
            node.style.transform = '';
            document.body.classList.remove('wg-moving');
            target = null;
            mark();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', cleanup);
    });
}

// ---------------------------------------------------------------- 모서리 끌어 크기 바꾸기 (칸 단위로 착착)
function bindResize(grip, node, x, list, board, commit) {
    grip.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const k = KINDS.get(x.id);
        const bs = getComputedStyle(board);
        const colGap = parseFloat(bs.columnGap) || 0, rowGap = parseFloat(bs.rowGap) || 0;
        const colW = (board.clientWidth - colGap * (COLS - 1)) / COLS;
        const rowH = parseFloat(bs.getPropertyValue('--wg-row')) || 120;
        const r0 = node.getBoundingClientRect();
        let w = x.w, h = x.h;
        grip.setPointerCapture?.(e.pointerId);
        node.classList.add('wg-sizing');
        const move = ev => {
            w = clamp(Math.round((ev.clientX - r0.left + colGap) / (colW + colGap)), k.min[0], k.max[0]);
            h = clamp(Math.round((ev.clientY - r0.top + rowGap) / (rowH + rowGap)), k.min[1], k.max[1]);
            node.style.gridColumn = `span ${w}`;
            node.style.gridRow = `span ${h}`;
            node.dataset.size = `${w}×${h}`;
        };
        const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            node.classList.remove('wg-sizing');
            delete node.dataset.size;
            if (w !== x.w || h !== x.h) { x.w = w; x.h = h; commit(list); }
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
    });
}

// ---------------------------------------------------------------- 작은 메뉴 (⋯ · 길게 누르기 · [위젯] 단추)
let openPop = null;
function closePop() { openPop?.remove(); openPop = null; document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', onEsc, true); }
const outside = e => { if (openPop && !openPop.contains(e.target)) closePop(); };
const onEsc = e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } };
function showPop(anchor, children, label) {
    closePop();
    const pop = el('div.wg-pop', { role: 'dialog', 'aria-label': label }, children);
    document.body.append(pop);
    const r = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = `${clamp(r.right - pw, 8, innerWidth - pw - 8)}px`;
    pop.style.top = `${r.bottom + 6 + ph > innerHeight - 30 ? Math.max(8, r.top - ph - 6) : r.bottom + 6}px`;
    openPop = pop;
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', onEsc, true); });
    pop.querySelector('input, button')?.focus();
}

const SIZE_CHOICES = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [2, 3], [3, 3], [4, 2], [6, 1]];
function widgetMenu(anchor, x, list, commit) {
    const k = KINDS.get(x.id);
    const sizes = SIZE_CHOICES.filter(([w, h]) => w >= k.min[0] && w <= k.max[0] && h >= k.min[1] && h <= k.max[1]);
    showPop(anchor, [
        el('div.wg-pop-title', k.title),
        k.opts.length ? el('div.wg-pop-sec', el('b', '표시할 정보'),
            k.opts.map(o => el('label.wg-opt', el('input', { type: 'checkbox', checked: x.opts[o.k] !== false,
                onchange: e => { x.opts[o.k] = e.target.checked; commit(list); closePop(); } }), o.label))) : null,
        el('div.wg-pop-sec', el('b', '크기'), el('div.wg-sizes', sizes.map(([w, h]) => el(`button.wg-size${w === x.w && h === x.h ? '.on' : ''}`, {
            type: 'button', title: `가로 ${w}칸 · 세로 ${h}칸`, onclick: () => { x.w = w; x.h = h; commit(list); closePop(); } },
            el('span.wg-size-ico', { style: `--w:${w};--h:${h}` }), `${w}×${h}`)))),
        el('button.btn.small.wg-remove', { type: 'button', onclick: () => { closePop(); commit(list.filter(y => y !== x)); } }, '이 위젯 빼기'),
    ], `${k.title} 위젯 설정`);
}

// 머리 줄 [위젯] 단추: 뺀 위젯 다시 넣기 · 처음 배치로
export function boardButton(rerender) {
    const btn = el('button.btn.small', { type: 'button', title: '위젯 더하기·빼기, 처음 배치로' }, '▦ 위젯');
    btn.addEventListener('click', () => {
        const list = loadBoard();
        const on = new Set(list.map(x => x.id));
        const commit = next => { saveBoard(next); rerender(); };
        showPop(btn, [
            el('div.wg-pop-title', '위젯'),
            el('p.wg-pop-hint', '머리를 끌어 자리 옮기기 · 모서리를 끌어 크기 · ⋯ 로 표시할 정보'),
            el('div.wg-pop-sec', widgetKinds().map(k => el('label.wg-opt', el('input', { type: 'checkbox', checked: on.has(k.id),
                onchange: e => {
                    const next = e.target.checked ? [...list, fit({ id: k.id, ...(firstBoard().find(d => d.id === k.id) || { w: k.min[0], h: k.min[1] }) })] : list.filter(y => y.id !== k.id);
                    closePop();
                    commit(next);
                } }), k.title, k.hint ? el('span.wg-opt-hint', k.hint) : null))),
            el('button.btn.small', { type: 'button', onclick: () => { closePop(); commit(firstBoard()); } }, '처음 배치로 되돌리기'),
        ], '위젯 고르기');
    });
    return btn;
}
