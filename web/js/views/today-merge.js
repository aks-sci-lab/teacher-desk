// 📋 브리핑 정리 규칙 (화면 없이 계산만 — node 시험에서 바로 부름)
// 0.6.113 선생님 "브리핑에 표시되는 정보가 파편화되어 있어": 한 가지 일은 화면의 한 곳에만.
//   오늘 칸   : 지난·오늘 마감(빨강, 맨 위) + 오늘 수업·일정·조퇴·외출을 시간순 (+ 지금 줄)
//   할 일 칸  : 내 할 일(끌어서 순서) + 7일 안 마감 + AI 가 찾은 할 일 (같은 자료·일정은 하나만)
//   받은 자료 : 안 읽은 쪽지·공문 + 그 자료에 대한 AI 한 줄 + 다가오는 일정
// 화면 모듈(today.js)이 이 결과를 그리기만 한다.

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
export function whenToDate(when, today) {
    const m = (when || '').match(/(\d{1,2})\s*[\/.월]\s*(\d{1,2})/);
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
export function mergeAi(blocks, today) {
    const out = { todo: [], event: [], note: [] };
    const seen = new Set();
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
            out[s.cls].push({ ...r, cls: s.cls, key, itemIds, fresh: b.fresh || null, ...whenToDate(r.when, today) });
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
    const todoKeys = new Set(todos.map(t => t.hide_key).filter(Boolean));
    const todoText = new Set(openTodos.map(t => `${t.date || ''}|${norm(t.text)}`));
    // 할 일로 옮긴 일정, 같은 자료의 할 일이 이미 있는 마감은 원래 칸에서 뺌
    const keepEv = (evs, deadline) => (evs || []).filter(e => !todoEv.has(e.id)
        && !(deadline && e.item_id && todoItem.has(e.item_id))
        && !(deadline && todoText.has(`${e.end_date || e.date}|${norm(e.item_title || e.text)}`)));
    const overdue = keepEv(s.overdue, true), dueToday = keepEv(s.due_today, true), weekDl = keepEv(s.week_deadlines, true);
    const todayEv = keepEv(s.today), weekEv = keepEv(s.week_events);
    const allEv = [...overdue, ...dueToday, ...weekDl, ...todayEv, ...weekEv];
    const evItems = new Set(allEv.map(e => e.item_id).filter(Boolean));
    const evText = new Set(allEv.map(e => `${e.end_date || e.date}|${norm(e.item_title || e.text)}`).concat(allEv.map(e => `${e.date}|${norm(e.text)}`)));
    const covered = r => r.itemIds.some(id => evItems.has(id) || todoItem.has(id))
        || (r.date && (evText.has(`${r.date}|${norm(r.text)}`) || todoText.has(`${r.date}|${norm(r.text)}`)));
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
            if (!covered(r)) aiEvent.push(r);
        }
        for (const r of ai.note.filter(live)) {
            if (hidden.has(r.key)) { hiddenCount++; continue; }
            notes.push(r);
        }
    }
    const placed = new Map();   // 자료 번호 → 그 자료의 일이 들어간 칸 이름 (받은 자료에 작게 표시)
    const mark = (id, where) => { if (id && !placed.has(id)) placed.set(id, where); };

    // ---- 오늘: 꼭 오늘 끝낼 것(지난·오늘 마감) + 시간순
    const must = [...overdue.map(e => ({ type: 'ev', ev: e, over: true })), ...dueToday.map(e => ({ type: 'ev', ev: e }))];
    must.forEach(m => mark(m.ev.item_id, '오늘'));
    const timeline = [], allDay = [];
    for (const l of s.lessons || []) {
        const start = l.start || guessStart(l.p);
        const past = l.end ? l.end <= now : start < now;
        const cur = !!(l.start && l.end && l.start <= now && now < l.end);
        timeline.push({ type: 'lesson', at: start, showAt: l.start || '', lesson: l, past: past && !cur, cur });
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
    const nextLesson = timeline.find(x => x.type === 'lesson' && !x.past && !x.cur && x.at >= now);
    if (nextLesson) nextLesson.next = true;
    const curLesson = timeline.find(x => x.cur);
    const nowAt = timeline.findIndex(x => x.at >= now);   // 지금 줄을 넣을 자리 (-1: 맨 끝)

    // ---- 할 일: 내 목록 + 다가오는 마감 + AI 가 찾은 할 일 (날짜순)
    openTodos.forEach(t => mark(t.item_id, '할 일'));
    const upcoming = [...weekDl.map(e => ({ type: 'ev', ev: e, date: e.end_date || e.date })),
        ...aiTodo.map(r => ({ type: 'ai', ai: r, date: r.date }))]
        .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    upcoming.forEach(u => (u.type === 'ev' ? [u.ev.item_id] : u.ai.itemIds).forEach(id => mark(id, '할 일')));

    // ---- 받은 자료: 안 읽은 것 + 그 자료의 AI 한 줄, 다가오는 일정
    const later = [...weekEv.map(e => ({ type: 'ev', ev: e, date: e.date })),
        ...aiEvent.filter(r => r.date !== today).map(r => ({ type: 'ai', ai: r, date: r.date }))]
        .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    later.forEach(u => (u.type === 'ev' ? [u.ev.item_id] : u.ai.itemIds).forEach(id => mark(id, '일정')));
    const inbox = (s.new_items || []).filter(it => !(todoItem.has(it.id) && openTodos.some(t => t.item_id === it.id && t.origin === 'item')))
        .map(it => {
            const note = notes.find(r => r.itemIds.includes(it.id));
            if (note) note.used = true;
            return { item: it, note: note || null, line: note ? note.text : (it.ai_line || ''), where: placed.get(it.id) || '' };
        });
    const restNotes = notes.filter(r => !r.used);

    return { must, timeline, allDay, nowAt, curLesson, nextLesson, todos, upcoming, later, inbox, notes: restNotes, hiddenCount };
}
