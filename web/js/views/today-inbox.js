// 📋 브리핑의 '새로 받은 자료' 칸: 안 읽은 쪽지·공문 한 줄씩(+그 자료의 AI 한 줄), 아래에 읽은 자료의 AI 메모
// 0.6.132 선생님 "눈에 잘 들어오고 정보를 놓치지 않게": AI 메모는 자료별로 묶고, 처음엔 접어 두어 칸이 너무 길어지지 않게
//   (펼침은 이 PC 브라우저에 기억). 새로 들어온 메모가 있으면 처음부터 펼침.
import { el, todayIso, dayLabel, srcBadge, SOURCE_NAMES } from '../ui.js';
import { findTab, showView } from '../shell.js';
import { openItem } from './inbox.js';
import { shortWho } from '../msgdock.js';
import { card, movable, hideAi, hideAiRows } from './today-todo.js';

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

function inboxRow(x, i, all) {
    const it = x.item;
    // 12-09 결정 가: 얼굴은 보낸 사람(쿨메신저, 메신저 칸과 같은 두 글자), 없으면 출처 첫 글자. 바로 위 줄과 같은 사람·출처면 얼굴을 뺌
    const who = it.sender || '';
    const prev = all[i - 1]?.item;
    const same = i > 0 && prev.source === it.source && (prev.sender || '') === who;
    const where = x.where ? el('span.where', { title: `이 자료의 일은 '${x.where}' 칸에 있습니다` }, `→ ${x.where}`) : null;
    return movable(el('li', { className: `inb-row${same ? ' same-src' : ''}`, onclick: () => openItem(it.id), dataset: { item: it.id } },
        el('span', { className: `inb-av src-${it.source}${who ? ' who' : ''}`, title: who || SOURCE_NAMES[it.source] || '', 'aria-hidden': 'true' },
            who ? shortWho(who) : (SOURCE_NAMES[it.source] || it.source || '?').slice(0, 1)),
        el('div.inb-top', who ? el('span.src-chip.inb-who', { title: `${SOURCE_NAMES[it.source] || ''} · ${who}` }, who) : srcBadge(it.source),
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
    // 묶음 안 줄에는 ✕ 를 달지 않음(줄마다 ✕ 가 어수선) — 제목 줄의 ✕ 하나로 묶음 통째 숨김
    const line = (n, solo = true) => el('li.inb-note', n.fresh && el('span.fresh-dot', { title: `${n.fresh} 에 새로 들어온 자료` }),
        el('span.note-txt', n.text),
        solo ? el('button.ai-x', { title: '요약에서 숨기기 (알림에서 되돌릴 수 있음)', onclick: e => { e.stopPropagation(); hideAi(n.key); } }, '✕') : null);
    const open = g.itemId ? e => { if (!e.target.closest('button')) openItem(g.itemId); } : null;
    if (g.rows.length === 1) {
        const n = line(g.rows[0]);
        if (open) Object.assign(n, { onclick: open, title: g.title ? `${g.title} (눌러서 자료 열기)` : '자료 열기' });
        n.classList.toggle('link', !!open);
        return n;
    }
    return el('li.note-grp',
        el('div', { className: `note-src${open ? ' link' : ''}`, onclick: open, title: open ? '자료 열기' : '' }, g.title, el('span.sec-n', g.rows.length),
            el('button.ai-x', { title: `이 자료의 메모 ${g.rows.length}줄 모두 숨기기 (알림에서 되돌릴 수 있음)`, onclick: e => { e.stopPropagation(); hideAiRows(g.rows); } }, '✕')),
        el('ul', g.rows.map(n => line(n, false))));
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
    // 12-08 수신함 화면 길을 끊어 지난 쪽지·공문은 찾기로 (예전 [전체 보기 ›] → showView('inbox'))
    const all = el('button.card-more', { type: 'button', title: '지난 쪽지·공문은 찾기(Ctrl+K)의 [받은 자료]에서 찾아요', onclick: () => import('./search.js').then(m => m.searchItems()) }, '지난 자료 찾기 ›');
    // 12-09 브리핑엔 최근 10개만, 수는 안 읽은 것 전체 (예전: 12개 안 읽었는데 10)
    const more = r.inboxMore ? el('button.inb-more', { type: 'button', title: '찾기(Ctrl+K)의 [받은 자료]에서 모두 봐요', onclick: () => import('./search.js').then(m => m.searchItems()) },
        `안 읽은 자료 ${r.inboxMore}개 더 보기 ›`) : null;
    // 12-09 결정 다: 칸 숫자는 안 읽은 쪽지·공문 전체(위 상태 줄 '새 자료' 와 같음), 쪽지는 메신저 띠 숫자와 같아 따로 적음
    const u = r.unread || { total: r.inbox.length + (r.inboxMore || 0), memos: null };
    const split = u.memos != null && u.total > 0 && u.memos !== u.total
        ? el('p.inb-split.muted.small', { title: '쪽지 수는 왼쪽 메신저 띠의 숫자와 같아요' }, `안 읽은 쪽지 ${u.memos} · 공문·파일 ${u.total - u.memos}`) : null;
    return card('새로 받은 자료', u.total, all, el('div', split,
        r.inbox.length ? el('ul.inb', r.inbox.map(inboxRow)) : el('p.muted.small', '안 읽은 쪽지·공문이 없습니다.'),
        more, notes, footer), 'inbox-card');
}
