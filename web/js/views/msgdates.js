// 📅 쪽지 글 속 날짜 → 일정 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게")
// - 12-04 결정대로 [일정] 단추는 두지 않고, 글 속 날짜(12/15, 12월 15일(화), 다음 주 수요일 …)에 살짝 밑줄만.
// - 날짜를 누르면 그 자리에 작은 창: 제목·날짜·시각이 미리 채워져 있고 [📅 일정에 넣기] 한 번 → 달력에 들어감(화면 안 옮김).
// - 이미 넣은 날짜는 ✓ 로 보이고 다시 넣지 않음. 날짜가 없는 쪽지는 아무것도 안 보임.
// - 날짜 찾기는 서버 규칙(desk/memodates.py, 공문 일정 뽑기와 같은 규칙), 넣기는 원래 /api/events.
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { emit, showView } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';

const cache = new Map();   // 쪽지마다 한 번만 물어봄

function ask(id) {
    if (!cache.has(id)) cache.set(id, api.post('/api/messenger/dates', { item_id: id }).catch(() => ({ dates: [] })));
    return cache.get(id);
}

const day = iso => {
    const d = new Date(`${iso}T00:00`);
    return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
};

// 쪽지 본문 칸: 글을 그대로 보여 주고, 날짜를 찾으면 그 글자만 눌러지는 밑줄로 바꿈
export function datedBody(it, text) {
    const box = el('div.md-body', text);
    if (!it?.id || !['cool', 'cool_sent'].includes(it.source)) return box;
    ask(it.id).then(r => {
        const dates = r?.dates || [];
        if (!dates.length) return;
        // 글에서 날짜 글자 자리를 앞에서부터 찾음 (같은 글자가 여러 번이면 차례대로)
        const marks = [];
        let from = 0;
        for (const d of dates) {
            let at = text.indexOf(d.match, from);
            if (at < 0) at = text.indexOf(d.match);
            if (at < 0 || marks.some(m => at < m.end && at + d.match.length > m.at)) continue;
            marks.push({ at, end: at + d.match.length, d });
            from = at + d.match.length;
        }
        if (!marks.length) return;
        marks.sort((a, b) => a.at - b.at);
        const parts = [];
        let pos = 0;
        for (const m of marks) {
            parts.push(text.slice(pos, m.at), dateChip(it, m.d, text.slice(m.at, m.end)));
            pos = m.end;
        }
        parts.push(text.slice(pos));
        clear(box, ...parts);
    });
    return box;
}

function dateChip(it, d, label) {
    const chip = el('button.md-date', { type: 'button' }, label);
    const draw = () => {
        chip.classList.toggle('added', !!d.added);
        chip.title = d.added ? `✓ 일정에 넣었어요 — ${day(d.date)} ${d.text}` : `누르면 일정에 넣기 — ${day(d.date)}${d.time ? ' ' + d.time : ''} ${d.text}`;
    };
    draw();
    chip.addEventListener('click', e => { e.stopPropagation(); openAdd(chip, it, d, draw); });
    return chip;
}

function openAdd(anchor, it, d, redraw) {
    if (d.added) {
        openPopover(anchor, { title: '📅 이미 넣은 일정이에요', width: 320, body: el('div.fp-body.mdt-body',
            el('p.small', `${day(d.date)}${d.time ? ' ' + d.time : ''} · ${d.text}`),
            el('div.mdt-foot', el('button.btn.small', { type: 'button', onclick: () => { closePopover(); showView('calendar'); } }, '달력에서 보기'))) });
        return;
    }
    const text = el('input.mdt-text', { type: 'text', value: d.text, maxLength: 300, 'aria-label': '일정 내용' });
    const date = el('input', { type: 'date', value: d.date, 'aria-label': '날짜' });
    const time = el('input', { type: 'time', value: d.time || '', 'aria-label': '시각 (없으면 하루 종일)' });
    const end = el('input', { type: 'date', value: d.end_date || '', 'aria-label': '끝 날짜 (여러 날이면)' });
    const kind = el('select', { 'aria-label': '종류' },
        el('option', { value: 'event', selected: d.kind !== 'deadline' }, '일정'),
        el('option', { value: 'deadline', selected: d.kind === 'deadline' }, '마감'));
    const go = el('button.btn.primary', { type: 'button' }, '📅 일정에 넣기');
    go.addEventListener('click', guarded(async () => {
        if (!date.value) throw new Error('날짜를 골라 주세요.');
        if (!text.value.trim()) throw new Error('내용을 적어 주세요.');
        const body = { item_id: it.id, date: date.value, kind: kind.value, text: text.value.trim(),
            category: kind.value === 'deadline' ? '제출·마감' : (d.category === '제출·마감' ? '참고' : d.category || '참고') };
        if (time.value) body.time = time.value;
        if (end.value && end.value > date.value) body.end_date = end.value;
        go.disabled = true;
        const ev = await api.post('/api/events', body);
        Object.assign(d, { added: true, event_id: ev.id, date: ev.date, time: ev.time, text: ev.text });
        redraw();
        closePopover();
        emit('data-changed');
        toast(`📅 ${day(ev.date)}${ev.time ? ' ' + ev.time : ''} ${ev.text} — 일정에 넣었어요`, 'ok', 4000);
    }));
    text.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go.click(); });
    openPopover(anchor, { title: '📅 일정에 넣을까요?', width: 340, body: el('div.fp-body.mdt-body',
        text,
        el('div.mdt-row', el('label.small.muted', '날짜', date), el('label.small.muted', '시각', time)),
        el('div.mdt-row', el('label.small.muted', '끝 날짜', end), el('label.small.muted', '종류', kind)),
        el('div.mdt-foot', go)) });
    setTimeout(() => text.focus(), 0);
}

