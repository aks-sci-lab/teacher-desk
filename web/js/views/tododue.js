// 브리핑 할 일의 날짜를 그 자리에서 고치기 (12-24 작은 고침): 줄 오른쪽 날짜 표시를 누르면 작은 팝업
// [오늘][내일][다음 월요일] 은 누르면 바로, 다른 날은 날짜·시각을 골라 [바꾸기]. 알림의 [되돌리기] 로 원래 날짜로.
import { api } from '../api.js';
import { el, guarded, toast, dayLabel, todayIso } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { quickDays } from './today-merge.js';
import { eventFrom, todoUrl } from '../rowref.js';

// 달력의 마감(ev: true)은 그 일정을, 내 할 일은 할 일만 고침
const put = (t, date, body) => (t.ev ? api.patch(`/api/events/${t.id}`, { ...body, from: eventFrom({ ...t, date }) }) : api.patch(todoUrl(t), body));
const same = (a, b) => (a || null) === (b || null);
const save = guarded(async (t, date, time, after) => {
    closePopover();
    const old = { date: t.date || null, time: t.time || null };
    if (same(old.date, date) && same(old.time, time)) return;
    const r = await put(t, t.date, { date: date || null, time: time || null });
    const both = r?.event_moved;   // 할 일과 달력의 마감이 같이 바뀜 → 되돌리기도 하나로
    const undo = () => (both ? api.post('/api/undo', { undo: both.undo }) : put(t, date, old));
    toast(date ? `${dayLabel(date, false)}${time ? ` ${time}` : ''} 까지로 바꿨어요${both ? ' (달력의 마감도)' : ''}` : '날짜를 없앴어요', 'info', 6000,
        { action: { label: '되돌리기', onClick: guarded(async () => { await undo(); after(); }) } });
    after();
});

export function openDue(anchor, t, after) {
    const date = el('input', { type: 'date', value: t.date || todayIso(), 'aria-label': '날짜' });
    const time = el('input', { type: 'time', value: t.time || '', 'aria-label': '시각 (없어도 됨)' });
    const go = () => (date.value ? save(t, date.value, time.value, after) : toast('날짜를 골라 주세요', 'error'));
    const onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } };
    openPopover(anchor, { title: '언제까지 할까요?', width: 300, body: el('div.due-pop', { onkeydown: e => e.target.matches('input') && onkeydown(e) },
        el('div.due-quick', quickDays(todayIso()).map(([label, d]) =>
            el('button.btn.small', { type: 'button', title: dayLabel(d, false), 'aria-pressed': String(d === t.date), onclick: () => save(t, d, t.time, after) }, label))),
        el('div.due-pick', date, time),
        t.ev || t.event_id ? el('div.small.muted', t.ev || (t.event_due && t.event_due === t.date) ? '달력의 마감 날짜도 같이 바뀌어요.' : '달력의 일정 날짜는 그대로예요.') : null,
        el('div.due-foot',
            t.date && !t.ev ? el('button.btn.small.ghost', { type: 'button', onclick: () => save(t, null, null, after) }, '날짜 없애기') : el('span'),
            el('button.btn.small.primary', { type: 'button', onclick: go }, '바꾸기'))) });
}

// 날짜 표시(chip)를 누를 수 있는 단추로. 표시가 없으면 흐린 글씨(none)로
export function dueButton(t, chip, after, none = '+ 날짜') {
    if (!t) return chip;
    const b = el('button', { type: 'button', className: `${chip ? chip.className : 'due due-none'} due-btn`, title: '날짜 고치기', 'aria-haspopup': 'dialog',
        onclick: e => { e.stopPropagation(); openDue(b, t, after); } }, chip ? [...chip.childNodes] : none);
    return b;
}
