// 📅 쪽지 글 속 날짜 → 일정 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게")
// - 12-04 결정대로 [일정] 단추는 두지 않고, 글 속 날짜(12/15, 12월 15일(화), 다음 주 수요일 …)에 살짝 밑줄만.
// - 날짜를 누르면 그 자리에 일정 창 하나(web/js/eventpop.js, 12-09 A3): 일정 | 마감 | 할 일, 미리 채운 내용 → [넣기] → 바로 되고 [되돌리기].
// - 넣은 날짜만 ✓ (그 날짜 하나만 달력에 들어가고 다른 날짜는 그대로). 날짜가 없는 쪽지는 아무것도 안 보임.
// - 날짜 찾기는 서버 규칙(desk/memodates.py, 공문 일정 뽑기와 같은 규칙), 넣기는 원래 /api/events.
import { api } from '../api.js';
import { el, clear } from '../ui.js';
import { openEventPop, shortDay } from '../eventpop.js';

const cache = new Map();   // 쪽지마다 한 번만 물어봄

function ask(id) {
    if (!cache.has(id)) cache.set(id, api.post('/api/messenger/dates', { item_id: id }).catch(() => ({ dates: [] })));
    return cache.get(id);
}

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
        chip.title = d.added ? `✓ 일정에 넣었어요 — ${shortDay(d.date)} ${d.text}` : `누르면 일정·할 일로 넣기 — ${shortDay(d.date)}${d.time ? ' ' + d.time : ''} ${d.text}`;
    };
    draw();
    chip.addEventListener('click', e => {
        e.stopPropagation();
        // 12-09 A3: 어디서나 같은 일정 창 (일정 | 마감 | 할 일). 할 일로 넣으면 달력 ✓ 는 붙지 않음
        openEventPop(chip, { ...d, item_id: it.id,
            onDone: r => { if (r.kind !== 'todo') { Object.assign(d, { added: true, event_id: r.id, date: r.date, time: r.time, text: r.text }); draw(); } },
            onUndo: () => { d.added = false; draw(); } });
    });
    return chip;
}
