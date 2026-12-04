// 🔔 새 쪽지 알림 (0.6.142, 선생님 2026-12-04 "메세지가 오면 팝업으로 표시하는건 어떨까"):
// 수집이 끝날 때(data-changed)마다 받은 쪽지 목록을 보고, 지난번보다 새로 온 안 읽은 쪽지가 있으면 왼쪽 아래에 알림 카드.
// [열기] = 왼쪽 💬 칸에서 그 쪽지, [↩ 답장] = 열고 답장 칸에 커서. 카드는 15초 뒤 사라짐(마우스를 올리면 기다림).
// 메신저를 보고 있을 때는 카드 없이 목록만 바뀜. 띠의 숫자(안 읽은 쪽지)는 늘 고침. 처음 켤 때는 기준만 잡고 알리지 않음.
import { api } from './api.js';
import { el, clear, guarded, dayLabel } from './ui.js';
import { on } from './shell.js';
import { msgDock } from './msgdock.js';
import { pickFresh } from './memo-new.js';
import { showMemo, messengerOnScreen } from './views/messenger.js';

const SHOW_MS = 15000;
const MAX_CARDS = 3;
const box = el('div#mnotify', { 'aria-live': 'polite', 'aria-label': '새 쪽지 알림' });
document.body.append(box);
let seen = null;

function card(m) {
    let timer = 0;
    const close = () => { clearTimeout(timer); c.remove(); syncMore(); };
    const arm = () => { clearTimeout(timer); timer = setTimeout(close, SHOW_MS); };
    const open = reply => { close(); guarded(showMemo)(m, { reply }); };
    const who = m.who?.name || '보낸 사람 모름';
    const c = el('div.mn-card', { role: 'status', dataset: { id: m.id },
        onpointerenter: () => clearTimeout(timer), onpointerleave: arm,
        onclick: e => { if (!e.target.closest('button')) open(false); } },
        el('div.mn-top', el('span.mn-ico', '💬'), el('strong.mn-who', who),
            el('span.mn-at', dayLabel(m.received_at.slice(0, 10), false), ' ', m.received_at.slice(11, 16)),
            el('button.icon-btn.mn-x', { type: 'button', title: '알림 닫기', 'aria-label': '알림 닫기', onclick: close }, '✕')),
        el('div.mn-title', m.title || '(제목 없음)'),
        el('div.mn-line', (m.ai_line || m.preview || '').replace(/\(첨부 파일:[^)]*\)?/g, '📎')),
        el('div.mn-acts',
            el('button.btn.small', { type: 'button', onclick: () => open(false) }, '열기'),
            m.who?.name ? el('button.btn.small.primary', { type: 'button', onclick: () => open(true) }, '↩ 답장') : null));
    arm();
    return c;
}

let more = 0;
const moreRow = el('button.mn-more', { type: 'button', onclick: () => { clear(box); more = 0; msgDock.open(); } });
function syncMore() {
    if (more && box.querySelector('.mn-card')) {
        moreRow.textContent = `그 밖에 새 쪽지 ${more}개 — 💬 메신저에서 보기`;
        box.append(moreRow);
    } else { moreRow.remove(); more = 0; }
}

export function showFresh(fresh) {
    const ids = new Set([...box.querySelectorAll('.mn-card')].map(c => Number(c.dataset.id)));
    const add = fresh.filter(m => !ids.has(m.id));
    const room = Math.max(0, MAX_CARDS - ids.size);
    for (const m of add.slice(0, room).reverse()) box.prepend(card(m));
    more += Math.max(0, add.length - room);
    syncMore();
}

const check = guarded(async () => {
    const memos = await api.get('/api/items?source=cool&status=active&memo=1');
    const { fresh, unread, max } = pickFresh(memos, seen);
    seen = max;
    msgDock.setUnread(memos);   // 띠의 숫자·보낸 사람 책갈피 (unread 는 숫자만)
    if (fresh.length && !messengerOnScreen()) showFresh(fresh);
});

on('data-changed', check);
setTimeout(check, 2500);   // 켤 때: 기준(가장 큰 쪽지 번호)과 띠의 숫자만
