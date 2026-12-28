// 📅 일정 창 하나 (2026-12-25 규칙 검토, docs/UI-RULES.md '업무 흐름' 6 '날짜는 어디서나 같은 창')
// 쪽지 글 속 날짜·공문 일정 후보·달력 빈 날짜 어디서 눌러도 이 작은 창 하나: [일정 | 마감 | 할 일] 칩, 내용·날짜·시각, [넣기].
// - 넣으면 바로 되고 아래 알림에 [되돌리기]. 화면은 옮기지 않음.
// - 받은 자료(item_id)에서 넣으면 그 날짜 하나만 달력에 들어가고, 같은 자료의 다른 날짜 후보는 그대로 후보 (서버 events.picked).
// - 후보(candidate: 규칙이 찾아 둔 일정 한 줄)가 있으면 새로 만들지 않고 그 후보를 고쳐서 '넣음'으로 바꿈.
// - '할 일'은 달력 일정을 만들지 않고 날짜가 붙은 할 일 하나 (브리핑 할 일 칸).
//
// openEventPop(누른 것, { item_id, candidate, date, end_date, time, text, kind, category, added, onDone, onUndo })
//   hide_key: 브리핑 AI 줄에서 열었을 때 그 줄 이름표 — 할 일로 넣으면 서버가 그 줄을 숨기고, 할 일을 지우면 다시 보임.
//   kind: 'event' | 'deadline' | 'todo'. added: 이미 달력에 있는 날짜면 ✓ 만 보여 줌.
//   onDone({ kind, id, date, time, text }) 넣은 뒤, onUndo() 되돌린 뒤 (부른 화면이 ✓ 를 다시 그림).
import { api } from './api.js';
import { el, guarded, toast } from './ui.js';
import { emit, showView } from './shell.js';
import { eventUrl, todoUrl } from './rowref.js';
import { openPopover, closePopover } from './popover.js';

const KINDS = [['event', '일정'], ['deadline', '마감'], ['todo', '할 일']];

export const shortDay = iso => {
    const d = new Date(`${iso}T00:00`);
    return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
};
const label = (date, time, text) => `${shortDay(date)}${time ? ' ' + time : ''} ${text}`;

export function openEventPop(anchor, o = {}) {
    if (o.added) return openAdded(anchor, o);
    let kind = KINDS.some(([k]) => k === o.kind) ? o.kind : 'event';
    const text = el('input.evp-text', { type: 'text', value: o.text || '', maxLength: 300, placeholder: '예: 학년 협의회', 'aria-label': '내용' });
    const date = el('input', { type: 'date', value: o.date || '', 'aria-label': '날짜' });
    const time = el('input', { type: 'time', value: o.time || '', 'aria-label': '시각 (없으면 하루 종일)' });
    const end = el('input', { type: 'date', value: o.end_date || '', 'aria-label': '끝 날짜 (여러 날이면)' });
    const endBox = el('label.small.muted', '끝 날짜', end);
    const chips = KINDS.map(([k, name]) => el('button', { type: 'button', role: 'radio', 'data-kind': k,
        onclick: () => { kind = k; draw(); } }, name));
    const go = el('button.btn.primary', { type: 'button' }, '넣기');
    const more = el('button.btn.ghost', { type: 'button', title: '분류까지 고르는 큰 일정 창을 지금 내용으로 열어요', onclick: guarded(async () => {
        const { openEventForm } = await import('./views/calendar.js');   // 달력 화면이 이 파일을 쓰므로 누를 때 받음
        closePopover();
        openEventForm({ date: date.value || o.date, end_date: end.value, time: time.value, kind, text: text.value.trim(),
            category: kind === 'deadline' ? '제출·마감' : '참고' });
    }) }, '자세히');
    const draw = () => {
        for (const c of chips) {
            const on = c.dataset.kind === kind;
            c.classList.toggle('on', on);
            c.setAttribute('aria-checked', on ? 'true' : 'false');
        }
        more.hidden = kind === 'todo';
        endBox.hidden = kind === 'todo';   // 할 일은 하루 (끝 날짜 없음)
    };
    draw();

    go.addEventListener('click', guarded(async () => {
        const t = text.value.trim();
        if (!t) throw new Error('내용을 적어 주세요.');
        if (!date.value && kind !== 'todo') throw new Error('날짜를 골라 주세요.');
        if (date.value && date.value < '2000') throw new Error('날짜의 연도를 네 자리로 적어 주세요. (예: 2026)');
        if (kind !== 'todo' && end.value && end.value < date.value) throw new Error('끝 날짜가 시작 날짜보다 빨라요. 끝 날짜를 고치거나 비워 주세요.');
        go.disabled = true;
        try {
            const done = kind === 'todo' ? await putTodo(o, t, date.value, time.value)
                : await putEvent(o, { kind, text: t, date: date.value, time: time.value || null,
                    end_date: end.value && end.value > date.value ? end.value : null });
            closePopover();
            emit('data-changed');
            o.onDone?.(done.result);
            const r = done.result;
            if (done.existed) return toast(kind === 'todo' ? '이미 할 일에 있어요' : '이미 달력에 있어요', 'info');
            toast(`${kind === 'todo' ? '✅ 할 일에 넣었어요' : '📅 일정에 넣었어요'} — ${r.date ? label(r.date, r.time, r.text) : r.text}`,
                'ok', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
                await done.undo();
                emit('data-changed');
                o.onUndo?.();
                toast('되돌렸어요', 'info', 2500);
            }) } });
        } finally {
            go.disabled = false;
        }
    }));
    text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go.click(); });

    openPopover(anchor, { title: '일정·할 일', width: 340, body: el('div.fp-body.evp-body',
        el('div.seg.evp-kinds', { role: 'radiogroup', 'aria-label': '종류' }, chips),
        text,
        el('div.evp-row', el('label.small.muted', '날짜', date), el('label.small.muted', '시각', time)),
        el('div.evp-row', endBox),
        el('div.evp-foot',
            // 회의·행사 같은 분류까지 고르려면 큰 일정 창으로 (받은 자료에서 넣을 때는 그 자료와 이어 두어야 해서 없음)
            o.item_id == null && more, go)) });
    setTimeout(() => text.focus(), 0);
}

// 일정·마감: 후보가 있으면 그 줄을 고쳐 '넣음'으로, 없으면 새로 (받은 자료에 이어서).
// 지운 번호를 새 일정이 이어받을 수 있어, 화면이 알던 일정(from)을 함께 보내 다르면 서버가 새로 넣거나 그대로 둠 (12-28)
async function putEvent(o, f) {
    const cat = f.kind === 'deadline' ? '제출·마감' : (o.category && o.category !== '제출·마감' ? o.category : '참고');
    const body = { date: f.date, end_date: f.end_date, time: f.time, kind: f.kind, category: cat, text: f.text };
    const c = o.candidate;
    if (c?.id && !c.picked) {
        const before = { date: c.date, end_date: c.end_date || null, time: c.time || null, kind: c.kind, category: c.category || '참고', text: c.text };
        const ev = await api.patch(`/api/events/${c.id}`, { ...body, picked: true, from: { item_id: o.item_id, date: c.date, text: c.text } });
        // 'already': 같은 일정이 이미 있어 새로 넣지 않음. 'made': 후보가 없어져 새로 넣음
        return { result: { kind: f.kind, id: ev.id, date: ev.date, time: ev.time, text: ev.text }, existed: !!ev.already,
            undo: ev.made ? () => dropEvent(ev)
                : () => api.patch(`/api/events/${ev.id}`, { ...before, picked: false, from: { item_id: o.item_id, date: ev.date, text: ev.text } }) };
    }
    if (!body.end_date) delete body.end_date;
    if (!body.time) delete body.time;
    if (o.item_id != null) body.item_id = o.item_id;
    const ev = await api.post('/api/events', body);
    return { result: { kind: f.kind, id: ev.id, date: ev.date, time: ev.time, text: ev.text },
        undo: () => dropEvent(ev) };
}

const dropEvent = ev => api.del(eventUrl(ev));

// 할 일: 날짜(있으면)가 붙은 할 일 하나. 받은 자료에서 만들면 그 자료에 이어 둠 (자료 칩)
async function putTodo(o, text, date, time) {
    const body = { text, origin: 'manual' };
    if (o.hide_key) body.hide_key = o.hide_key;
    if (date) body.date = date;
    if (date && time) body.time = time;
    if (o.item_id != null) body.item_id = o.item_id;
    const t = await api.post('/api/todos', body);
    return { result: { kind: 'todo', id: t.id, date: t.date, time: t.time, text: t.text },
        existed: !!t.existed, undo: () => api.del(todoUrl(t)) };
}

function openAdded(anchor, o) {
    openPopover(anchor, { title: '일정·할 일', width: 320, body: el('div.fp-body.evp-body',
        el('p.evp-added', '✓ 달력에 있어요'),
        el('p.small', label(o.date, o.time, o.text || '')),
        el('div.evp-foot', el('button.btn.small', { type: 'button', onclick: () => { closePopover(); showView('calendar'); } }, '달력에서 보기'))) });
}
