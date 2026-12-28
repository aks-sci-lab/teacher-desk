// 📋 브리핑 정리 규칙 (화면 없이 계산만 — node 시험에서 바로 부름)
// 0.6.113 선생님 "브리핑에 표시되는 정보가 파편화되어 있어": 한 가지 일은 화면의 한 곳에만.
// 0.6.132 선생님 "눈에 잘 들어오고 정보를 놓치지 않게": 오늘까지 해야 하는 것은 출처(달력·AI·내 목록)와 상관없이 모두 오늘 칸 빨간 상자에.
//   오늘 칸   : 오늘까지 할 일(지난·오늘 마감, 오늘 날짜 AI 할 일, 오늘 날짜 내 할 일) + 오늘 수업·일정·조퇴·외출 시간순 + 다가오는 일정
//   할 일 칸  : 내 목록(끌어서 순서) · 7일 안 마감(날짜순) · 날짜 없는 AI 할 일(같은 자료에서 3개 넘게 나오면 한 묶음)
//   받은 자료 : 안 읽은 쪽지·공문 + 그 자료의 AI 한 줄, 읽은 자료의 AI 메모는 자료별로 묶어 접어 둠
// 화면 모듈(today.js)이 이 결과를 그리기만 한다.

// 학사일정·공휴일로 수업이 없는 칸: 지금·다음·남은 수업으로 세지 않음 (12-25 점검 3)
export const isOff = l => l.note?.level === 'off';
export const liveLessons = lessons => (lessons || []).filter(l => !isOff(l));
// 지금도 다음도 없을 때 한 줄
export function restWord(lessons) {
    if (!lessons?.length) return '오늘 수업 없음';
    return liveLessons(lessons).length ? '오늘 수업 끝' : `오늘 수업 없음 · ${lessons[0].note.text.slice(0, 14)}`;
}

// 수업 이름들이 차지하는 가로 폭(글자 크기의 몇 배인지): [한 줄로 쓸 때, 두 줄로 나눌 때] 가운데 가장 긴 것.
// 브리핑 '오늘 수업' 카드의 글자를 이름이 잘리지 않는 가장 큰 크기로 키우는 데 씀 (12-28 선생님 "글자가 너무 작아")
const chWidth = c => (/[\u1100-\uffff]/.test(c) ? .9 : c === ' ' ? .3 : c === '-' ? .5 : .68);
const textWidth = t => [...t].reduce((n, c) => n + chWidth(c), 0);
export function nameWidths(names) {
    const fit = name => {
        const words = name.trim().split(/\s+/);
        const one = textWidth(words.join(' '));
        const two = words.slice(1).map((_, i) => Math.max(textWidth(words.slice(0, i + 1).join(' ')), textWidth(words.slice(i + 1).join(' '))));
        return [one, Math.min(one, ...two)];
    };
    const all = names.map(fit);
    return [0, 1].map(i => Math.round(Math.max(3, ...all.map(x => x[i])) * 100) / 100);
}

export const AI_KINDS = [
    { test: /할\s*일|마감/, cls: 'todo', title: '꼭 할 일' },
    { test: /행사|회의|일정/, cls: 'event', title: '다가오는 행사·회의' },
    { test: /.*/, cls: 'note', title: '알아 둘 내용' },
];

// 요약 글(마크다운 비슷함) → [{cls, title, rows: [{when, text, refs}]}]
export function parseAi(text) {
    const sections = [];
    let cur = null;
    for (const raw of String(text || '').split('\n')) {
        const line = raw.replace(/\*\*/g, '').trim();
        if (!line) continue;
        const head = line.match(/^#{1,4}\s*(.+)/);
        if (head) {
            const kind = AI_KINDS.find(k => k.test.test(head[1]));
            cur = { ...kind, rows: [] };
            sections.push(cur);
            continue;
        }
        if (!cur) continue;   // 맨 앞 인사말 같은 것은 버림
        let body = line.replace(/^[-*•·]\s*/, '');
        if (/^없음\.?$/.test(body)) continue;
        const refs = [];
        body = body.replace(/\[(\d+(?:\s*[,，]\s*\d+)*)\]/g, (_, nums) => { refs.push(...nums.split(/[,，]/).map(Number)); return ''; }).trim();
        // '10/30(금) · 할 일' → 날짜와 내용
        let when = '';
        const m = body.match(/^([^·]{1,24}?)\s+·\s+(.+)$/);
        if (m && /\d|상시|매주|매일|즉시/.test(m[1])) { when = m[1].trim(); body = m[2].trim(); }
        cur.rows.push({ when, text: body.replace(/\s*·\s*$/, ''), refs });
    }
    return sections.filter(s => s.rows.length);
}

// 줄 하나의 이름표 (숨긴 줄 기억용): 칸·날짜·내용, 띄어쓰기는 무시 — 예전 판과 같은 모양이라 숨긴 줄이 그대로 유지됨
export const rowKey = (cls, r) => `${cls}|${r.when}|${r.text}`.replace(/\s+/g, '');

const pad = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };

// '11/04(화) 13:30' → { date: '2026-11-04', time: '13:30' } (반년 넘게 지난 날은 다음 해로 봄)
// due: 할 일·마감이면 '12/7(월)~12/16(수)' 는 끝나는 날로 (전에는 첫날이 지나면 '지남', 12-28 점검 B6)
export function whenToDate(when, today, due = false) {
    const days = [...(when || '').matchAll(/(\d{1,2})\s*[\/.월]\s*(\d{1,2})/g)];
    const last = days.at(-1);
    const m = due && days.length > 1 && when.slice(days[0].index, last.index).includes('~') ? last : days[0];
    if (!m) return { date: null, time: null };
    const t0 = dateOf(today);
    let d = new Date(t0.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    if (d - t0 < -180 * 86400000) d = new Date(t0.getFullYear() + 1, Number(m[1]) - 1, Number(m[2]));
    const t = (when.slice(m.index + m[0].length).match(/(\d{1,2}):(\d{2})/) || []);
    return { date: isoOf(d), time: t[0] ? `${pad(t[1])}:${t[2]}` : null };
}

// 날짜 → '오늘'·'내일'·'D-3'·'지남'
export function ddayOf(iso, today) {
    if (!iso) return null;
    const n = Math.round((dateOf(iso) - dateOf(today)) / 86400000);
    if (n < 0) return { label: '지남', cls: 'past', n };
    if (n === 0) return { label: '오늘', cls: 'soon', n };
    if (n === 1) return { label: '내일', cls: 'soon', n };
    return { label: `D-${n}`, cls: n <= 3 ? 'soon' : '', n };
}

// 전체 요약 + 그 뒤 '새로 들어온 것' 들을 한 벌로: 같은 줄은 하나만, 새 줄에는 fresh(시각)
// blocks: [{ text, ids, fresh }] (새 것 먼저). 줄마다 itemIds(참고 번호 → 자료 번호), date, time, key 를 붙임
// finished: 끝낸 자료의 줄 이름표(서버가 셈, 텔레그램과 같음) — 뺌
export function mergeAi(blocks, today, finished) {
    const out = { todo: [], event: [], note: [] };
    const seen = new Set(finished || []);
    let parsed = 0;
    for (const b of blocks || []) {
        const secs = parseAi(b.text);
        parsed += secs.length;
        for (const s of secs) for (const r of s.rows) {
            const key = rowKey(s.cls, r);
            if (seen.has(key)) continue;
            seen.add(key);
            const ids = b.ids || [];
            const itemIds = r.refs.map(n => ids[n - 1]).filter(id => id != null);
            out[s.cls].push({ ...r, cls: s.cls, key, itemIds, fresh: b.fresh || null, ...whenToDate(r.when, today, s.cls === 'todo') });
        }
    }
    const order = r => r.date || '9999';
    out.todo.sort((a, b) => order(a).localeCompare(order(b)));
    out.event.sort((a, b) => order(a).localeCompare(order(b)));
    out.note.sort((a, b) => !!b.fresh - !!a.fresh);
    return parsed ? out : null;
}

// 글 비교용: 띄어쓰기·괄호 머리([교무부])·문장부호를 빼고 앞 12자
const norm = s => String(s || '').replace(/\[[^\]]*\]/g, '').replace(/[\s·.,()~\-]/g, '').slice(0, 12);

// 12-10 점검 어-1: 같은 날 '겨울방학 계획서 제출'·'겨울방학 생활 계획서 학년부 제출' 은 한 일 — 두 글자 넘는 낱말이 절반 넘게 겹치면 같은 줄
const words = s => new Set(String(s || '').replace(/\[[^\]]*\]/g, '').split(/[\s·.,()~\-/]+/).map(w => w.replace(/(을|를|이|가|은|는|의|에|와|과|로)$/, '')).filter(w => w.length >= 2));
export function alike(a, b) {
    const A = words(a), B = words(b);
    if (!A.size || !B.size) return false;
    let n = 0;
    for (const w of A) if (B.has(w)) n++;
    return n >= 2 && n / Math.min(A.size, B.size) > 0.5;
}

// 같은 자료에서 나온 AI 줄을 자료별로 (처음 나온 차례 그대로). 자료를 모르는 줄은 한 줄씩.
// 묶음 이름은 자료 제목(모르면 첫 줄 글). min 보다 적은 묶음은 화면에서 줄로 풂.
export const GROUP_MIN = 3;
export function groupBySource(rows, titles, min = 1) {
    const out = [], byId = new Map();
    for (const r of rows) {
        const id = r.itemIds[0];
        if (id == null) { out.push({ key: r.key, itemId: null, title: '', rows: [r] }); continue; }
        if (!byId.has(id)) {
            const g = { key: `item:${id}`, itemId: id, title: titles?.get(id) || '', rows: [] };
            byId.set(id, g);
            out.push(g);
        }
        byId.get(id).rows.push(r);
    }
    for (const g of out) if (!g.title && g.rows.length >= min) g.title = g.rows[0].text;
    return out;
}

// 교시 시작 시각을 모를 때 순서만 맞추는 대략값 (1교시 08:40, 한 시간씩)
const guessStart = p => { const m = 8 * 60 + 40 + (p - 1) * 60; return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };

/**
 * 브리핑 세 칸에 들어갈 줄을 정함. 한 일은 한 곳에만.
 * s: /api/today 결과, todos: 꼭 할 일, ai: mergeAi 결과(없으면 null), hidden: 숨긴 AI 줄 key 들,
 * now: 'HH:MM', today: 'YYYY-MM-DD'
 */
export function arrange(s, todos, ai, hidden, now, today) {
    hidden = new Set(hidden || []);
    const openTodos = todos.filter(t => !t.done);
    const todoEv = new Set(openTodos.map(t => t.event_id).filter(Boolean));
    const todoItem = new Set(openTodos.map(t => t.item_id).filter(Boolean));
    // 자료 → 그 할 일의 가장 이른 날. 날짜 없는 할 일은 마감을 가리지 않음 (12-24 검증 B2: 마감이 두 곳에서 다 사라졌음)
    const todoDay = new Map();
    for (const t of openTodos) if (t.item_id && t.date && !(todoDay.get(t.item_id) <= t.date)) todoDay.set(t.item_id, t.date);
    const todoKeys = new Set(todos.map(t => t.hide_key).filter(Boolean));
    const todoText = new Set(openTodos.map(t => `${t.date || ''}|${norm(t.text)}`));
    // 할 일로 옮긴 일정, 같은 자료의 할 일이 이미 있는 마감은 원래 칸에서 뺌
    const keepEv = (evs, deadline) => (evs || []).filter(e => !todoEv.has(e.id)
        && !(deadline && e.item_id && todoDay.get(e.item_id) <= (e.end_date || e.date))
        && !(deadline && todoText.has(`${e.end_date || e.date}|${norm(e.item_title || e.text)}`)));
    const overdue = keepEv(s.overdue, true), dueToday = keepEv(s.due_today, true), weekDl = keepEv(s.week_deadlines, true);
    const todayEv = keepEv(s.today), weekEv = keepEv(s.week_events);
    const allEv = [...overdue, ...dueToday, ...weekDl, ...todayEv, ...weekEv];
    const evItems = new Set(allEv.map(e => e.item_id).filter(Boolean));
    const evText = new Set(allEv.map(e => `${e.end_date || e.date}|${norm(e.item_title || e.text)}`).concat(allEv.map(e => `${e.date}|${norm(e.text)}`)));
    // 12-10 점검 나: 쪽지를 일정에 넣어도 그 쪽지의 AI 할 일은 남김 — 같은 날짜에 같은(비슷한) 내용인 줄만 숨김
    const dated = [...allEv.map(e => ({ date: e.end_date || e.date, text: e.item_title || e.text })), ...allEv.map(e => ({ date: e.date, text: e.text })),
        ...openTodos.map(t => ({ date: t.date, text: t.text }))];
    const evItemDay = new Set(allEv.map(e => `${e.item_id}|${e.date}`));
    const covered = (r, isEvent) => (isEvent && r.itemIds.some(id => evItemDay.has(`${id}|${r.date}`)))
        || (r.date && (evText.has(`${r.date}|${norm(r.text)}`) || todoText.has(`${r.date}|${norm(r.text)}`)
            || dated.some(d => d.date === r.date && alike(d.text, r.text))));
    const live = r => !todoKeys.has(r.key);
    const aiTodo = [], aiEvent = [], notes = [];
    let hiddenCount = 0;
    if (ai) {
        for (const r of ai.todo.filter(live)) {
            if (hidden.has(r.key)) { hiddenCount++; continue; }
            if (!covered(r)) aiTodo.push(r);
        }
        for (const r of ai.event.filter(live)) {
            if (hidden.has(r.key)) { hiddenCount++; continue; }
            if (!covered(r, true)) aiEvent.push(r);
        }
        for (const r of ai.note.filter(live)) {
            if (hidden.has(r.key)) { hiddenCount++; continue; }
            notes.push(r);
        }
    }
    const placed = new Map();   // 자료 번호 → 그 자료의 일이 들어간 칸 이름 (받은 자료에 작게 표시)
    const mark = (id, where) => { if (id && !placed.has(id)) placed.set(id, where); };
    const titles = new Map([...(s.since_visit?.items || []), ...(s.new_items || [])].map(it => [it.id, it.title]));

    // ---- 오늘까지 할 일: 지난·오늘 마감 + 날짜가 오늘(또는 지난) AI 할 일 + 날짜가 오늘(또는 지난) 내 할 일
    const due = d => d && d <= today;
    const myDue = openTodos.filter(t => due(t.date));
    const must = [...overdue.map(e => ({ type: 'ev', ev: e, over: true, date: e.end_date || e.date, time: e.time })),
        ...dueToday.map(e => ({ type: 'ev', ev: e, over: false, date: e.end_date || e.date, time: e.time })),
        ...aiTodo.filter(r => due(r.date)).map(r => ({ type: 'ai', ai: r, over: r.date < today, date: r.date, time: r.time })),
        ...myDue.map(t => ({ type: 'todo', todo: t, over: t.date < today, date: t.date, time: t.time }))]
        .sort((a, b) => (b.over - a.over) || a.date.localeCompare(b.date) || (a.time || '99').localeCompare(b.time || '99'));
    must.forEach(m => (m.type === 'ev' ? [m.ev.item_id] : m.type === 'ai' ? m.ai.itemIds : [m.todo.item_id]).forEach(id => mark(id, '오늘')));

    // ---- 오늘 시간순
    const timeline = [], allDay = [];
    for (const l of s.lessons || []) {
        const start = l.start || guessStart(l.p);
        const past = l.end ? l.end <= now : start < now;
        const cur = !!(l.start && l.end && l.start <= now && now < l.end);
        timeline.push({ type: 'lesson', at: start, showAt: l.start || '', lesson: l, past: past && !cur, cur: cur && !isOff(l) });
    }
    for (const e of todayEv) {
        mark(e.item_id, '오늘');
        if (e.time && (!e.end_date || e.end_date === e.date)) timeline.push({ type: 'ev', at: e.time, showAt: e.time, ev: e, past: e.time < now });
        else allDay.push({ type: 'ev', ev: e });
    }
    for (const r of aiEvent.filter(r => r.date === today)) {
        r.itemIds.forEach(id => mark(id, '오늘'));
        if (r.time) timeline.push({ type: 'ai', at: r.time, showAt: r.time, ai: r, past: r.time < now });
        else allDay.push({ type: 'ai', ai: r });
    }
    for (const p of s.passes || []) {
        const at = p.time_out || '';
        timeline.push({ type: 'pass', at: at || '00:00', showAt: at, pass: p, past: at && at < now && !(p.kind === 'out' && p.status !== 'returned') });
    }
    timeline.sort((a, b) => a.at.localeCompare(b.at) || (a.type === 'lesson' ? -1 : 1));
    const nextLesson = timeline.find(x => x.type === 'lesson' && !x.past && !x.cur && !isOff(x.lesson) && x.at >= now);
    if (nextLesson) nextLesson.next = true;
    const curLesson = timeline.find(x => x.cur);
    const nowAt = timeline.findIndex(x => x.at >= now);   // 지금 줄을 넣을 자리 (-1: 맨 끝)

    // 12-10 점검 고-12: '7일 안' 칸에는 AI 가 찾은 줄도 7일 안 것만 (서버 일정과 같은 범위)
    const week = isoOf(new Date(dateOf(today).getTime() + 7 * 86400000));
    // ---- 할 일: 내 목록 · 7일 안 마감(날짜순) · 날짜 없는 AI 할 일(같은 자료 3개 넘으면 한 묶음)
    const mine = openTodos.filter(t => !due(t.date));
    mine.forEach(t => mark(t.item_id, '할 일'));
    const soon = [...weekDl.map(e => ({ type: 'ev', ev: e, date: e.end_date || e.date })),
        ...aiTodo.filter(r => r.date && r.date > today && r.date <= week).map(r => ({ type: 'ai', ai: r, date: r.date }))]
        .sort((a, b) => a.date.localeCompare(b.date));
    soon.forEach(u => (u.type === 'ev' ? [u.ev.item_id] : u.ai.itemIds).forEach(id => mark(id, '할 일')));
    const checks = groupBySource(aiTodo.filter(r => !r.date), titles, GROUP_MIN)
        .map(g => (g.rows.length >= GROUP_MIN ? { type: 'group', ...g } : g.rows.map(r => ({ type: 'ai', ai: r, date: null })))).flat();
    aiTodo.filter(r => !r.date).forEach(r => r.itemIds.forEach(id => mark(id, '할 일')));
    const upcoming = [...soon, ...checks.flatMap(c => (c.type === 'group' ? c.rows.map(r => ({ type: 'ai', ai: r, date: null })) : [c]))];

    // ---- 다가오는 일정 (오늘 칸 아래)
    const later = [...weekEv.map(e => ({ type: 'ev', ev: e, date: e.date })),
        ...aiEvent.filter(r => r.date !== today && (!r.date || r.date <= week)).map(r => ({ type: 'ai', ai: r, date: r.date }))]
        .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    later.forEach(u => (u.type === 'ev' ? [u.ev.item_id] : u.ai.itemIds).forEach(id => mark(id, '일정')));

    // ---- 받은 자료: 안 읽은 것 + 그 자료의 AI 한 줄, 나머지 AI 메모는 자료별로 묶음
    const inbox = (s.new_items || []).filter(it => !(todoItem.has(it.id) && openTodos.some(t => t.item_id === it.id && t.origin === 'item')))
        .map(it => {
            const note = notes.find(r => r.itemIds.includes(it.id));
            if (note) note.used = true;
            return { item: it, note: note || null, line: note ? note.text : (it.ai_line || ''), where: placed.get(it.id) || '' };
        });
    const restNotes = notes.filter(r => !r.used);
    const noteGroups = groupBySource(restNotes, titles, 1);

    // 12-09 10개 넘게 안 읽었으면 나머지 수 (14일 안, 그보다 오래된 것은 '오래된 N' 접힘)
    const inboxMore = Math.max(0, (s.recent_unread ?? s.new_total ?? 0) - (s.new_items || []).length);
    // 12-09 흐름 검토 규칙 11: 칸 숫자 = 받은 자료(안 읽은 것 + 할 일 남은 것), 아래 상태 줄·메신저 띠와 같은 셈
    const unread = { total: s.new_total ?? (s.new_items || []).length, memos: s.new_memos ?? null,
        unread: s.inbox?.unread ?? null, todoLeft: s.inbox?.todo_left || 0 };
    const old = { rows: s.old_items || [], total: s.old_total || 0 };
    const seen = s.seen_today || [];
    return { must, oldOver: keepEv(s.old_overdue, true), timeline, allDay, nowAt, curLesson, nextLesson, todos, mine, soon, checks, upcoming, later, inbox, inboxMore, moreItems: s.more_items || [], unread, old, seen,
             notes: restNotes, noteGroups, hiddenCount };
}

// ---- 할 일 날짜 바로 고치기 (12-24, 팝업은 tododue.js) ----
// 오늘·내일·다음 월요일 (오늘이 일요일이면 내일이 월요일이라 두 개만)
export function quickDays(today) {
    const [y, m, d] = today.split('-').map(Number);
    const plus = n => { const x = new Date(Date.UTC(y, m - 1, d + n)); return x.toISOString().slice(0, 10); };
    const out = [['오늘', today], ['내일', plus(1)], ['다음 월요일', plus((8 - new Date(y, m - 1, d).getDay()) % 7 || 7)]];
    return out[2][1] === out[1][1] ? out.slice(0, 2) : out;
}

// 달력의 마감 → 고칠 대상. 여러 날짜에 걸친 일정은 달력에서(끝 날짜까지 봐야 해서) → null
export const evDue = e => (e.end_date && e.end_date !== e.date ? null : { id: e.id, date: e.date, time: e.time, text: e.text, ev: true });
