// 📋 브리핑의 '새로 받은 자료' 칸: 안 읽은 쪽지·공문 한 줄씩(+그 자료의 AI 한 줄), 아래에 읽은 자료의 AI 메모
// 0.6.132 선생님 "눈에 잘 들어오고 정보를 놓치지 않게": AI 메모는 자료별로 묶고, 처음엔 접어 두어 칸이 너무 길어지지 않게
//   (펼침은 이 PC 브라우저에 기억). 새로 들어온 메모가 있으면 처음부터 펼침.
import { el, todayIso, dayLabel, srcBadge } from '../ui.js';
import { findTab, showView } from '../shell.js';
import { openItem } from './inbox.js';
import { card, movable, hideAi } from './today-todo.js';

const SRC_SHORT = { cool: '쿨', edufine: '공문', paste: '붙임' };
const NOTES_KEY = 'td.brief.notesOpen';
const shortAt = at => (at.slice(0, 10) === todayIso() ? at.slice(11, 16) : dayLabel(at.slice(0, 10)).split(' ')[1] || dayLabel(at.slice(0, 10), false));

function notesOpen(fresh) {
    try {
        const v = localStorage.getItem(NOTES_KEY);
        if (v !== null) return v === '1';
    } catch { /* 저장소를 못 쓰면 기본값 */ }
    return fresh;
}
function setNotesOpen(v) {
    try { localStorage.setItem(NOTES_KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 됨 */ }
    findTab('today')?.rerender();
}

function inboxRow(x) {
    const it = x.item;
    const where = x.where ? el('span.where', { title: `이 자료의 일은 '${x.where}' 칸에 있습니다` }, `→ ${x.where}`) : null;
    return movable(el('li.inb-row', { onclick: () => openItem(it.id), dataset: { item: it.id } },
        el('div.inb-top', el('span', { className: `src src-${it.source}` }, SRC_SHORT[it.source] || srcBadge(it.source).textContent),
            el('span.inb-title', { title: it.title }, it.title),
            el('span.inb-at', shortAt(it.received_at))),
        x.line || where ? el('div.inb-line',
            x.line ? el('span.inb-ai', el('b', 'AI'), ' ', x.line) : el('span'),
            where,
            x.note ? el('button.ai-x', { title: '이 AI 줄 숨기기', onclick: e => { e.stopPropagation(); hideAi(x.note.key); } }, '✕') : null) : null),
        { text: it.title, item_id: it.id, origin: 'item' });
}

// 읽은 자료의 AI 메모: 자료 하나에 메모가 여러 줄이면 자료 제목 아래에 모아서
function noteGroup(g) {
    const line = n => el('li.inb-note', n.fresh && el('span.fresh-dot', { title: `${n.fresh} 에 새로 들어온 자료` }),
        el('span.note-txt', n.text),
        el('button.ai-x', { title: '요약에서 숨기기', onclick: e => { e.stopPropagation(); hideAi(n.key); } }, '✕'));
    const open = g.itemId ? e => { if (!e.target.closest('button')) openItem(g.itemId); } : null;
    if (g.rows.length === 1) {
        const n = line(g.rows[0]);
        if (open) Object.assign(n, { onclick: open, title: g.title ? `${g.title} (눌러서 자료 열기)` : '자료 열기' });
        n.classList.toggle('link', !!open);
        return n;
    }
    return el('li.note-grp',
        el('div', { className: `note-src${open ? ' link' : ''}`, onclick: open, title: open ? '자료 열기' : '' }, g.title, el('span.sec-n', g.rows.length)),
        el('ul', g.rows.map(line)));
}

export function inboxCard(r, sv, footer) {
    const n = r.notes.length;
    const fresh = r.notes.some(x => x.fresh);
    const open = n && notesOpen(fresh);
    const since = sv?.prev_end ? `${dayLabel(sv.prev_end.slice(0, 10)).split(' ')[1] || dayLabel(sv.prev_end.slice(0, 10), false)} ${sv.prev_end.slice(11, 16)} 이후` : '';
    const notes = n ? el('div.inb-notes',
        el('button.notes-toggle', { onclick: () => setNotesOpen(!open), title: open ? '접기' : '펼쳐 보기' },
            el('span.grp-caret', open ? '▾' : '▸'), el('b', '읽은 자료의 AI 메모'), el('span.sec-n', n),
            fresh && el('span.fresh-dot', { title: '새로 들어온 메모가 있음' }),
            since && el('span.sec-hint', `${since} 자료`)),
        open ? el('ul', r.noteGroups.map(noteGroup)) : null) : null;
    // 0.6.146 위쪽 메뉴에서 수신함을 뺐으므로 지난 쪽지·공문 전체 목록은 여기 [전체 보기 ›]로
    const all = el('button.card-more', { type: 'button', title: '지난 쪽지·공문까지 전체 목록 (예전 수신함 화면)', onclick: () => showView('inbox') }, '전체 보기 ›');
    return card('새로 받은 자료', r.inbox.length, all, el('div',
        r.inbox.length ? el('ul.inb', r.inbox.map(inboxRow)) : el('p.muted.small', '안 읽은 쪽지·공문이 없습니다.'),
        notes, footer), 'inbox-card');
}
