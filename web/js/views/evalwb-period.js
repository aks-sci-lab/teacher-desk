// 응답 기간 정하기 팝업 (2026-12-21 선생님 "설문 응답 기간을 지정할 수 있도록 해줘").
// 시작(지금 바로 또는 날짜·시각) ~ 마감(날짜·시각, 빠른 단추). 시작이 나중이면 데스크가 예약해 두었다가 그 시각에 엶
// (desk/evalsched.py — 학교 PC 가 켜져 있어야 함). 반이 둘 이상이면 같은 기간으로 열 반을 고름.
import { el, toast, guarded, modal } from '../ui.js';

const pad = n => String(n).padStart(2, '0');
// datetime-local 칸 값(이 PC 시각) ↔ ms
const toLocal = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocal = v => (v ? new Date(v).getTime() : NaN);
const utcMs = utc => (utc ? new Date(`${utc.replace(' ', 'T')}Z`).getTime() : 0);
const WD = '일월화수목금토';
export const when = ms => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]}) ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// 막대에 보일 한 줄: 열림이면 '~ 마감까지', 예약이면 '시작 ~ 마감 예약'
export function periodText(e) {
    if (e.opens_at) return `🗓 예약: ${when(utcMs(e.opens_at))} ~ ${when(utcMs(e.sched_closes_at))}`;
    if (e.status === 'open' && e.closes_at) return `응답 기간 ~ ${when(utcMs(e.closes_at))}까지`;
    return '';
}

const QUICK = [[1, '1시간'], [2, '2시간'], [3, '3시간'], ['day', '오늘 끝까지'], [72, '3일'], [168, '7일']];

// classes: 이 평가의 반들, cur: 지금 반 eval_id, e: 지금 반 요약. run(opensMs|null, closesMs, [eval_id])
export function askPeriod(classes, cur, e, run) {
    const list = classes.length ? classes : [{ eval_id: cur, name: '', current: true }];
    const boxes = list.length > 1 ? list.map(c => el('input', { type: 'checkbox', value: c.eval_id, checked: !!c.current })) : [];
    const all = el('input', { type: 'checkbox', onchange: () => boxes.forEach(b => { b.checked = all.checked; }) });
    const pick = boxes.length ? el('div.wb-picker',
        el('label.wb-pick.all', all, el('span', '모든 반 같은 기간으로')),
        el('div.wb-picks', list.map((c, i) => el('label.wb-pick', boxes[i], el('span', c.name || '이 반'))))) : null;
    const now = Date.now();
    const s0 = utcMs(e?.opens_at);
    const c0 = utcMs(e?.opens_at ? e.sched_closes_at : (e?.status === 'open' ? e.closes_at : ''));
    let later = s0 > now;
    const start = el('input', { type: 'datetime-local', value: toLocal(later ? s0 : now + 3600_000), disabled: !later });
    const end = el('input', { type: 'datetime-local', value: toLocal(c0 > now ? c0 : now + 3600_000) });
    const startMs = () => (later ? fromLocal(start.value) : Date.now());
    const go = el('button.btn.primary', { type: 'button' });
    const hint = el('p.hint');
    const paint = () => {
        nowBtn.setAttribute('aria-pressed', String(!later));
        laterBtn.setAttribute('aria-pressed', String(later));
        start.disabled = !later;
        hint.textContent = later ? '시작 시각이 되면 데스크가 저절로 열어요(학교 PC 가 켜져 있어야 해요). 그 전에는 학생이 못 들어와요.'
            : '마감 시각이 지나면 학생은 더 쓸 수 없어요. 나중에 다시 열거나 기간을 바꿀 수 있어요.';
        go.textContent = later ? '🗓 예약하기' : (e?.status === 'open' ? '기간 바꾸기' : '▶ 지금 열기');
    };
    const nowBtn = el('button.wb-class', { type: 'button', onclick: () => { later = false; paint(); } }, '지금 바로');
    const laterBtn = el('button.wb-class', { type: 'button', onclick: () => { later = true; paint(); start.focus(); } }, '날짜·시각 정하기');
    const quick = el('div.wb-picks', QUICK.map(([h, label]) => el('button.wb-class', { type: 'button', onclick: () => {
        const s = startMs() || Date.now();
        if (h === 'day') { const d = new Date(s); d.setHours(23, 59, 0, 0); end.value = toLocal(d.getTime()); } else end.value = toLocal(s + h * 3600_000);
    } }, label)));
    go.addEventListener('click', guarded(async () => {
        const ids = boxes.length ? boxes.filter(b => b.checked).map(b => b.value) : [cur];
        const s = startMs();
        const c = fromLocal(end.value);
        if (!ids.length) { toast('반을 하나 이상 골라 주세요.'); return; }
        if (later && !(s > Date.now())) { toast('시작 날짜·시각을 지금보다 뒤로 정해 주세요.'); start.focus(); return; }
        if (!(c > s + 5 * 60_000)) { toast('마감은 시작보다 5분 넘게 뒤여야 해요.'); end.focus(); return; }
        m.close();
        await run(later ? s : null, c, ids);
    }));
    paint();
    const m = modal({ title: '응답 기간', wide: !!pick, body: el('div.wb-form',
        pick ? el('p.small', '같은 기간으로 열 반을 고르세요.') : null,
        pick,
        el('div.wb-period',
            el('b', '시작'), el('div.wb-picks', nowBtn, laterBtn, start),
            el('b', '마감'), el('div', el('div.wb-picks', end), quick)),
        hint,
        el('div.wb-foot', el('span.grow'), go)) });
}
