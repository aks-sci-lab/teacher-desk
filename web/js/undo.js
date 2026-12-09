// 바로 하고 되돌리기 (12-09 흐름 검토 규칙 5): 누르면 바로 되고, 알림 한 줄에 [되돌리기](8초)가 붙음.
// 서버가 준 표(undo)를 /api/undo 로 돌려주면 끝냄·숨기기·지운 할 일이 예전대로 (기록은 DB 에 30일).
import { api } from './api.js';
import { toast, guarded } from './ui.js';
import { emit } from './shell.js';

export function undoToast(message, token, after = null) {
    if (!token) return toast(message, 'ok');
    toast(message, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post('/api/undo', { undo: token });
        emit('data-changed');
        await after?.();
    }) } });
}

// 받은 자료 끝냄 알림 문구: 같이 끝낸 할 일·마감 수를 덧붙임. what 은 조사까지 ('쪽지를', '공문을')
export function finishedText(what, r) {
    const todos = r?.done_todos ?? r?.todos ?? 0, deadlines = r?.done_deadlines ?? r?.deadlines ?? 0;   // PATCH 는 done_ 이 붙음
    const also = [todos ? `할 일 ${todos}개` : '', deadlines ? `마감 ${deadlines}개` : ''].filter(Boolean).join('·');
    return also ? `${what} 끝냈어요 (이어진 ${also}도 같이)` : `${what} 끝냈어요`;
}
