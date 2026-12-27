// 공문 창 일정 한 줄 고치기 칸 (12-28 점검 G15: 고치다 다른 공문을 누르거나 창을 닫으면 쓴 것이 말없이 사라졌음).
// [저장] 단추 없이 고치는 대로 저장하고, [완료]로 닫음. [되돌리기]·Esc 는 고치기 전으로.
// 내용이 비었거나 날짜가 틀리면 그동안은 저장하지 않고 까닭을 보여 줌 (일정은 마지막으로 맞던 모양 그대로).
import { api } from '../api.js';
import { el, CATEGORIES } from '../ui.js';
import { emit } from '../shell.js';
import { eventFrom } from '../rowref.js';

const WAIT_MS = 600;
const KEYS = ['date', 'end_date', 'time', 'kind', 'category', 'text'];

// 고친 값이 저장할 만한지: '' 이면 됨, 아니면 까닭
export function whyNot(v) {
    if (!v.date) return '날짜를 넣으면 저장돼요';
    if (v.end_date && v.end_date < v.date) return '끝 날짜가 시작보다 빨라요';
    return v.text ? '' : '내용을 쓰면 저장돼요';
}

// e: 일정(저장될 때마다 값도 바꿔 둠) · onEnd: 다 고친 뒤 다시 그리기
export function eventEditor(e, { onEnd }) {
    const first = Object.fromEntries(KEYS.map(k => [k, e[k] ?? null]));
    let timer = 0, line = Promise.resolve();
    const pick = (value, on, label) => el('option', { value, selected: on }, label);
    const f = {
        date: el('input', { type: 'date', value: e.date }),
        end_date: el('input', { type: 'date', value: e.end_date || '' }),
        time: el('input', { type: 'time', value: e.time || '' }),
        kind: el('select', pick('deadline', e.kind === 'deadline', '마감'), pick('event', e.kind === 'event', '일정')),
        category: el('select', CATEGORIES.map(c => pick(c, c === e.category, c))),
        text: el('input', { type: 'text', value: e.text }),
    };
    const status = el('span.small.muted.evc-saved', { role: 'status' }, '고치는 대로 저장돼요');
    const now = () => ({ date: f.date.value, end_date: f.end_date.value || null, time: f.time.value || null,
        kind: f.kind.value, category: f.category.value, text: f.text.value.trim() });
    const start = now();   // 칸에 처음 보인 값과 견줌 (목록에 없는 분류처럼 칸이 다르게 보이는 값을 안 고쳤는데 바꾸지 않게)
    let saved = start;

    // 바뀐 칸만 차례로 저장. 됐으면 true (되돌리기는 칸의 값 대신 원래 일정 값으로)
    const put = (values, real = values) => (line = line.then(async () => {
        const change = Object.fromEntries(KEYS.filter(k => values[k] !== saved[k]).map(k => [k, real[k]]));
        if (!Object.keys(change).length) return true;
        try {
            await api.patch(`/api/events/${e.id}`, { ...change, from: eventFrom(e) });
        } catch (err) {
            status.textContent = `저장 못 함: ${err.message || err}`;
            return false;
        }
        saved = values;
        Object.assign(e, change);
        status.textContent = '저장했어요';
        emit('data-changed');
        return true;
    }));
    const saveNow = async () => {
        clearTimeout(timer);
        const v = now(), why = whyNot(v);
        if (why) { status.textContent = why; return false; }
        return put(v);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(saveNow, WAIT_MS); };
    for (const x of Object.values(f)) { x.addEventListener('input', later); x.addEventListener('change', later); }
    const done = async () => { if (await saveNow()) onEnd(); };
    const back = async () => { clearTimeout(timer); if (await put(start, first)) onEnd(); };

    const node = el('div.evc-edit', { dataset: { ownEsc: '' }, onkeydown: ev => {
        if (ev.key === 'Escape') { ev.stopPropagation(); back(); }
        if (ev.key === 'Enter' && !ev.isComposing && ev.target === f.text) done();
    } },
        el('label.field', el('span', '날짜'), f.date),
        el('label.field', { title: '기간이면 끝나는 날 (마감은 이 날이 기준)' }, el('span', '끝 날짜 (기간)'), f.end_date),
        el('label.field', el('span', '시각'), f.time),
        el('label.field', el('span', '종류'), f.kind),
        el('label.field', el('span', '분류'), f.category),
        el('label.field.wide', el('span', '내용'), f.text),
        el('div.row',
            el('button.btn.primary.small', { type: 'button', onclick: done }, '완료'),
            el('button.btn.small', { type: 'button', title: '고치기 전으로 (Esc)', onclick: back }, '되돌리기'),
            status));
    setTimeout(() => f.text.focus(), 0);
    return node;
}
