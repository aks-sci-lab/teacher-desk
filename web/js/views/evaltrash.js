// 지운 과목·평가 되돌리기 (2026-12-24): 알림의 [되돌리기]를 놓쳐도 30일 안에는 여기서 다시 꺼냄(desk/evalterm.py 보관함).
// 평가 브리핑·과목별 평가의 위 한 줄에 단추 하나 — 보관함이 비었으면 안 보임
import { api } from '../api.js';
import { el, toast, guarded } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';

const KIND = { subject: '과목', term: '학기에서 뺀 과목', draft: '평가' };

export const restoreTrash = async (id, onDone) => {
    const r = await api.post('/api/evalterm/restore', { id });
    toast(r.note || '되돌렸어요.');
    await onDone?.(r);
};

export function undoToast(msg, id, onDone) {
    toast(msg, 'info', 9000, { action: { label: '되돌리기', onClick: guarded(() => restoreTrash(id, onDone)) } });
}

const open = guarded(async (anchor, onDone) => {
    const { items } = await api.get('/api/evalterm/trash');
    openPopover(anchor, {
        title: '지운 과목·평가', width: 400,
        body: el('div.ed-pop',
            el('p.small.muted', '지운 지 30일이 지나면 저절로 비워져요.'),
            items.length ? el('div.ed-pop-list', items.map(t => el('div.ed-trash-row',
                el('span.ed-trash-l', el('b', t.label || '이름 없음'), el('span.small.muted', `${KIND[t.kind] || ''} · ${t.left}일 남음`)),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => { closePopover(); await restoreTrash(t.id, onDone); }) }, '되돌리기'))))
                : el('p.small', '지운 것이 없어요.')),
    });
});

export function trashButton(n, onDone) {
    return n ? el('button.btn.small.ghost.ed-trash', { type: 'button', title: '지운 과목·평가 되돌리기(30일 보관)',
        onclick: e => open(e.currentTarget, onDone) }, `지운 것 ${n}`) : null;
}
