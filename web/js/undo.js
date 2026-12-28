// 바로 하고 되돌리기 (12-09 흐름 검토 규칙 5): 누르면 바로 되고, 알림 한 줄에 [되돌리기](8초)가 붙음.
// 서버가 준 표(undo)를 /api/undo 로 돌려주면 끝냄·숨기기·지운 할 일이 예전대로 (기록은 DB 에 30일).
import { api } from './api.js';
import { toast, guarded, movedText, dayLabel } from './ui.js';
import { emit } from './shell.js';
import { todoUrl } from './rowref.js';

export function undoToast(message, token, after = null, key = '') {
    if (!token) return toast(message, 'ok');
    toast(message, 'info', 8000, { key, action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post('/api/undo', { undo: token });
        emit('data-changed');
        await after?.();
    }) } });
}

// [할 일로] 뒤 알림: 새로 넣은 것이면 [되돌리기](그 할 일을 지움, AI 줄은 원래 칸으로), 이미 있던 것이면 그렇다고만
export function movedToast(t, after = null) {
    if (t?.existed) return toast('이미 할 일에 있어요', 'info');
    toast(movedText(t), 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.del(todoUrl(t));
        emit('data-changed');
        await after?.();
    }) } });
}

// 끝낸 마감의 날짜 ' 12/29(화)·1/7(목)'. 많으면 앞 셋만
const daysText = days => (days?.length ? ` ${days.slice(0, 3).map(d => dayLabel(d, false)).join('·')}${days.length > 3 ? ' …' : ''}` : '');

// 할 일을 체크해 마감·자료가 같이 끝났을 때 (desk/itemdone.py todo_changed)
export function todoDoneText(d) {
    if (d.finished) return `할 일을 다 해서 '${String(d.title || '').slice(0, 24)}'도 끝냈어요${d.deadlines ? ` (마감${daysText(d.days)}도)` : ''}`;
    return `달력의 마감${daysText(d.days)}도 끝냈어요${d.left?.length ? ` — 남은 마감${daysText(d.left)}` : ''}`;
}

// 받은 자료 끝냄 알림 문구: 같이 끝낸 할 일·마감 수를 덧붙임. what 은 조사까지 ('쪽지를', '공문을')
export function finishedText(what, r) {
    const todos = r?.done_todos ?? r?.todos ?? 0, deadlines = r?.done_deadlines ?? r?.deadlines ?? 0;   // PATCH 는 done_ 이 붙음
    const also = [todos ? `할 일 ${todos}개` : '', deadlines ? `마감 ${deadlines}개${daysText(r.done_days ?? r.days)}` : ''].filter(Boolean).join('·');
    return also ? `${what} 끝냈어요 (이어진 ${also}도 같이)` : `${what} 끝냈어요`;
}
