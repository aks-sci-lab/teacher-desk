// 앱 점검 (2027-01-02, 선생님 "내가 쓰는 동안 리포트를 통해 검증"): '확인해 주실 것' 창의 첫 칸.
// 평소 쓰시는 동안 남은 기록을 desk/selfreport.py 가 판정한 것을 보여 줌 — 이상한 것만 맨 위, 나머지는 아래에 짧게.
import { el, dayLabel, emptyState } from './ui.js';

const pick = (rep, ...states) => rep.items.filter(i => states.includes(i.state));
const num = (n, kind) => el('span', { className: `ac-num ${kind}` }, String(n));
const days = it => it.days.length > 3 ? `${dayLabel(it.days[0], false)}부터 ${it.days.length}일` : it.days.map(d => dayLabel(d, false)).join(', ');

// 금요일 오후 2시가 지난 뒤 아직 안 열어 보셨으면 아래 줄을 눈에 띄게. seen: 마지막으로 연 시각(ms)
export function lastFriday(now = new Date()) {
    const d = new Date(now);
    d.setHours(14, 0, 0, 0);
    d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
    if (d > now) d.setDate(d.getDate() - 7);
    return d;
}
export const due = (seen, now = new Date()) => (Number(seen) || 0) < lastFriday(now).getTime();

// 아래 줄 글: 보실 것이 있으면 수, 없으면 '모두 잘 됨'(기록이 있고 된 것이 있을 때만)
export function statusText(data) {
    const c = data.counts || {}, rep = data.report;
    const n = (rep?.todo || 0) + (c.urgent || 0) + (c.decisions || 0);
    if (n) return `확인해 주실 것 ${n}`;
    return rep && !rep.off && pick(rep, 'good', 'some', 'again').length ? '앱 점검 · 모두 잘 됨' : '확인해 주실 것 0';
}

export function renderCheck(rep, { answer, retryUpdate }) {
    if (rep.off) return emptyState('사용 기록을 꺼 두셔서 앱이 스스로 확인할 수 없어요', { hint: '설정 › 고급의 사용 기록을 켜면 그때부터 확인해요' });
    if (rep.empty) return emptyState('아직 남은 기록이 없어요', { hint: '평소처럼 쓰시면 여기에 저절로 모여요' });
    const bad = pick(rep, 'bad'), asked = pick(rep, 'asked'), watch = pick(rep, 'watch'), again = pick(rep, 'again');
    const good = pick(rep, 'good'), more = pick(rep, 'some', 'unsure'), none = pick(rep, 'none');
    const line = (it, sub, ...btns) => el('li.ac-row', el('div.ac-main', el('div.ac-title', it.text), el('div.ac-sub', sub)), btns.length ? el('div.ac-btns', btns) : null);
    const sec = (title, list, kind, rows) => list.length ? [el('h3.ac-sec', title, num(list.length, kind)), el('ul.ac-list', rows)] : null;
    const btn = (label, onclick) => el('button.btn.small', { type: 'button', onclick }, label);
    return el('div.ac',
        el('div.ac-when', `${dayLabel(rep.from, false)}부터 오늘까지 쓰신 기록`),
        bad.length
            ? sec('보실 것', bad, 'warn', bad.map(it => line(it, `${days(it)} · ${it.bad}번`,
                it.can_update ? btn('다시 해 보기', retryUpdate) : null,
                btn('괜찮아요', () => answer(it, 'fine')),
                btn('고쳐 주세요', () => answer(it, 'fix')))))
            : el('p.ac-clear', good.length + more.length + again.length ? '보실 것이 없어요. 쓰신 기능에서 이상한 일이 없었어요.' : '보실 것이 없어요.'),
        sec('고쳐 달라고 하신 것', asked, 'info', asked.map(it => line(it, `${days(it)} · ${it.bad}번 · 다음 작업 때 고쳐요`, btn('취소', () => answer(it, 'clear'))))),
        sec('고치고 다시 보는 중', watch, 'info', watch.map(it => line(it, `${days(it)}에 안 됐던 것 · 다음에 쓰실 때 저절로 확인해요`))),
        sec('안 됐다가 다시 됨', again, 'ok', again.map(it => line(it, `${days(it)} ${it.bad}번 · 그 뒤로는 됐어요`))),
        good.length ? [el('h3.ac-sec', '잘 됨', num(good.length, 'ok')),
            el('ul.ac-good', good.map(it => el('li', { title: it.by ? `이렇게 확인했어요: ${it.by}` : '' }, el('span.ac-tick', '✓'), el('span.ac-name', it.name), el('span.ac-n', `${it.ok}${it.unit}`))))] : null,
        more.length ? el('p.ac-note', el('b', '조금 더 볼 것'), more.map(i => i.name).join(', ')) : null,
        none.length ? el('p.ac-note', el('b', '이번 주에 안 쓰심'), none.map(i => i.name).join(', ')) : null,
        el('p.ac-foot', '기능 이름과 됨·안 됨만 이 PC 에서 세어요. 쪽지 글과 학생 이름은 보지 않아요.'));
}
