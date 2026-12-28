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
import { openClassroom } from '../lazyviews.js';   // 학사 화면은 처음 열 때 받음 (12-11)
import { mergeAi, arrange, evDue, restWord, liveLessons, whenToDate } from './today-merge.js';
import { card, movable, dropZone, todoBox, finishEvent, hideAi, evPayload, evTitle, aiPayload, dueChip, patchTodo, holdFocus, rerender as redo } from './today-todo.js';
import { dueButton } from './tododue.js';
import { inboxCard } from './today-inbox.js';
import { loadAi, aiBlocks, aiFooter } from './today-ai.js';
import { defineWidget, widgetBoard, boardButton } from './today-widgets.js';
import { lessonStrip, lessonSide, uncheckedLessons, uncheckedList, endedChip, whenSlots } from './today-lessons.js';
import { dayOver, showLeft, leftIsWide, leftBoard, lessonsDone, peekButton } from './today-left.js';
import { openPopover } from '../popover.js';
import { openEventPop } from '../eventpop.js';
import { msgDock } from '../msgdock.js';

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
    if (!parts.length) parts.push(el('span', restWord(lessons)));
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
    const chip = m.over ? dueChip(m.date, m.time) : m.time ? el('span.due.today', m.time) : null;
    const open = ev => { ev.preventDefault(); if (itemId) openItem(itemId); else openCalendar(); };
    return el('li', { className: `must-row${m.over ? ' over' : ''}`, title: from, dataset: m.type === 'todo' ? { todo: m.todo.id } : {} },
        el('input', { type: 'checkbox', 'aria-label': '끝냄', onchange: done,
            title: m.type === 'ai' ? '끝냄 (요약에서 숨김)' : m.type === 'ev' ? '끝냄으로 표시 (달력에도)' : '끝냄으로 표시' }),
        el('span.must-txt', itemId || m.type !== 'todo' ? el('a', { href: '#', onclick: open }, text) : text),
        m.type === 'ai' ? chip : dueButton(m.type === 'ev' ? evDue(m.ev) : m.todo, chip, redo, '날짜'));   // 상자 이름이 '오늘까지'라 오늘 것은 시각만
}

// 두 주 넘게 지난 마감: 말없이 사라지지 않게 한 줄로 접어 둠 (12-28 점검 B18). 체크하면 끝냄
const oldBox = list => (list?.length ? el('details.must-old', el('summary', `두 주 넘게 지난 마감 ${list.length}`),
    el('ul.must-list', list.map(e => mustRow({ type: 'ev', ev: e, over: true, date: e.end_date || e.date, time: e.time })))) : null);

function mustBox(r) {
    if (!r.must.length) return el('div.must-none', '✓ 오늘까지 할 일 없음', oldBox(r.oldOver));
    const over = r.must.filter(m => m.over).length;
    return el('div.must-box',
        el('div.must-head', el('span', '오늘까지 할 일'), el('b.must-n', r.must.length),
            over ? el('span.must-over', `기한 지남 ${over}`) : null, el('span.must-hint', '체크하면 끝')),
        el('ul.must-list', r.must.map(mustRow)), oldBox(r.oldOver));
}

// AI 가 찾은 일정 줄의 날짜 글: 누르면 날짜·이름이 채워진 일정 창 (12-28 업무 잇기 가4). 글을 누르면 지금처럼 그 자료.
export function aiWhen(r, cls, ...face) {
    const last = whenToDate(r.when, todayIso(), true).date;
    return el(`button.day-btn.${cls}`, { type: 'button', title: '눌러서 날짜를 확인하고 넣기', onclick: e => {
        e.preventDefault();
        e.stopPropagation();
        let hid = false;
        const hide = on => api.post('/api/ai/hidden', { key: r.key, hide: on }).then(redo);
        openEventPop(e.currentTarget, { item_id: r.itemIds[0], date: r.date, end_date: last > r.date ? last : '', time: r.time, text: r.text, hide_key: r.key,
            // 날짜를 고쳐 넣거나 자료를 모르는 줄은 arrange() 가 같은 일인지 몰라, AI 줄을 숨겨 두 줄로 안 보이게
            onDone: guarded(async d => { hid = d.kind !== 'todo' && (d.date !== r.date || !r.itemIds.length); if (hid) await hide(true); }),
            onUndo: guarded(async () => { if (hid) await hide(false); }) });
    } }, face);
}

function tlRow(x) {
    const cls = ['tl-row', x.type, x.past && 'past', x.cur && 'cur', x.next && 'next', x.allDay && 'allday'].filter(Boolean).join(' ');
    const at = el('span.tl-at', x.allDay ? '종일' : x.showAt || '');
    if (x.type === 'lesson') {
        const l = x.lesson;
        return el('li', { className: cls, onclick: openTimetable, title: '시간표 열기' }, at, el('span.tl-dot'),
            el('span.tl-body', el('b', `${l.p}교시`), ` ${l.cls || ''} `, el('span.muted', l.subj || ''),
                x.cur && el('span.tag.acc', '지금'), x.next && el('span.tag.acc', '다음'), l.moved && el('span.tag', '교체'),
                l.note && el('span', { className: `tag lesson-note ${l.note.level}`, title: l.note.text }, l.note.level === 'off' ? `수업 없음 · ${l.note.text.slice(0, 14)}` : `시간 확인 · ${l.note.text.slice(0, 14)}`)));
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
        return movable(el('li', { className: cls, title: 'AI 요약이 찾은 일정 (달력에는 아직 없음)' }, aiWhen(x.ai, 'tl-at', at.textContent), el('span.tl-dot'),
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
        rows.push(el('li.tl-fold', { onclick: () => { showPast = !showPast; redraw(); }, title: showPast ? '지난 것 접기' : '지난 것 펼쳐 보기' },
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

function todayCard(s, r, o = {}) {
    const keep = x => (x.type === 'lesson' ? o.lesson : x.type === 'pass' ? o.pass : x.type === 'ai' ? o.ai : o.ev) !== false;
    const rr = { ...r, timeline: r.timeline.filter(keep), allDay: r.allDay.filter(keep) };
    const left = rr.timeline.filter(x => !x.past && x.type !== 'lesson').length + (o.must ? r.must.length : 0);
    const counts = [liveLessons(s.lessons).length && o.lesson !== false ? `수업 ${liveLessons(s.lessons).length}` : '', left ? `남은 일 ${left}` : ''].filter(Boolean).join(' · ');
    const c = s.classroom;
    const names = list => list.map(x => x.name).join(', ');
    const classLine = o.class !== false && c && [c.day && ['오늘 당번', c.day.length ? names(c.day) : '쉬는 날'], c.week && ['주번', names(c.week)],
        c.clean && [`청소(${c.clean.label})`, c.clean.areas.filter(a => a.students.length).map(a => `${a.name} ${names(a.students)}`).join(' · ')]].filter(Boolean);
    return card('오늘', null, counts, el('div',
        o.must ? mustBox(r) : null,
        timelineList(s, rr),
        classLine?.length ? el('div.tl-class', { onclick: () => openClassroom('roles', c.day || c.week ? 'duty' : 'clean'), title: '학급 메뉴에서 열기' },
            classLine.map(([k, v]) => el('span', el('b', k), ' ', v))) : null), 'today-card');
}

// 다가오는 일정 (오늘 칸 아래): 날짜를 굵게 + 내일·모레·D-n
function laterCard(r, o = {}) {
    const rel = d => { const n = Math.round((parseIso(d) - parseIso(todayIso())) / 86400000); return n === 1 ? '내일' : n === 2 ? '모레' : `D-${n}`; };
    const face = (d, t) => [el('b', dayLabel(d, false)), t ? ` ${t}` : '', el('span.up-rel', rel(d))];
    const when = (d, t) => el('span.up-when', face(d, t));
    const rows = r.later.filter(u => o.ai !== false || u.type === 'ev').map(u => u.type === 'ev'
        ? movable(el('li.up-row', when(u.ev.date, u.ev.time),
            el('a', { href: '#', title: u.ev.text, onclick: e => { e.preventDefault(); openEv(u.ev); } }, evTitle(u.ev)),
            u.ev.end_date && u.ev.end_date !== u.ev.date ? el('span.muted', `~${dayLabel(u.ev.end_date, false)}`) : '', catBadge(u.ev.category)), evPayload(u.ev))
        : movable(el('li.up-row', { title: 'AI 요약이 찾은 일정 (달력에는 아직 없음)' }, aiWhen(u.ai, 'up-when', u.ai.date ? face(u.ai.date, u.ai.time) : u.ai.when || '날짜 넣기'),
            el('a', { href: '#', onclick: e => { e.preventDefault(); u.ai.itemIds[0] ? openItem(u.ai.itemIds[0]) : openCalendar(); } }, u.ai.text),
            el('span.tag.ai', 'AI'),
            el('button.ai-x', { title: '요약에서 숨기기', onclick: () => hideAi(u.ai.key) }, '✕')), aiPayload(u.ai)));
    return card('다가오는 일정', rows.length, '7일 안', rows.length ? el('ul.up', rows) : el('p.muted.small', '7일 안에 일정이 없습니다.'), 'later-card');
}

// ---------------------------------------------------------------- 위젯 (12-09 갤럭시 위젯처럼, today-widgets.js)
const O = (k, label, def = true) => ({ k, label, def });
// '지금' 위젯: 좁으면(가로 1~2칸) 시각·지금/다음 수업, 넓히면(3칸 이상) '오늘 수업' 교시 카드 한 줄 (12-09 학사, today-lessons.js)
defineWidget('now', { title: '오늘 수업', hint: '오늘 내 수업·다음 차시, 수업이 끝나면 오늘 남은 것 (좁히면 시각·지금/다음)', min: [1, 1], max: [6, 2], opts: [O('lesson', '지금·다음 수업'), O('date', '날짜')],
    render: ({ r, s }, o, x) => {
        if (x?.w >= 3 && o.lesson !== false && showLeft(r)) return card('오늘 남은 것', null, peekButton(redraw), leftBoard(r, redraw, { openMust: a => mustPop(a, r), openInbox: allInbox }), 'now-card now-wide now-left');
        if (x?.w >= 3 && o.lesson !== false) return card('오늘 수업', null, dayOver(r) ? peekButton(redraw) : lessonSide(r), lessonStrip(r, s, redraw), 'now-card now-wide');
        const d = parseIso(todayIso());
        const L = x => `${x.p}교시 ${x.cls || ''} ${x.subj || ''}`.replace(/\s+/g, ' ').trim();
        const lines = o.lesson === false ? [] : [
            r.curLesson && el('p.wg-now-l', el('span.tag.acc', '지금'), ' ', L(r.curLesson.lesson), r.curLesson.lesson.end ? el('span.muted', ` ~${r.curLesson.lesson.end}`) : ''),
            r.nextLesson && el('p.wg-now-l', el('span.tag', '다음'), ' ', el('b', r.nextLesson.lesson.start || ''), ' ', L(r.nextLesson.lesson)),
            !r.curLesson && !r.nextLesson && el('p.wg-now-l.muted', restWord(s.lessons))];
        return card('지금', null, null, el('div.wg-now', { onclick: openTimetable, title: '시간표 열기' },
            el('div.wg-clock', nowHm(), o.date !== false ? el('small', `${d.getMonth() + 1}월 ${d.getDate()}일 (${WD[d.getDay()]})`) : null), ...lines), 'now-card');
    } });
defineWidget('must', { title: '오늘까지 할 일', hint: '기한이 오늘이거나 지난 것', min: [1, 1], max: [6, 3],
    opts: [O('todo', '내 할 일'), O('ev', '달력의 마감'), O('ai', 'AI 가 찾은 할 일')],
    render: ({ r }, o) => {
        const must = r.must.filter(m => o[m.type] !== false);
        const over = must.filter(m => m.over).length;
        return card('오늘까지 할 일', must.length || null, over ? el('span.must-over', `기한 지남 ${over}`) : '체크하면 끝',
            el('div', must.length ? el('ul.must-list', must.map(mustRow)) : el('div.wg-none', '✓ 오늘까지 할 일 없음'), o.ev !== false ? oldBox(r.oldOver) : null), `must-card${must.length ? ' must-on' : ''}`);
    } });
// 12-09 흐름 검토 규칙 11: 숫자 = 받은 자료(안 읽은 것 + 할 일 남은 것) — 아래 상태 줄·메신저 띠와 같은 셈. 위젯 이름(id)은 저장된 배치 때문에 그대로
defineWidget('unread', { title: '받은 자료 숫자', hint: '안 읽은 것 + 할 일 남은 것 (숫자 칸)', min: [1, 1], max: [2, 2], opts: [O('memo', '쪽지'), O('doc', '공문·파일')],
    render: ({ r }, o) => {
        const u = r.unread || { total: r.inbox.length, memos: null };
        const memos = u.memos ?? r.inbox.filter(x => x.item.source === 'cool').length;
        const n = (o.memo !== false ? memos : 0) + (o.doc !== false ? Math.max(0, u.total - memos) : 0);
        const label = o.memo !== false && o.doc === false ? '쪽지' : o.memo === false ? '공문·파일' : '쪽지·공문';
        const open = () => (o.doc === false ? msgDock.open() : import('./search.js').then(m => m.searchItems()));
        return card('받은 자료', null, null, el('button.wg-num', { type: 'button', onclick: open, title: '눌러서 보기' },
            el('b', String(n)), el('span', label), o.memo !== false && o.doc !== false && u.memos != null ? el('small', `쪽지 ${memos} · 공문·파일 ${u.total - memos}`) : null), 'num-card');
    } });
const allInbox = () => import('./search.js').then(m => m.searchItems());
const mustPop = (a, r) => openPopover(a, { title: '오늘까지 할 일',
    body: r.must.length ? el('ul.must-list.left-must', r.must.map(mustRow)) : el('p.wg-none', '✓ 오늘까지 할 일 없음'), width: 380 });
// 12-21 B5 퇴근 전 '오늘 남은 것' (흐름 검토 5. 퇴근 전): 받은 자료 N · 오늘까지 할 일 N · 체크 안 한 수업 N, 줄마다 그 일을 하는 창.
// 숫자 셈은 다른 위젯과 같음(받은 자료 = '받은 자료 숫자' 위젯·상태 줄, 할 일 = '오늘까지 할 일'). 텔레그램 퇴근 한 통(T3b)도 이 세 줄을 씀
defineWidget('left', { title: '오늘 남은 것', hint: '퇴근 전에: 받은 자료·오늘까지 할 일·체크 안 한 수업', min: [1, 1], max: [3, 2],
    opts: [O('inbox', '받은 자료'), O('must', '오늘까지 할 일'), O('lesson', '체크 안 한 수업')],
    render: ({ r }, o) => {
        if (leftIsWide(r)) return card('오늘 수업', null, null, lessonsDone(r, redraw), 'left-card');
        const row = (label, n, open, why) => el('button.left-row', { type: 'button', className: `left-row${n ? '' : ' zero'}`, title: why,
            onclick: e => { e.stopPropagation(); open(e.currentTarget); } }, el('span', label), el('b', n == null ? '…' : n ? String(n) : '✓'));
        const u = r.unread || { total: r.inbox.length };
        const lessonRow = row('체크 안 한 수업', null, a => openPopover(a, { title: '체크 안 한 수업', body: uncheckedList(r, redraw), width: 360 }), '오늘 끝난 수업 가운데 진도를 체크 안 한 것');
        const rows = [
            o.inbox !== false && row('받은 자료', u.total, allInbox, '안 읽은 것 + 할 일 남은 것'),
            o.must !== false && row('오늘까지 할 일', r.must.length, a => mustPop(a, r), '기한이 오늘이거나 지난 것'),
            o.lesson !== false && lessonRow].filter(Boolean);
        if (o.lesson !== false) whenSlots(() => { const n = uncheckedLessons(r).length; lessonRow.classList.toggle('zero', !n); lessonRow.lastChild.textContent = n ? String(n) : '✓'; });
        return card('오늘 남은 것', null, null, el('div.wg-left', rows), 'left-card');
    } });
defineWidget('class', { title: '우리 반', hint: '결석·지각·챙길 것·당번·청소', min: [1, 1], max: [3, 2], opts: [O('mark', '결석·지각'), O('care', '챙길 것'), O('day', '오늘 당번'), O('week', '주번'), O('clean', '청소'), O('pass', '조퇴·외출')],
    render: ({ s, r }, o) => {
        const c = s.classroom || {};
        const names = list => list.map(x => x.name).join(', ');
        const passes = r.timeline.concat(r.allDay).filter(x => x.type === 'pass');
        const t = s.class_today;   // 결석·지각·챙길 것: 이름과 구분만 (사유는 학급 화면에서, 12-28 가8)
        const mark = early => (t?.marks || []).filter(m => (m.kind === 'early') === early).map(m => `${m.name} ${m.label}`);
        const out = [...passes.map(x => `${x.pass.student_name} ${KIND[x.pass.kind]}`), ...mark(true)];
        const rows = [
            o.mark !== false && t && ['결석·지각', mark(false).join(', ') || '없음'],
            o.care !== false && t?.todo.length && ['챙길 것', t.todo.join(' · ')],
            o.pass !== false && ['조퇴·외출', out.join(', ') || '없음'],
            o.day !== false && c.day && ['당번', c.day.length ? names(c.day) : '쉬는 날'],
            o.week !== false && c.week && ['주번', names(c.week)],
            o.clean !== false && c.clean && ['청소', c.clean.areas.filter(a => a.students.length).map(a => `${a.name} ${names(a.students)}`).join(' · ')],
        ].filter(Boolean);
        return card('우리 반', null, null, el('div.wg-class', { onclick: () => openClassroom(), title: '우리 반 오늘 열기' },
            rows.length ? rows.map(([k, v]) => el('p', el('b', k), ' ', v)) : el('p.muted', '학급 명단을 넣으면 보여요')), 'class-card');
    } });
defineWidget('inbox', { title: '받은 자료 목록', hint: '안 읽은 쪽지·공문·오늘 본 것', min: [1, 2], max: [4, 4],
    opts: [O('memo', '쪽지'), O('doc', '공문·파일'), O('ai', 'AI 한 줄 요약'), O('notes', '읽은 자료의 AI 메모')],
    render: ({ r, s, ai, st }, o) => {
        const pick = x => (x.item.source === 'cool' ? o.memo : o.doc) !== false;
        const moreItems = (r.moreItems || []).filter(it => pick({ item: it }));
        const rr = { ...r, inboxMore: r.inboxMore - ((r.moreItems || []).length - moreItems.length), inbox: r.inbox.filter(pick).map(x => (o.ai === false ? { ...x, line: '', note: null } : x)), moreItems,
            notes: o.notes === false ? [] : r.notes, noteGroups: o.notes === false ? [] : r.noteGroups };
        return inboxCard(rr, s.since_visit, o.notes === false ? null : aiFooter(st, ai, r.hiddenCount));
    } });
defineWidget('today', { title: '오늘', hint: '수업·일정·조퇴 시간순', min: [1, 2], max: [4, 4],
    opts: [O('lesson', '수업'), O('ev', '일정'), O('pass', '조퇴·외출'), O('ai', 'AI 가 찾은 일정'), O('class', '당번·청소 줄', false), O('must', '오늘까지 할 일도 여기에', false)],
    render: ({ s, r }, o) => todayCard(s, r, o) });
defineWidget('todo', { title: '할 일', hint: '내 목록·마감·AI 할 일', min: [1, 2], max: [4, 4],
    opts: [O('mine', '내 목록'), O('soon', '7일 안 마감'), O('ai', 'AI 가 찾은 할 일'), O('done', '오늘 끝낸 것')],
    render: ({ r }, o) => {
        const rr = { ...r, mine: o.mine === false ? [] : r.mine, soon: o.soon === false ? [] : r.soon, checks: o.ai === false ? [] : r.checks,
            todos: o.done === false ? r.todos.filter(t => !t.done) : r.todos };
        return dropZone(card('할 일', rr.mine.length + rr.soon.length || null, '끌어서 순서 · 체크하면 끝', todoBox(rr), 'todo-card'));
    } });
defineWidget('later', { title: '다가오는 일정', hint: '7일 안', min: [1, 1], max: [4, 3], opts: [O('ai', 'AI 가 찾은 일정')],
    render: ({ r }, o) => laterCard(r, o) });

// ---------------------------------------------------------------- 그리기
// 1분마다는 받아 둔 자료(last)로 '지금' 줄만 다시 맞춰 그림(서버에 다시 묻지 않음). 자료가 바뀌었을 때만 새로 받음.
// seq: 늦게 온 앞 요청이 새 그림을 덮지 않게. 위젯 안 굴린 자리는 다시 그려도 그대로(scrollMemo).
let last = null, seq = 0, softNext = false, shown = null;   // shown: 마지막에 그린 화면 (새 자료를 받는 동안 빈 화면 대신)
const redraw = () => { softNext = true; findTab('today')?.rerender(); };   // 자료는 그대로, 모양만 바뀜
const scrollMemo = new Map();   // '위젯 id:칸 번호' → [위, 왼쪽]
const watched = new WeakSet();
function watchScroll(pane) {
    if (watched.has(pane)) return;
    watched.add(pane);
    pane.addEventListener('scroll', e => {
        const t = e.target, w = t.parentElement;
        if (!w?.classList?.contains('wg') || !w.dataset.wg) return;
        scrollMemo.set(`${w.dataset.wg}:${[...w.children].indexOf(t)}`, [t.scrollTop, t.scrollLeft]);
    }, true);
}
function restoreScroll(pane) {
    requestAnimationFrame(() => {   // 줄 높이(fitRows)가 정해진 뒤
        for (const [key, [top, left]] of scrollMemo) {
            const [id, i] = key.split(':');
            const t = pane.querySelector(`.wg[data-wg="${id}"]`)?.children[Number(i)];
            if (t) { t.scrollTop = top; t.scrollLeft = left; }
        }
    });
}

function drawToday(pane, { s, st }) {
    const today = todayIso();
    const ai = st?.enabled ? mergeAi(aiBlocks(st), today, st.finished) : null;
    const todos = s.todos || [];
    const r = arrange(s, todos, ai, st?.hidden || [], nowHm(), today);
    pane.replaceChildren();
    const d = parseIso(today);
    const rerender = redraw;   // 위젯 배치만 바뀜: 받아 둔 자료로
    // 12-21 B5 '방금 끝난 수업 ✓': 수업 끝나고 10분 동안 머리 줄에 칩 하나, 누르면 그 반 진도 체크(되돌리기 있음). 1분마다 다시 그려 저절로 사라짐
    const ended = el('span.ended-slot');
    whenSlots(() => { const c = endedChip(r, redraw); if (c) ended.replaceChildren(c); });
    pane.append(
        // 12-21 P4 B안 큰 제목 머리: 큰 날짜(요일은 흐리게) + 아래 한 줄 요약(지금·다음 수업 · 수집 상태), 오른쪽 끝 단추
        el('div.brief-head',
            el('div.brief-title',
                el('h1', `${d.getMonth() + 1}월 ${d.getDate()}일 `, el('span.brief-wd', `${WD[d.getDay()]}요일`)),
                el('div.brief-sub', nowPill(r, s.lessons), statusChip(s, store.state), ended)),
            el('span.spacer'),
            el('div.row.brief-actions',
                el('button.btn.small', { 'data-hr': '', onclick: () => openForm({ kind: 'early' }) }, icon('passes'), '조퇴증'),   // 담임만 (data-hr)
                el('button.btn.small', { 'data-hr': '', onclick: () => openForm({ kind: 'out' }) }, icon('passes'), '외출증'),
                el('button.btn.small', { onclick: openPaste }, icon('plus'), '붙여넣기'),
                el('button.btn.small', { onclick: collectNow }, icon('refresh'), '지금 수집'),
                boardButton(rerender))),
        widgetBoard({ s, r, st, ai }, rerender));
    shown = [...pane.children];
    restoreScroll(pane);
}

function renderToday(pane) {
    pane.classList.add('brief-pane');
    watchScroll(pane);
    const soft = softNext;
    softNext = false;
    if (soft && last && last.day === todayIso()) return drawToday(pane, last);   // 깜빡임 없이 바로 (받는 중인 새 자료는 그대로 기다림)
    const my = ++seq;
    stale = false;
    if (shown && last?.day === todayIso()) { pane.append(...shown); restoreScroll(pane); }   // 깜빡이지 않게 받는 동안은 앞 화면
    else pane.append(el('p.muted', '불러오는 중…'));
    guarded(async () => {
        const [s, st] = await Promise.all([api.get('/api/today'), loadAi()]);
        // 그사이 더 새로 그렸거나, 다른 메뉴로 갔음 (메뉴 화면들은 이 칸 하나를 함께 써서 그리면 그 화면을 덮음, 12-28)
        if (my !== seq || !pane.isConnected || !findTab('today')) return;
        last = { s, st, day: todayIso() };
        drawToday(pane, last);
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

// 자료가 바뀌면 새로 받아 그림, 1분마다는 받아 둔 자료로 '지금' 줄만 (둘 다 브리핑이 보이고, 선생님이 위젯을 만지는 중이 아닐 때만 —
// 못 그린 것은 stale 로 남겨 다음 기회에)
let stale = false;
const touching = () => document.querySelector('.brief-pop, .wg-pop, .pop-card, body.dragging-todo, body.wg-moving, .wg-sizing');
function refreshToday(soft) {
    if (!soft) stale = true;
    const t = findTab('today');
    const board = document.querySelector('.wg-board');
    if (!t || document.visibilityState !== 'visible' || !board || board.offsetParent === null || touching()) return;
    const a = document.activeElement;
    if (a?.closest?.('.wg-board') && a.matches('input:not([type=checkbox]), textarea, select, [contenteditable=true]')) {   // 단추에 초점만 남은 것은 기다리지 않음 (12-28 점검 B4)
        if (!(a.matches('.todo-add input') && !a.value)) return;   // 쓰는 중이면 기다림
        holdFocus('todo-add');   // 빈 '할 일 쓰기' 칸에 커서만 있으면 그려도 커서는 그대로
    }
    softNext = soft && !stale;
    stale = false;
    t.rerender();
}
on('data-changed', () => refreshToday(false));
on('tab', () => { if (stale) refreshToday(false); });   // 안 보일 때 바뀐 것은 브리핑으로 돌아올 때
setInterval(() => refreshToday(true), 60000);
