// 📋 브리핑의 '할 일' 칸: 내 목록(끌어서 순서) + 다가오는 마감·AI 가 찾은 할 일 + 직접 쓰기, 그리고 다른 칸에서 끌어 오기
import { api } from '../api.js';
import { el, guarded, toast, dayLabel, todayIso } from '../ui.js';
import { findTab } from '../shell.js';
import { openItem } from './inbox.js';
import { openCalendar } from './calendar.js';
import { ddayOf } from './today-merge.js';

export const DRAG_TYPE = 'application/x-desk-todo';
const REORDER = 'application/x-desk-reorder';
const openNotes = new Set();   // 메모 칸을 펼쳐 둔 할 일 번호 (다시 그려도 유지)
const ORIGIN = { ai: 'AI', event: '일정', item: '받은 자료', manual: '' };
export const rerender = () => findTab('today')?.rerender();

export const addTodo = guarded(async payload => {
    await api.post('/api/todos', payload);
    toast('할 일로 옮겼습니다');
    rerender();
});

// 일정·AI 줄을 끝냄으로: 일정은 달력에도 '끝냄', AI 줄은 요약에서 숨김 (숨긴 줄은 [요약 ⋯] 에서 되돌림)
export const finishEvent = guarded(async e => {
    await api.patch(`/api/events/${e.id}`, { done: true });
    toast('끝냄으로 표시했습니다 (달력에서 되돌릴 수 있음)');
    rerender();
});
export const hideAi = guarded(async (key, hide = true) => {
    await api.post('/api/ai/hidden', { key, hide });
    if (hide) toast('요약에서 숨겼습니다 ([요약 ⋯] → 숨긴 줄 보기)');
    rerender();
});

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

// 날짜 + D-day 칸 (모든 줄이 같은 폭이라 글이 한 줄로 맞춰짐)
export function whenCell(date, time, done = false) {
    if (!date) return el('span.td-when', time || '');
    const dd = ddayOf(date, todayIso());
    const today = dd.n === 0;
    return el('span.td-when', { className: `td-when${dd.n < 0 ? ' over' : today ? ' today' : ''}` },
        el('span.td-date', today ? (time ? `오늘 ${time}` : '오늘') : dayLabel(date, false) + (time && dd.n <= 1 ? ` ${time}` : '')),
        !done && !today && el('span', { className: `ai-dday ${dd.n < 0 ? 'bad' : dd.cls}` }, dd.label));
}

const saveOrder = guarded(async ids => { await api.put('/api/todos/order', { ids }); rerender(); });

function notesBox(t) {   // 할 일 메모: 쓴 시각 · 고치기 · 지우기 (이 PC 에만 저장)
    const box = el('div.todo-notes');
    const add = el('input', { type: 'text', placeholder: '+ 메모 (Enter)', maxLength: 1000, onkeydown: guarded(async e => {
        if (e.key !== 'Enter' || !add.value.trim()) return;
        await api.post(`/api/todos/${t.id}/notes`, { text: add.value.trim() });
        rerender();
    }) });
    for (const n of t.notes || []) {
        box.append(el('div.todo-note',
            el('span.note-at', n.created_at.slice(5, 16) + (n.updated_at ? ' (고침)' : '')), el('span.note-txt', n.text),
            el('button.ai-x', { title: '메모 고치기', onclick: guarded(async () => {
                const v = window.prompt('메모 고치기', n.text);
                if (v == null || !v.trim() || v.trim() === n.text) return;
                await api.patch(`/api/todo-notes/${n.id}`, { text: v.trim() });
                rerender();
            }) }, '✎'),
            el('button.ai-x', { title: '메모 지우기', onclick: guarded(async () => {
                if (!window.confirm('이 메모를 지울까요?')) return;
                await api.del(`/api/todo-notes/${n.id}`);
                rerender();
            }) }, '✕')));
    }
    box.append(add);
    return box;
}

// 할 일 칸 본문. todos: 내 목록, upcoming: arrange() 의 다가오는 마감·AI 할 일
export function todoBox(todos, upcoming) {
    const patch = guarded(async (t, change) => { await api.patch(`/api/todos/${t.id}`, change); rerender(); });
    const del = guarded(async t => { await api.del(`/api/todos/${t.id}`); rerender(); });
    const input = el('input', { type: 'text', placeholder: '+ 할 일 쓰기 (Enter) · 다른 칸의 줄을 여기로 끌어 놓기', onkeydown: guarded(async e => {
        if (e.key !== 'Enter' || !input.value.trim()) return;
        await api.post('/api/todos', { text: input.value.trim(), origin: 'manual' });
        rerender();
    }) });
    const open = todos.filter(t => !t.done).map(t => t.id);
    const step = (t, d) => {   // ▲▼ (끌기 어려운 화면)
        const ids = [...open];
        const i = ids.indexOf(t.id);
        if (i < 0 || i + d < 0 || i + d >= ids.length) return;
        [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
        saveOrder(ids);
    };
    const mine = t => {
        const node = el('li', { className: `todo${t.done ? ' done' : ''}`, dataset: { todo: t.id } },
            el('span.todo-grip', { title: '끌어서 순서 바꾸기' }, t.done ? '' : '⠿'),
            el('input', { type: 'checkbox', checked: !!t.done, title: '끝냄으로 표시', 'aria-label': '끝냄', onchange: e => patch(t, { done: e.target.checked }) }),
            whenCell(t.date, t.time, t.done),
            el('span.ai-txt', { title: t.text }, t.item_id
                ? el('a', { href: '#', title: '자료 열기', onclick: e => { e.preventDefault(); openItem(t.item_id); } }, t.text) : t.text),
            ORIGIN[t.origin] && el('span.todo-from', ORIGIN[t.origin]),
            el('button.todo-memo', { title: '메모 (이 PC 에만 저장)', onclick: () => {
                openNotes.has(t.id) ? openNotes.delete(t.id) : openNotes.add(t.id);
                rerender();
            } }, '메모', (t.notes || []).length ? ` ${t.notes.length}` : ''),
            !t.done && el('span.todo-move',
                el('button', { title: '위로', onclick: () => step(t, -1) }, '▲'),
                el('button', { title: '아래로', onclick: () => step(t, 1) }, '▼')),
            el('button.ai-x', { title: t.hide_key ? '할 일에서 지우기 (AI 요약의 원래 줄로 되돌림)' : '할 일에서 지우기', onclick: () => del(t) }, '✕'),
            (openNotes.has(t.id) || (t.notes || []).length) && !t.done ? notesBox(t) : null);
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
    // 다가오는 마감(달력 일정) · AI 가 찾은 할 일: 체크하면 끝냄, 위로 끌어 올리면 내 목록의 그 자리에
    const sys = u => {
        const isEv = u.type === 'ev';
        const text = isEv ? evTitle(u.ev) : u.ai.text;
        const itemId = isEv ? u.ev.item_id : u.ai.itemIds[0];
        const node = el('li.todo.sys', { className: `todo sys${isEv ? '' : ' ai'}` },
            el('span.todo-grip', { title: '위로 끌어 올리면 내 목록에' }, '⠿'),
            el('input', { type: 'checkbox', title: isEv ? '끝냄으로 표시 (달력에도)' : '끝냄 (요약에서 숨김)', 'aria-label': '끝냄',
                onchange: () => (isEv ? finishEvent(u.ev) : hideAi(u.ai.key)) }),
            whenCell(u.date, isEv ? u.ev.time : u.ai.time),
            el('span.ai-txt', { title: text },
                u.ai?.fresh && el('span.ai-fresh', { title: `${u.ai.fresh} 에 새로 들어온 자료` }, '새'),
                el('a', { href: '#', title: itemId ? '자료 열기' : '달력에서 보기', onclick: e => { e.preventDefault(); itemId ? openItem(itemId) : openCalendar(); } }, text)),
            el('span.todo-from', { className: `todo-from${isEv ? '' : ' ai'}` }, isEv ? '마감' : 'AI'),
            !isEv && el('button.ai-x', { title: '요약에서 숨기기 (필요 없음)', onclick: () => hideAi(u.ai.key) }, '✕'));
        return movable(node, isEv ? evPayload(u.ev) : aiPayload(u.ai), false);
    };
    const list = el('ul.todo-list',
        todos.filter(t => !t.done).map(mine),
        upcoming.length > 0 && el('li.todo-sep', '다가오는 마감 · AI 가 찾은 할 일 — 위로 끌어 올리면 내 목록에'),
        upcoming.map(sys),
        todos.filter(t => t.done).map(mine));
    sortable(list, open);
    return el('div.todo-box', list, el('div.todo-add', input));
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
                id = (await api.post('/api/todos', JSON.parse(raw))).id;
                if (ids.includes(id)) ids.splice(ids.indexOf(id), 1);   // 이미 있던 같은 일정·자료
                toast('할 일로 옮겼습니다');
            }
            ids.splice(Math.min(at, ids.length), 0, id);
            await saveOrder(ids);
        })();
    });
}
