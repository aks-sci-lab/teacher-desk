// 📋 브리핑 (0.6.113 세 칸으로 다시 짬, 선생님 "브리핑에 표시되는 정보가 파편화되어 있어"):
//   오늘(오늘까지 할 일 + 수업·일정·조퇴·외출 시간순, 아래에 다가오는 일정) | 할 일(내 목록 · 7일 안 마감 · AI 가 찾은 할 일) | 받은 자료(+AI 한 줄)
// 0.6.132 "눈에 잘 들어오고 정보를 놓치지 않게": 오늘까지 할 일은 모두 빨간 상자 하나에, 지난 수업은 한 줄로 접고,
//   같은 공문에서 나온 AI 줄은 한 묶음, 칸 안은 작은 제목(내 목록·마감·확인할 것)으로 나눔.
// 한 가지 일은 한 칸에만 — 어느 칸에 둘지는 today-merge.js 의 arrange() 가 정함.
import { api } from '../api.js';
import { el, guarded, todayIso, nowHm, dayLabel, parseIso, catBadge, modal, whenLabel } from '../ui.js';
import { registerView, openTab, findTab, on } from '../shell.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { openItem, openPaste, collectNow } from './inbox.js';
import { openForm, openPass } from './passes.js';
import { openCalendar } from './calendar.js';
import { openTimetable } from './timetable.js';
import { openClassroom } from './classroom.js';
import { mergeAi, arrange } from './today-merge.js';
import { card, movable, dropZone, todoBox, finishEvent, hideAi, evPayload, evTitle, aiPayload, dueChip, patchTodo } from './today-todo.js';
import { inboxCard } from './today-inbox.js';
import { loadAi, aiBlocks, aiFooter } from './today-ai.js';

const WD = ['일', '월', '화', '수', '목', '금', '토'];
const KIND = { early: '조퇴', out: '외출' };
const CAT_KEY = { '제출·마감': 'deadline', '회의': 'meeting', '연수': 'training', '행사': 'event', '수업·평가': 'class', '학사': 'school' };

function openEv(e) {
    if (e.item_id) openItem(e.item_id);
    else openCalendar();
}

// 자동 수집 상태: 머리 줄에 한 줄 요약 (연결 안 된 것이 있으면 빨갛게), 누르면 자세히
function statusChip(s, st) {
    const S = store.settings;
    // 빨간 경고는 '설정했는데 실제로 실패한 것'만. 안 쓰는 것(미설정·연결 전)은 차분하게 '사용 안 함' 으로 둠 (0.5.68)
    let runErrors = [];
    try { runErrors = JSON.parse(s.last_run?.stats || '{}').errors || []; } catch (e) { /* 모양이 다르면 없는 것으로 */ }
    const tgError = /^오류/.test(st?.telegram.status || '');
    const warn = tgError || !!s.last_run?.error || runErrors.length > 0;
    const last = s.last_run ? s.last_run.finished_at.slice(11, 16) : '아직 없음';
    const coolOn = !!(S.coolmessenger_path || S.coolmessenger_name);
    const tgText = st?.telegram.linked ? '연결됨' : tgError ? st.telegram.status : S.telegram_token_set ? '연결 대기 (설정에서 연결 코드 보내기)' : '사용 안 함';
    const problem = [...(s.last_run?.error ? [s.last_run.error] : []), ...runErrors];
    const detail = () => modal({ title: '자동 수집 상태', body: el('div',
        el('dl.kvs',
            el('dt', '마지막'), el('dd', s.last_run ? whenLabel(s.last_run.finished_at) : '아직 없음'),
            el('dt', '다음'), el('dd', `${st?.next_collect || '-'} (${(S.collect_times || []).join(' · ') || '예약 없음'})`),
            el('dt', '쿨메신저'), el('dd', coolOn ? '연결' : '사용 안 함'),
            el('dt', '에듀파인'), el('dd', S.edufine_folder ? '폴더 지정됨' : '사용 안 함'),
            el('dt', '텔레그램'), el('dd', tgText)),
        problem.length ? el('div', el('h3', { style: 'margin: 12px 0 4px; color: var(--danger)' }, '마지막 수집에서 문제가 있었습니다'),
            el('ul.small', problem.slice(0, 8).map(t => el('li', String(t))))) : null) });
    return el(`button.btn.small.status-chip${warn ? '.warn' : ''}`,
        { title: warn ? '문제가 있습니다. 눌러서 자세히 보기' : '자동 수집 상태 자세히 보기', onclick: detail },
        el('span', { className: `dot${warn ? ' bad' : ''}` }), `${s.last_run ? `${last} 수집` : '아직 수집 안 함'} · 다음 ${st?.next_collect || '-'}`);
}

// 머리의 '지금 · 다음' 한 줄 (수업 기준)
function nowPill(r, lessons) {
    if (lessons == null) return null;
    const L = l => `${l.p}교시 ${l.cls || ''} ${l.subj || ''}`.replace(/\s+/g, ' ').trim();
    const parts = [];
    if (r.curLesson) parts.push(el('span', '지금 ', el('b', L(r.curLesson.lesson)), r.curLesson.lesson.end ? ` (~${r.curLesson.lesson.end})` : ''));
    if (r.nextLesson) parts.push(el('span', '다음 ', el('b', `${r.nextLesson.lesson.start || ''} ${L(r.nextLesson.lesson)}`.trim())));
    if (!parts.length) parts.push(el('span', lessons.length ? '오늘 수업 끝' : '오늘 수업 없음'));
    return el('button.now-pill', { title: '시간표 열기', onclick: openTimetable },
        parts.flatMap((p, i) => (i ? [el('span.muted', ' · '), p] : [p])));
}

// ---------------------------------------------------------------- 오늘 칸
let showPast = false;   // 지난 수업·일정 펼침 (다시 그려도 유지)

// 오늘까지 할 일 한 줄: 체크 · 글 · (오른쪽) 지남/오늘 시각. 달력 마감·AI 할 일·내 할 일이 같은 모양
function mustRow(m) {
    const done = { ev: () => finishEvent(m.ev), ai: () => hideAi(m.ai.key), todo: () => patchTodo(m.todo, { done: true }) }[m.type];
    const text = m.type === 'ev' ? evTitle(m.ev) : m.type === 'ai' ? m.ai.text : m.todo.text;
    const itemId = m.type === 'ev' ? m.ev.item_id : m.type === 'ai' ? m.ai.itemIds[0] : m.todo.item_id;
    const from = { ev: '달력의 마감', ai: 'AI 가 받은 자료에서 찾은 할 일', todo: '내 할 일' }[m.type];
    const open = ev => { ev.preventDefault(); if (itemId) openItem(itemId); else openCalendar(); };
    return el('li', { className: `must-row${m.over ? ' over' : ''}`, title: from },
        el('input', { type: 'checkbox', 'aria-label': '끝냄', onchange: done,
            title: m.type === 'ai' ? '끝냄 (요약에서 숨김)' : m.type === 'ev' ? '끝냄으로 표시 (달력에도)' : '끝냄으로 표시' }),
        el('span.must-txt', itemId || m.type !== 'todo' ? el('a', { href: '#', onclick: open }, text) : text),
        m.over ? dueChip(m.date, m.time) : m.time ? el('span.due.today', m.time) : null);   // 상자 이름이 '오늘까지'라 오늘 것은 시각만
}

function mustBox(r) {
    if (!r.must.length) return el('div.must-none', '✓ 오늘까지 할 일 없음');
    const over = r.must.filter(m => m.over).length;
    return el('div.must-box',
        el('div.must-head', el('span', '오늘까지 할 일'), el('b.must-n', r.must.length),
            over ? el('span.must-over', `기한 지남 ${over}`) : null, el('span.must-hint', '체크하면 끝')),
        el('ul.must-list', r.must.map(mustRow)));
}

function tlRow(x) {
    const cls = ['tl-row', x.type, x.past && 'past', x.cur && 'cur', x.next && 'next', x.allDay && 'allday'].filter(Boolean).join(' ');
    const at = el('span.tl-at', x.allDay ? '종일' : x.showAt || '');
    if (x.type === 'lesson') {
        const l = x.lesson;
        return el('li', { className: cls, onclick: openTimetable, title: '시간표 열기' }, at, el('span.tl-dot'),
            el('span.tl-body', el('b', `${l.p}교시`), ` ${l.cls || ''} `, el('span.muted', l.subj || ''),
                x.cur && el('span.tag.acc', '지금'), x.next && el('span.tag.acc', '다음'), l.moved && el('span.tag', '교체'),
                l.note && el('span', { className: `tag lesson-note ${l.note.level}`, title: l.note.text }, l.note.level === 'off' ? `수업 없음 · ${l.note.text.slice(0, 14)}` : `확인 · ${l.note.text.slice(0, 14)}`)));
    }
    if (x.type === 'pass') {
        const p = x.pass;
        return el('li', { className: cls, onclick: () => openPass(p), title: '증 열기' }, at, el('span.tl-dot'),
            el('span.tl-body', `${p.student_number != null ? p.student_number + '번 ' : ''}${p.student_name}`,
                el('span', { className: `tag ${p.kind}` }, KIND[p.kind] + (p.time_return ? ` ~${p.time_return}` : '')),
                p.kind === 'out' && el('span.tag', p.status === 'returned' ? '복귀함' : '복귀 전')));
    }
    if (x.type === 'ai') {
        const r = x.ai;
        return movable(el('li', { className: cls, title: 'AI 요약이 찾은 일정 (달력에는 아직 없음)' }, at, el('span.tl-dot'),
            el('span.tl-body', el('a', { href: '#', onclick: e => { e.preventDefault(); r.itemIds[0] ? openItem(r.itemIds[0]) : openCalendar(); } }, r.text),
                el('span.tag.ai', 'AI'))), aiPayload(r));
    }
    const e = x.ev;
    return movable(el('li', { className: `${cls} ev ev-${CAT_KEY[e.category] || 'etc'}` }, at, el('span.tl-dot'),
        el('span.tl-body', el('a', { href: '#', title: e.text, onclick: ev => { ev.preventDefault(); openEv(e); } }, evTitle(e)),
            e.end_date && e.end_date !== e.date ? el('span.muted', ` ~${dayLabel(e.end_date, false)}`) : '', catBadge(e.category))), evPayload(e));
}

// 시간순 목록: 종일 일정을 맨 위에, 지난 것(2개 넘으면)은 한 줄로 접고, 지금 줄 뒤에 남은 것
function timelineList(s, r) {
    const isToday = s.date === todayIso();
    const past = r.timeline.filter(x => x.past);
    const canFold = isToday && past.length >= 2;
    const fold = canFold && !showPast;
    const rows = r.allDay.map(x => tlRow({ ...x, allDay: true }));
    if (canFold) {
        const names = past.map(x => (x.type === 'lesson' ? `${x.lesson.p}교시` : x.type === 'pass' ? x.pass.student_name : x.type === 'ai' ? x.ai.text : evTitle(x.ev)));
        rows.push(el('li.tl-fold', { onclick: () => { showPast = !showPast; findTab('today')?.rerender(); }, title: showPast ? '지난 것 접기' : '지난 것 펼쳐 보기' },
            el('span.tl-at', showPast ? '접기 ▴' : '보기 ▾'), el('span.tl-dot'),
            el('span.tl-body', `지난 수업·일정 ${past.length}개`, !showPast && el('span.muted', ` · ${names.join(' · ')}`))));
    }
    const shown = r.timeline.filter(x => !(fold && x.past));
    const body = shown.map(tlRow);
    if (isToday && r.timeline.length) {
        const now = nowHm();
        const at = shown.findIndex(x => x.at >= now && !x.past);
        body.splice(at < 0 ? body.length : at, 0, el('li.tl-now', el('span', `지금 ${now}`)));
        if (!shown.some(x => !x.past)) body.push(el('li.tl-empty', '오늘 남은 수업·일정 없음'));
    }
    rows.push(...body);
    return rows.length ? el('ul.tl', rows) : el('p.muted.small', '오늘은 수업·일정·조퇴가 없습니다.');
}

function todayCard(s, r) {
    const left = r.timeline.filter(x => !x.past && x.type !== 'lesson').length + r.must.length;
    const counts = [s.lessons?.length ? `수업 ${s.lessons.length}` : '', left ? `남은 일 ${left}` : ''].filter(Boolean).join(' · ');
    const c = s.classroom;
    const names = list => list.map(x => x.name).join(', ');
    const classLine = c && [c.day && ['오늘 당번', c.day.length ? names(c.day) : '쉬는 날'], c.week && ['주번', names(c.week)],
        c.clean && [`청소(${c.clean.label})`, c.clean.areas.filter(a => a.students.length).map(a => `${a.name} ${names(a.students)}`).join(' · ')]].filter(Boolean);
    return card('오늘', null, counts, el('div',
        mustBox(r),
        timelineList(s, r),
        classLine?.length ? el('div.tl-class', { onclick: () => openClassroom('roles', c.day || c.week ? 'duty' : 'clean'), title: '학급 메뉴에서 열기' },
            classLine.map(([k, v]) => el('span', el('b', k), ' ', v))) : null), 'today-card');
}

// 다가오는 일정 (오늘 칸 아래): 날짜를 굵게 + 내일·모레·D-n
function laterCard(r) {
    const rel = d => { const n = Math.round((parseIso(d) - parseIso(todayIso())) / 86400000); return n === 1 ? '내일' : n === 2 ? '모레' : `D-${n}`; };
    const when = (d, t) => el('span.up-when', el('b', dayLabel(d, false)), t ? ` ${t}` : '', el('span.up-rel', rel(d)));
    const rows = r.later.map(u => u.type === 'ev'
        ? movable(el('li.up-row', when(u.ev.date, u.ev.time),
            el('a', { href: '#', title: u.ev.text, onclick: e => { e.preventDefault(); openEv(u.ev); } }, evTitle(u.ev)),
            u.ev.end_date && u.ev.end_date !== u.ev.date ? el('span.muted', `~${dayLabel(u.ev.end_date, false)}`) : '', catBadge(u.ev.category)), evPayload(u.ev))
        : movable(el('li.up-row', { title: 'AI 요약이 찾은 일정 (달력에는 아직 없음)' }, u.ai.date ? when(u.ai.date, u.ai.time) : el('span.up-when', u.ai.when || ''),
            el('a', { href: '#', onclick: e => { e.preventDefault(); u.ai.itemIds[0] ? openItem(u.ai.itemIds[0]) : openCalendar(); } }, u.ai.text),
            el('span.tag.ai', 'AI'),
            el('button.ai-x', { title: '요약에서 숨기기', onclick: () => hideAi(u.ai.key) }, '✕')), aiPayload(u.ai)));
    return card('다가오는 일정', rows.length, '7일 안', rows.length ? el('ul.up', rows) : el('p.muted.small', '7일 안에 일정이 없습니다.'), 'later-card');
}

// ---------------------------------------------------------------- 그리기
function renderToday(pane) {
    pane.append(el('p.muted', '불러오는 중…'));
    guarded(async () => {
        const [s, st] = await Promise.all([api.get('/api/today'), loadAi()]);
        const today = todayIso();
        const ai = st?.enabled ? mergeAi(aiBlocks(st), today) : null;
        const todos = s.todos || [];
        const r = arrange(s, todos, ai, st?.hidden || [], nowHm(), today);
        pane.replaceChildren();
        const d = parseIso(today);
        const openCount = r.mine.length + r.upcoming.length;   // 오늘까지 할 일(오늘 칸)은 빼고 이 칸에 있는 줄 수
        pane.append(
            el('div.brief-head',
                el('h1', `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`),
                nowPill(r, s.lessons),
                el('span.spacer'),
                el('div.row.brief-actions',
                    statusChip(s, store.state),
                    el('button.btn.small', { onclick: () => openForm({ kind: 'early' }) }, icon('passes'), '조퇴증'),
                    el('button.btn.small', { onclick: () => openForm({ kind: 'out' }) }, icon('passes'), '외출증'),
                    el('button.btn.small', { onclick: openPaste }, icon('plus'), '붙여넣기'),
                    el('button.btn.small', { onclick: collectNow }, icon('refresh'), '지금 수집'))),
            el('div.brief3',
                el('div.b3-col', todayCard(s, r), laterCard(r)),
                el('div.b3-col', dropZone(card('할 일', openCount, '끌어서 순서 · 체크하면 끝', todoBox(r), 'todo-card'))),
                el('div.b3-col', inboxCard(r, s.since_visit, aiFooter(st, ai, r.hiddenCount)))));
    })();
}

export function openToday() {
    openTab({ id: 'today', title: '브리핑', menu: true, wide: true, refresh: true, render: renderToday });
}

registerView({
    id: 'today', icon: '📋', label: '브리핑', noSide: true,
    renderSide(body) {
        body.append(el('div.empty', '오른쪽에 오늘의 업무 브리핑이 있습니다.'),
            el('ul.list',
                el('li', { onclick: openToday }, el('span.ttl', '📋 브리핑 새로 고침')),
                el('li', { onclick: openCalendar }, el('span.ttl', '📅 달력 열기')),
                el('li', { onclick: openPaste }, el('span.ttl', '＋ 메시지·공문 붙여넣기'))));
    },
    open: openToday,
});

on('data-changed', () => findTab('today')?.rerender());
// 1분마다 '지금' 줄과 지난 수업을 새로 (브리핑이 보일 때만)
setInterval(() => { const t = findTab('today'); if (t && document.visibilityState === 'visible' && document.querySelector('.brief3') && !document.activeElement?.closest('.brief3') && !document.querySelector('.brief-pop, body.dragging-todo')) t.rerender(); }, 60000);
