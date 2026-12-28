// 받은 자료(쪽지·공문) 창이 같이 쓰는 단추 줄과 '만든 것' 한 줄 (2026-12-25 규칙 검토, docs/UI-RULES.md '업무 흐름 규칙' 3·4·10)
// - 두 창의 단추는 늘 같은 이름·같은 차례: [할 일로][📝 문서 만들기][✓ 끝냄][⋯]. 덜 쓰는 것은 ⋯ 안.
// - 할 일로: 한 번 누르면 제목과 가까운 마감이 할 일로 (선생님 12-25 '[할 일로] 단추 하나'). 안 끝난 할 일이 이미 있으면 흐리게.
//   일정은 글 속 날짜를 눌러 넣고 일정 단추는 따로 두지 않음.
// - ✓ 끝냄: 그 자료에서 만든 할 일·마감도 같이 끝내고, 알림의 [되돌리기] 하나로 모두 돌아옴.
// - 만든 것: 달력에 넣은 일정·만든 할 일·만든 한글 문서가 있을 때만 한 줄 (이미 만들었는지 모르고 또 만들지 않게).
import { api } from '../api.js';
import { el, guarded } from '../ui.js';
import { emit, showView } from '../shell.js';
import { showMenu } from '../ctxmenu.js';
import { makeDocFromItem, openMade } from '../docmake.js';
import { memoSource } from '../memoctx.js';
import { dueText } from '../memodue.js';
import { undoToast, movedToast, finishedText } from '../undo.js';
import { shortDay } from '../eventpop.js';

const kindOf = it => (it.source === 'cool' || it.source === 'cool_sent' ? '쪽지' : it.source === 'edufine' ? '공문' : '자료');
const objOf = it => ({ 쪽지: '쪽지를', 공문: '공문을', 자료: '자료를' }[kindOf(it)]);

// reload(): 상태가 바뀐 뒤 그 창을 다시 그림
export const finishItem = guarded(async (it, reload) => {
    const r = await api.patch(`/api/items/${it.id}`, { status: 'done' });
    emit('data-changed');
    await reload();
    undoToast(finishedText(objOf(it), r), r.undo, reload);
});

// 마감 날짜는 서버가 그 자료에서 찾아 붙임 (desk/api/today.py todo_add)
const toTodo = guarded(async (it, reload) => {
    const t = await api.post('/api/todos', { text: it.title || kindOf(it), item_id: it.id, origin: 'item' });
    emit('data-changed');
    await reload();
    movedToast(t, reload);
});

// more(): ⋯ 메뉴에 넣을 줄들 (ctxmenu.js 모양). beforeDoc(): 문서 창을 열기 직전 (이 창을 뒤로)
export function itemActs(it, { reload, beforeDoc = null, more = () => [] }) {
    const kind = kindOf(it);
    const has = (it.todos || []).some(t => !t.done);   // 있으면 '만든 것' 줄에 보임
    return [
        it.status === 'done' ? null : el('button.btn', { type: 'button', disabled: has,
            title: has ? '이미 할 일에 있어요' : `이 ${objOf(it)} 할 일에 넣어요. 마감이 있으면 날짜도 같이 들어가요`,
            onclick: () => toTodo(it, reload) }, has ? '할 일에 있음' : '할 일로'),
        // 선생님 12-08 "메신저에서 메신저 내용으로 이 기능": 새 한글 문서를 열고 AI 가 이 자료 내용으로 쓴 글을 바로 넣음 (docmake.js)
        ['cool', 'cool_sent', 'edufine', 'paste'].includes(it.source) ? el('button.btn', { type: 'button',
            title: `AI 가 이 ${kind === '자료' ? '글' : kind}(와 붙임)을 읽고 회신·보고서·계획서 등을 한글 문서로 써서 열어요`,
            onclick: guarded(() => makeDocFromItem(kind === '쪽지' ? memoSource(it) : { ...memoSource(it), kind: '공문' }, { due: dueText(it), before: beforeDoc })) },
        '📝 문서 만들기') : null,
        it.status === 'done'
            ? el('button.btn', { type: 'button', title: '끝낸 것을 다시 안 끝난 것으로 되돌려요', onclick: guarded(async () => {
                await api.patch(`/api/items/${it.id}`, { status: 'read' });
                emit('data-changed');
                await reload();
            }) }, '↺ 끝냄 풀기')
            : el('button.btn.ok', { type: 'button', title: `이 ${kind}에서 만든 할 일·마감도 같이 끝내요 (알림의 [되돌리기]로 살림)`,
                onclick: () => finishItem(it, reload) }, '✓ 끝냄'),
        el('button.btn.item-more', { type: 'button', title: '더 보기', 'aria-label': '더 보기', 'aria-haspopup': 'menu', onclick: e => {
            const r = e.currentTarget.getBoundingClientRect();
            showMenu(r.left, r.bottom + 4, more());
        } }, '⋯'),
    ];
}

// 이 자료에서 만든 것. events: false 면 할 일만 (공문 창은 바로 아래 일정 칸에 ✓ 가 이미 보임)
export function madeLine(it, { events = true } = {}) {
    const evs = events ? (it.events || []).filter(e => e.picked || it.registered) : [];
    const chips = [
        ...evs.map(e => el('button.made-chip', { type: 'button', title: '달력에 넣은 일정이에요. 누르면 고치는 창이 열려요',
            onclick: guarded(async () => (await import('./calendar.js')).openEventForm({ ...e, item_id: null })) }, `📅 ${shortDay(e.date)} ${e.text}`)),
        ...(it.todos || []).map(t => el(t.done ? 'button.made-chip.done' : 'button.made-chip', { type: 'button', title: `${t.done ? '끝낸 할 일' : '할 일'}이에요. 누르면 브리핑의 할 일 칸으로 가요`,
            onclick: () => showView('today') }, `${t.done ? '✓' : '☐'} 할 일${t.date ? ` ${shortDay(t.date)}` : ''} ${t.text}`)),
        ...(it.docs || []).map(d => el('button.made-chip', { type: 'button', title: `${d.name} — 누르면 문서 창으로 열려요`,
            onclick: guarded(() => openMade(d)) }, `📄 ${d.name}`)),
    ];
    return chips.length ? el('div.made-line', el('span.muted', '만든 것'), chips) : null;
}
