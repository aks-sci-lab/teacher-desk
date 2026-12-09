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

// 12-09 흐름 검토 A1 (공문 카 답): 오늘 연 자료는 '오늘 본 것 N', 14일 넘게 안 읽은 것은 '오래된 N' 으로 접어 둠 (화면을 연 동안만 펼침 기억)
const folds = { old: false, seen: false };
function foldBox(key, label, rows, total, hint) {
    if (!total) return null;
    const open = folds[key];
    const row = it => el('li.inb-note.link', { onclick: () => openItem(it.id), title: `${it.title} (눌러서 열기)` },
        el('span.note-txt', it.title),
        it.status === 'done' ? el('span.sec-hint', { title: '끝냄' }, '✓ 끝냄') : null,
        el('span.sec-hint', shortAt(it.received_at)));
    return el('div.inb-notes',
        el('button.notes-toggle', { type: 'button', onclick: () => { folds[key] = !open; findTab('today')?.rerender(); }, title: open ? '접기' : '펼쳐 보기' },
            el('span.grp-caret', open ? '▾' : '▸'), el('b', label), el('span.sec-n', total), el('span.sec-hint', hint)),
        open ? el('ul', rows.map(row), total > rows.length ? el('li.inb-note.muted', `… ${total - rows.length}개 더 (찾기에서)`) : null) : null);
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
    // 12-09 흐름 검토 규칙 11: 칸 숫자 = 받은 자료(안 읽은 것 + 할 일이 남은 것). 아래 상태 줄·메신저 띠(쪽지만)와 같은 셈.
    // 할 일이 남은 자료는 '할 일' 칸에 [받은 자료] 칩을 달고 보이므로 여기 줄로는 안 나옴 → 숫자가 줄 수보다 큰 까닭을 한 줄로
    const u = r.unread || { total: r.inbox.length + (r.inboxMore || 0), memos: null };
    const memoSplit = u.memos != null ? `쪽지 ${u.memos} · 공문·파일 ${u.total - u.memos}` : '';
    const split = u.todoLeft > 0
        ? el('p.inb-split.muted.small', { title: `할 일이 남은 자료는 '할 일' 칸에 있어요${memoSplit ? ` · ${memoSplit}` : ''}` }, `안 읽은 ${u.unread ?? u.total - u.todoLeft} · 할 일 남은 ${u.todoLeft}`)
        : u.memos != null && u.total > 0 && u.memos !== u.total
            ? el('p.inb-split.muted.small', { title: '쪽지 수는 왼쪽 메신저 띠의 숫자와 같아요' }, memoSplit) : null;
    const old = r.old || { rows: [], total: 0 };
    return card('받은 자료', u.total, all, el('div', split,
        r.inbox.length ? el('ul.inb', r.inbox.map(inboxRow)) : el('p.muted.small', '새로 안 읽은 쪽지·공문이 없습니다.'),
        more,
        foldBox('old', '오래된 것', old.rows, old.total, '14일 넘게 안 읽음'),
        foldBox('seen', '오늘 본 것', r.seen || [], (r.seen || []).length, '오늘 연 자료'),
        notes, footer), 'inbox-card');
}
