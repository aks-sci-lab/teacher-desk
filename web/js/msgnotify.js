// 🔔 새 쪽지 알림 (0.6.145, 선생님 2026-12-04 "메세지가 오면 팝업으로 표시하는건 어떨까"):
// 수집이 끝날 때(data-changed)마다 받은 쪽지 목록을 보고, 지난번보다 새로 온 안 읽은 쪽지가 있으면 왼쪽 아래에 알림 카드.
// 12-08 사용성 점검 ③(선생님 '묶음 1 작게 바로'): 쪽지마다 카드를 쌓던 것(노트북에서 3장이면 화면 절반)을 폰 알림처럼 한 장으로 묶음.
//   머리 '새 쪽지 N개 · M명', 보낸 사람마다 한 줄(같은 분은 'N개'), 가장 새 쪽지는 펼쳐서 [↩ 확인했습니다]·[↩ 답장]·[→ 할 일로],
//   아래 [모두 읽음]·[💬 메신저에서 보기]. [↩ 확인했습니다]는 답장 칸에 채우기만 하고 보내기는 선생님이 Enter(쿨메신저는 보낸 뒤 못 거둠).
// 카드는 15초 뒤 사라짐(마우스를 올리면 기다림). 메신저를 보고 있을 때는 카드 없이 목록만 바뀜. 처음 켤 때는 기준만 잡고 알리지 않음.
import { api } from './api.js';
import { el, clear, guarded, whenLabel } from './ui.js';
import { icon } from './icons.js';
import { on, emit } from './shell.js';
import { movedToast } from './undo.js';
import { msgDock } from './msgdock.js';
import { pickFresh, unreadMarks } from './memo-new.js';
import { fillReply } from './views/msgcompose.js';
import { showMemo, messengerOnScreen } from './lazyviews.js';   // 메신저 화면은 처음 열 때 받음 (12-11)

const SHOW_MS = 15000;
const MAX_ROWS = 4;          // 보낸 사람 줄은 넷까지, 나머지는 '그 밖에 N명'
const QUICK = '확인했습니다.';
const box = el('div#mnotify', { 'aria-live': 'polite', 'aria-label': '새 쪽지 알림' });
document.body.append(box);
let seen = null;
let pending = [];            // 지금 알림 카드에 있는 새 쪽지 (새것부터)
let timer = 0;

function close() { clearTimeout(timer); pending = []; clear(box); }
function arm() { clearTimeout(timer); timer = setTimeout(close, SHOW_MS); }
const preview = m => (m.ai_line || m.preview || '').replace(/\(첨부 파일:[^)]*\)?/g, '📎');

function openMemo(m, opts = {}) { close(); guarded(showMemo)(m, opts); }
function quickReply(m) {
    close();
    guarded(async () => { await showMemo(m, { reply: true }); fillReply(QUICK); })();
}
const toTodo = guarded(async m => {
    const t = await api.post('/api/todos', { text: m.title || '쪽지', item_id: m.id, origin: 'item' });
    movedToast(t);
    emit('data-changed');
});
const markAll = guarded(async () => {
    const ids = pending.map(m => m.id);
    close();
    if (ids.length) await api.post('/api/items/mark-read', { ids });
    emit('data-changed');
});

function render() {
    const groups = unreadMarks(pending);
    if (!groups.length) return close();
    const first = groups[0];
    const btn = (label, onclick, cls = '') => el(`button.btn.small${cls}`, { type: 'button', onclick: e => { e.stopPropagation(); onclick(); } },
        ...(Array.isArray(label) ? label : [label]));
    const row = g => el('div.mn-row', {
        role: 'button', tabIndex: 0, title: '누르면 이 쪽지를 엽니다',
        onclick: () => openMemo(g.m), onkeydown: e => { if (e.key === 'Enter') openMemo(g.m); } },
        el('strong.mn-who', g.who), g.n > 1 ? el('span.mn-n', `${g.n}개`) : null,
        el('span.mn-rt', g.title || '(제목 없음)'), el('span.mn-at', whenLabel(g.m.received_at)));
    const people = groups.length;
    const top = el('div.mn-top', el('span.mn-ico', icon('messenger')),
        el('strong', `새 쪽지 ${pending.length}개`), people > 1 ? el('span.mn-sub', ` · ${people}명`) : null,
        el('button.icon-btn.mn-x', { type: 'button', title: '알림 닫기 (쪽지는 그대로 안 읽음)', 'aria-label': '알림 닫기', onclick: close }, '✕'));
    const lead = el('div.mn-lead', {
        role: 'button', tabIndex: 0, title: '누르면 이 쪽지를 엽니다',
        onclick: e => { if (!e.target.closest('button')) openMemo(first.m); } },
        el('div.mn-row0', el('strong.mn-who', first.who), first.n > 1 ? el('span.mn-n', `${first.n}개`) : null,
            el('span.mn-at', whenLabel(first.m.received_at))),
        el('div.mn-title', first.title || '(제목 없음)'),
        preview(first.m) ? el('div.mn-line', preview(first.m)) : null,
        el('div.mn-acts',
            first.m.who?.name ? btn('↩ 확인했습니다', () => quickReply(first.m), '.mn-quick') : null,
            first.m.who?.name ? btn('↩ 답장', () => openMemo(first.m, { reply: true })) : null,
            btn('→ 할 일로', () => { close(); toTodo(first.m); })));
    const rest = groups.slice(1, MAX_ROWS);
    const more = groups.length - 1 - rest.length;
    clear(box, el('div.mn-card.mn-stack', {
        role: 'status', onpointerenter: () => clearTimeout(timer), onpointerleave: arm },
        top, lead, rest.map(row),
        more > 0 ? el('div.mn-more-n', `그 밖에 ${more}명`) : null,
        el('div.mn-foot',
            btn('모두 읽음', markAll),
            btn([icon('messenger'), '메신저에서 보기'], () => { close(); msgDock.open(); }))));
    arm();
}

export function showFresh(fresh) {
    const ids = new Set(pending.map(m => m.id));
    const add = fresh.filter(m => !ids.has(m.id));
    if (!add.length) return;
    pending = [...add, ...pending].sort((a, b) => b.id - a.id);
    render();
}

const check = guarded(async () => {
    const memos = await api.shared('/api/items?source=cool&status=active&memo=1');   // 메신저 칸과 같은 때 부르면 한 번만 받음
    const { fresh, max } = pickFresh(memos, seen);
    seen = max;
    msgDock.setUnread(memos);   // 띠의 숫자·보낸 사람 책갈피 (unread 는 숫자만)
    if (pending.length) {       // 그사이 다른 곳에서 읽은 쪽지는 카드에서 뺌
        const still = new Set(memos.filter(m => m.status === 'new').map(m => m.id));
        const left = pending.filter(m => still.has(m.id));
        if (left.length !== pending.length) { pending = left; if (left.length) render(); else close(); }
    }
    if (fresh.length && !messengerOnScreen()) showFresh(fresh);
});

on('data-changed', check);
setTimeout(check, 2500);   // 켤 때: 기준(가장 큰 쪽지 번호)과 띠의 숫자만
