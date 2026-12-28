// 📋 브리핑의 '할 일' 칸: 직접 쓰기 + 내 목록(끌어서 순서) · 7일 안 마감 · AI 가 찾은 할 일(같은 자료는 한 묶음), 그리고 다른 칸에서 끌어 오기
// (0.6.132 날짜는 줄 오른쪽 작은 표시로 — 날짜 없는 줄에 빈 칸이 생기지 않게. AI·새 표시는 줄마다 대신 작은 제목·점으로)
import { askText } from '../appdialog.js';
import { api } from '../api.js';
import { el, clear, guarded, toast, dayLabel, todayIso, whenLabel } from '../ui.js';
import { findTab } from '../shell.js';
import { openItem } from './inbox.js';
import { openCalendar } from './calendar.js';
import { ddayOf, evDue } from './today-merge.js';
import { undoToast, movedToast } from '../undo.js';
import { rowMenu, copyItem } from '../ctxmenu.js';
import { dueButton, openDue } from './tododue.js';
import { eventFrom, todoUrl } from '../rowref.js';

export const DRAG_TYPE = 'application/x-desk-todo';
const REORDER = 'application/x-desk-reorder';
let openRow = null;   // 도구를 펼쳐 둔 줄 (다시 그려도 유지)
const ORIGIN = { ai: 'AI', event: '일정', item: '받은 자료', manual: '' };
const openGroups = new Set();   // 펼쳐 둔 AI 할 일 묶음 (다시 그려도 유지)
export const rerender = () => findTab('today')?.rerender();

// 브리핑 칸 하나 (제목 · 개수 · 오른쪽 작은 설명)
export function card(title, count, side, body, cls = '') {
    return el('section', { className: `card ${cls}`.trim() },
        el('h3', el('span', title), count != null && el('span.count', count), side ? el('span.card-side', side) : null),
        body);
}

export const patchTodo = guarded(async (t, change) => {
    const r = await api.patch(todoUrl(t), change);
    rerender();
    // 12-09 규칙 4: 쪽지·공문에서 만든 마지막 할 일을 체크하면 그 자료도 끝냄 → 알림 한 줄, [되돌리기] 하나로 둘 다 돌아옴
    const d = r?.item_done;
    if (d?.undo) undoToast(`할 일을 다 해서 '${String(d.title || '').slice(0, 24)}'도 끝냈어요`, d.undo, rerender);
});

export const addTodo = guarded(async payload => {
    movedToast(await api.post('/api/todos', payload), rerender);
    rerender();
});

// 일정·AI 줄을 끝냄으로: 일정은 달력에도 '끝냄', AI 줄은 요약에서 숨김 (숨긴 줄은 [요약 ⋯] 에서 되돌림)
// 12-08 사용성 점검 ②: 폰처럼 묻지 않고 바로 한 뒤 알림의 [되돌리기] 로 그 자리에서 되살림
const undoable = (msg, undo) => toast(msg, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => { await undo(); rerender(); }) } });
export const finishEvent = guarded(async e => {
    await api.patch(`/api/events/${e.id}`, { done: true, from: eventFrom(e) });
    undoable('끝냄으로 표시했습니다', () => api.patch(`/api/events/${e.id}`, { done: false, from: eventFrom(e) }));
    rerender();
});
export const hideAi = guarded(async (key, hide = true) => {
    await api.post('/api/ai/hidden', { key, hide });
    if (hide) undoable('요약에서 숨겼습니다', () => api.post('/api/ai/hidden', { key, hide: false }));
    rerender();
});
// 여러 줄(묶음 통째)을 한 번에 숨기고 [되돌리기] 한 번으로 모두 되살림
export const hideAiRows = guarded(async rows => {
    for (const x of rows) await api.post('/api/ai/hidden', { key: x.key, hide: true });
    undoable(`${rows.length}줄을 요약에서 숨겼습니다`, async () => {
        for (const x of rows) await api.post('/api/ai/hidden', { key: x.key, hide: false });
    });
    rerender();
});

// 지운 할 일·메모: 서버가 준 되돌리기 표(undo)로 같은 번호 그대로 되살림 (메모까지, desk/api/today.py)
const undoDelete = (msg, r) => r?.undo && undoable(msg, () => api.post('/api/todos/undo', { undo: r.undo }));

// 일정 이름: 규칙이 뽑은 짧은 일정 이름이 알맞으면 그것을, 너무 짧으면(예: '제출') 받은 자료 제목을
export const evTitle = e => (e.text && e.text.replace(/\s/g, '').length >= 5 ? e.text : e.item_title || e.text);
export const evPayload = e => ({ text: evTitle(e), date: e.date, time: e.time || null, item_id: e.item_id ?? null, event_id: e.id, origin: 'event' });
export const aiPayload = r => ({ text: r.text, date: r.date, time: r.time, item_id: r.itemIds[0] ?? null, origin: 'ai', hide_key: r.key });

// 이 줄을 '할 일' 칸으로 끌 수 있게 + 끌기 어려운 화면(폰)용 '할 일로' 단추
export function movable(node, payload, button = true) {
    node.draggable = true;
    node.classList.add('movable');
    node.addEventListener('dragstart', e => {
        e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(payload));
        e.dataTransfer.setData('text/plain', payload.text);
        e.dataTransfer.effectAllowed = 'copyMove';
        document.body.classList.add('dragging-todo');
    });
    node.addEventListener('dragend', () => document.body.classList.remove('dragging-todo'));
    if (button) node.append(el('button.to-todo', { title: '할 일로 옮기기', onclick: e => { e.stopPropagation(); addTodo(payload); } }, '할 일로'));
    return node;
}

// 칸 전체에 놓아도 할 일로 (목록 줄 사이에 놓으면 그 자리로)
export function dropZone(node) {
    node.addEventListener('dragover', e => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        node.classList.add('drop-on');
    });
    node.addEventListener('dragleave', e => { if (!node.contains(e.relatedTarget)) node.classList.remove('drop-on'); });
    node.addEventListener('drop', e => {
        node.classList.remove('drop-on');
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!raw) return;
        e.preventDefault();
        addTodo(JSON.parse(raw));
    });
    return node;
}

// 날짜 표시 (줄 오른쪽): 지남은 빨강, 오늘·내일은 시각까지, 사흘 안은 붉은 D-n
export function dueChip(date, time) {
    if (!date) return null;
    const dd = ddayOf(date, todayIso());
    const t = time ? ` ${time}` : '';
    if (dd.n < 0) return el('span.due.over', el('span.dd', '지남'), ` ${dayLabel(date, false)}`);
    if (dd.n === 0) return el('span.due.today', el('span.dd', '오늘'), t);
    if (dd.n === 1) return el('span.due.soon', el('span.dd', '내일'), t);
    return el('span', { className: `due${dd.n <= 3 ? ' soon' : ''}` }, `${dayLabel(date, false)} `, el('span.dd', dd.label));
}
const freshDot = at => el('span.fresh-dot', { title: `${at} 에 새로 들어온 자료에서 찾음` });

// Enter 로 더하기: 한글 조합 중 Enter 는 부르는 쪽에서 거르고, 여기서는 보내는 동안 한 번만 + 칸을 바로 비움
// (보낸 뒤 비우면 그사이 Enter 한 번 더에 같은 줄이 둘 생김). 다시 그린 뒤에도 그 칸에 커서를 둬 잇달아 쓸 수 있게
const sending = new Set();
let focusAfter = null, focusAt = 0;   // 커서를 돌려놓을 칸 (몇 초 안에 다시 그릴 때만)
async function submitOnce(input, send, key) {
    const text = input.value.trim();
    if (!text || sending.has(key)) return;
    sending.add(key);
    input.value = '';
    try {
        await send(text);
        focusAfter = key; focusAt = Date.now();
        rerender();
    } catch (e) {
        if (!input.value) input.value = text;   // 못 보냈으면 쓴 글을 돌려놓음
        toast(e.message || String(e), 'error', 6000);
    } finally { sending.delete(key); }
}
export const holdFocus = key => { focusAfter = key; focusAt = Date.now(); };   // 브리핑이 1분마다 다시 그릴 때 빈 '할 일 쓰기' 칸의 커서를 지킴
function refocus(input, key) {
    if (focusAfter !== key || Date.now() - focusAt > 10000) return;
    requestAnimationFrame(() => { if (input.isConnected && focusAfter === key) { focusAfter = null; input.focus(); } });
}

const saveOrder = guarded(async ids => { await api.put('/api/todos/order', { ids }); rerender(); });

function notesBox(t, full) {   // 할 일 메모 (이 PC 에만 저장). full: 줄을 펼쳤을 때만 쓴 시각 · 고치기 · 지우기 · 쓰기 칸
    const box = el('div.todo-notes');
    if (!full) { box.append(...t.notes.map(n => el('div.todo-note', el('span.note-txt', n.text)))); return box; }
    const add = el('input', { type: 'text', placeholder: '+ 메모 (Enter)', maxLength: 1000, onkeydown: e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submitOnce(add, text => api.post(`/api/todos/${t.id}/notes`, { text }), `note-${t.id}`);
    } });
    for (const n of t.notes || []) {
        box.append(el('div.todo-note',
            el('span.note-at', whenLabel(n.created_at) + (n.updated_at ? ' (고침)' : '')), el('span.note-txt', n.text),
            el('button.ai-x', { title: '메모 고치기', onclick: guarded(async () => {
                const v = await askText({ title: '메모 고치기', value: n.text, multiline: true, ok: '고치기' });
                if (!v || v === n.text) return;
                await api.patch(`/api/todo-notes/${n.id}`, { text: v.trim() });
                rerender();
            }) }, '✎'),
            el('button.ai-x', { title: '메모 지우기 (알림에서 되돌릴 수 있음)', onclick: guarded(async () => {
                undoDelete('메모를 지웠습니다', await api.del(`/api/todo-notes/${n.id}`));
                rerender();
            }) }, '✕')));
    }
    box.append(add);
    refocus(add, `note-${t.id}`);
    return box;
}

// 할 일 칸 본문. r: arrange() 결과 (mine 내 목록 · soon 7일 안 마감 · checks 날짜 없는 AI 할 일과 묶음 · todos 끝낸 것까지)
export function todoBox(r) {
    const del = guarded(async t => { undoDelete('할 일을 지웠습니다', await api.del(todoUrl(t))); rerender(); });
    const input = el('input', { type: 'text', placeholder: '+ 할 일 쓰기 (Enter)', title: '할 일을 쓰고 Enter · 다른 칸의 줄을 여기로 끌어 놓아도 돼요', onkeydown: e => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) submitOnce(input, text => api.post('/api/todos', { text, origin: 'manual' }), 'todo-add');
    } });
    refocus(input, 'todo-add');
    const open = r.todos.filter(t => !t.done).map(t => t.id);   // 오늘 칸에 간 할 일까지 포함한 전체 순서
    const shown = r.mine.map(t => t.id);
    // 12-16 '복사 기능이 필요한 곳': 같은 글·날짜·시각으로 바로 아래 한 줄 (끝낸 줄을 복사하면 안 끝낸 새 줄) — 알림 [되돌리기]
    const copyTodo = guarded(async t => {
        const made = await api.post('/api/todos', { text: t.text, date: t.date || null, time: t.time || null, origin: 'manual' });
        const ids = open.filter(id => id !== made.id);
        const at = ids.indexOf(t.id);
        if (at >= 0) {   // 끝낸 줄을 복사하면 새 줄은 내 목록 맨 아래(서버 기본)
            ids.splice(at + 1, 0, made.id);
            await api.put('/api/todos/order', { ids });
        }
        toast('할 일을 바로 아래에 복사했어요', 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => { await api.del(todoUrl(made)); rerender(); }) } });
        rerender();
    });
    const step = (t, d) => {   // ▲▼ (끌기 어려운 화면): 보이는 바로 옆 줄과 자리 바꿈
        const i = shown.indexOf(t.id), j = i + d;
        if (i < 0 || j < 0 || j >= shown.length) return;
        const ids = [...open], a = ids.indexOf(t.id), b = ids.indexOf(shown[j]);
        [ids[a], ids[b]] = [ids[b], ids[a]];
        saveOrder(ids);
    };
    // 줄에는 체크·글·날짜만. 줄을 누르면(글이 자료로 이어지면 글 밖이나 ▾) 그 아래에 도구가 펼쳐짐, 한 번에 한 줄만 (12-25)
    const tool = (label, title, onclick, cls = '') => el('button', { type: 'button', className: `todo-tool${cls}`, title, onclick }, label);
    const unfold = (node, key, name, tools) => {
        const on = openRow === key;
        const toggle = () => { openRow = on ? null : key; draw(key); };
        node.classList.toggle('open', on);
        node.dataset.row = key;
        node.append(el('button.todo-open', { type: 'button', title: on ? '접기' : '메모·지우기 펼치기', 'aria-label': `${name} 도구`, 'aria-expanded': String(on), onclick: toggle }, on ? '▴' : '▾'));
        node.addEventListener('click', e => { if (!e.target.closest('a, button, input, .todo-tools, .todo-notes') && !getSelection()?.toString()) toggle(); });
        if (on) node.append(el('div.todo-tools', tools));
    };
    const mine = t => {
        const node = el('li', { className: `todo${t.done ? ' done' : ''}`, dataset: { todo: t.id } },
            el('span.todo-grip', { title: '끌어서 순서 바꾸기' }, t.done ? '' : '⠿'),
            el('input', { type: 'checkbox', checked: !!t.done, title: '끝냄으로 표시', 'aria-label': '끝냄', onchange: e => patchTodo(t, { done: e.target.checked }) }),
            el('span.ai-txt', { title: t.text }, t.item_id
                ? el('a', { href: '#', title: '자료 열기', onclick: e => { e.preventDefault(); openItem(t.item_id); } }, t.text) : t.text),
            t.done ? null : dueButton(t, dueChip(t.date, t.time), rerender));
        unfold(node, `t${t.id}`, t.text, [
            ORIGIN[t.origin] && el('span.todo-from', { title: `${ORIGIN[t.origin]}에서 옮겨 온 할 일` }, `${ORIGIN[t.origin]}에서`),
            t.item_id && tool('자료 열기', '이 할 일이 나온 쪽지·공문', () => openItem(t.item_id)),
            !t.done && shown.length > 1 && [tool('▲', '위로', () => step(t, -1)), tool('▼', '아래로', () => step(t, 1))],
            tool('복사', '같은 글·날짜로 바로 아래에 하나 더', () => copyTodo(t)),
            tool('지우기', t.hide_key ? '할 일에서 지우기 (AI 요약의 원래 줄로 되돌림)' : '할 일에서 지우기 (알림에서 되돌리기)', () => del(t), ' danger')]);
        const isOpen = openRow === `t${t.id}`;
        if (!t.done && (isOpen || (t.notes || []).length)) node.append(notesBox(t, isOpen));   // 접혀 있어도 써 둔 메모 글은 보임
        rowMenu(node, () => [
            copyItem(() => copyTodo(t), '같은 글·날짜로 바로 아래에 할 일을 하나 더 만들어요'),
            !t.done && { label: '날짜 고치기', onclick: () => openDue(node, t, rerender) },
            !t.done && { label: '✎ 메모', onclick: () => { openRow = `t${t.id}`; draw(); list.querySelector(`[data-todo="${t.id}"] .todo-notes input`)?.focus(); } },
            '-',
            { label: '지우기', danger: true, onclick: () => del(t) },
        ], { skip: e => e.target.matches('input[type=text]') });
        if (!t.done) {
            node.draggable = true;
            node.addEventListener('dragstart', e => {
                e.dataTransfer.setData(REORDER, String(t.id));
                e.dataTransfer.effectAllowed = 'move';
                node.classList.add('dragging');
            });
            node.addEventListener('dragend', () => node.classList.remove('dragging'));
        }
        return node;
    };
    // 7일 안 마감(달력) · AI 가 찾은 할 일: 체크하면 끝냄, 위로 끌어 올리면 내 목록의 그 자리에
    const sys = (u, sub = false) => {
        const isEv = u.type === 'ev';
        const text = isEv ? evTitle(u.ev) : u.ai.text;
        const itemId = isEv ? u.ev.item_id : u.ai.itemIds[0];
        const node = el('li', { className: `todo sys${isEv ? '' : ' ai'}${sub ? ' in-grp' : ''}`, title: isEv ? '달력의 마감' : 'AI 가 받은 자료에서 찾은 할 일' },
            el('span.todo-grip', { title: '위로 끌어 올리면 내 목록에' }, '⠿'),
            el('input', { type: 'checkbox', title: isEv ? '끝냄으로 표시 (달력에도)' : '끝냄 (요약에서 숨김)', 'aria-label': '끝냄',
                onchange: () => (isEv ? finishEvent(u.ev) : hideAi(u.ai.key)) }),
            el('span.ai-txt', { title: text },
                u.ai?.fresh && freshDot(u.ai.fresh),
                el('a', { href: '#', title: itemId ? '자료 열기' : '달력에서 보기', onclick: e => { e.preventDefault(); itemId ? openItem(itemId) : openCalendar(); } }, text)),
            dueButton(isEv ? evDue(u.ev) : null, dueChip(u.date, isEv ? u.ev.time : u.ai.time), rerender));
        const payload = isEv ? evPayload(u.ev) : aiPayload(u.ai);
        unfold(node, isEv ? `e${u.ev.id}` : `a${u.ai.key}`, text, [
            itemId && tool('자료 열기', '이 줄이 나온 쪽지·공문', () => openItem(itemId)),
            tool('할 일로', '내 목록으로 옮기기', () => addTodo(payload)),
            !isEv && tool('숨기기', '요약에서 숨기기 (필요 없음)', () => hideAi(u.ai.key), ' danger')]);
        return movable(node, payload, false);
    };
    // 같은 자료에서 나온 AI 할 일 묶음: 한 줄로 접어 두고 누르면 펼침
    const group = g => {
        const isOpen = openGroups.has(g.key);
        const fresh = g.rows.find(x => x.fresh)?.fresh;
        const hideAll = () => hideAiRows(g.rows);
        const toggle = e => {
            if (e.target.closest('button, a')) return;
            isOpen ? openGroups.delete(g.key) : openGroups.add(g.key);
            rerender();
        };
        const head = el('li', { className: `todo-group${isOpen ? ' open' : ''}`, title: isOpen ? '접기' : '펼쳐 보기', onclick: toggle },
            el('span.grp-caret', isOpen ? '▾' : '▸'),
            el('span.grp-title', fresh && freshDot(fresh),
                g.itemId ? el('a', { href: '#', title: '자료 열기', onclick: e => { e.preventDefault(); openItem(g.itemId); } }, g.title) : g.title),
            el('span.grp-n', `${g.rows.length}가지`),
            el('button.grp-hide', { title: '이 묶음을 모두 요약에서 숨기기 (다 확인함)', onclick: hideAll }, '모두 확인'));
        return [head, isOpen ? g.rows.map(x => sys({ type: 'ai', ai: x, date: null }, true)) : null];
    };
    const sec = (label, n, hint) => el('li.todo-sec', el('b', label), n != null && el('span.sec-n', n), hint && el('span.sec-hint', hint));
    const checkN = r.checks.reduce((n, c) => n + (c.type === 'group' ? c.rows.length : 1), 0);
    const done = r.todos.filter(t => t.done);
    const others = r.soon.length || r.checks.length;
    const rows = () => [
        r.mine.length && others ? sec('내 목록', r.mine.length, '끌어서 순서') : null,
        r.mine.map(mine),
        r.soon.length ? sec('마감 · 7일 안', r.soon.length, '가까운 날부터') : null,
        r.soon.map(u => sys(u)),
        r.checks.length ? sec('AI 가 찾은 할 일', checkN, '날짜 없음 · 위로 끌면 내 목록에') : null,
        r.checks.map(c => (c.type === 'group' ? group(c) : sys(c))),
        done.length ? sec('오늘 끝낸 것', done.length) : null,
        done.map(mine)];
    const list = el('ul.todo-list', rows());
    function draw(key) {   // 펼치고 접기: 목록만 다시 그림(굴린 자리 그대로), 누르던 ▾ 에 초점
        clear(list, rows());
        if (key) [...list.children].find(n => n.dataset.row === key)?.querySelector('.todo-open')?.focus({ preventScroll: true });
    }
    sortable(list, open);
    return el('div.todo-box', el('div.todo-add', input),
        r.mine.length || others || done.length ? list : el('p.muted.small', '할 일이 없습니다. 위 칸에 쓰거나 다른 칸의 줄을 끌어 놓으세요.'));
}

// 할 일 목록 안에서 끌어 놓기: 내 목록 줄 사이에 파란 줄을 보여 주고, 놓으면 그 자리로
function sortable(list, open) {
    const unmark = () => list.querySelectorAll('.drop-before, .drop-after').forEach(n => n.classList.remove('drop-before', 'drop-after'));
    const spot = e => {   // 놓을 자리: [기준 줄, 앞/뒤]
        const anchors = [...list.querySelectorAll('li.todo[data-todo]:not(.done)')];
        const li = e.target.closest('li.todo[data-todo]:not(.done)');
        if (li) {
            const r = li.getBoundingClientRect();
            return [li, e.clientY < r.top + r.height / 2 ? 'before' : 'after'];
        }
        return anchors.length ? [anchors[anchors.length - 1], 'after'] : [null, 'after'];
    };
    list.addEventListener('dragover', e => {
        const types = e.dataTransfer.types;
        if (!types.includes(REORDER) && !types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();   // 칸 전체(dropZone)가 따로 받지 않게
        e.dataTransfer.dropEffect = 'move';
        unmark();
        const [li, where] = spot(e);
        li?.classList.add(`drop-${where}`);
    });
    list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) unmark(); });
    list.addEventListener('drop', e => {
        const moving = e.dataTransfer.getData(REORDER);
        const raw = e.dataTransfer.getData(DRAG_TYPE);
        if (!moving && !raw) return;
        e.preventDefault();
        e.stopPropagation();
        const [li, where] = spot(e);
        unmark();
        const ids = open.filter(id => String(id) !== moving);
        let at = li ? ids.indexOf(Number(li.dataset.todo)) : ids.length;
        if (at < 0) at = ids.length;
        else if (where === 'after') at += 1;
        guarded(async () => {
            let id = Number(moving);
            if (!moving) {   // 다가오는 마감·AI 줄·다른 칸의 줄: 할 일로 만든 뒤 그 자리에
                const t = await api.post('/api/todos', JSON.parse(raw));
                id = t.id;
                if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);   // 이미 있던 같은 일정·자료
                movedToast(t, rerender);
            }
            ids.splice(Math.min(at, ids.length), 0, id);
            await saveOrder(ids);
        })();
    });
}
