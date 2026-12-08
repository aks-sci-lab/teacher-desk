// 📅 달력: 한 달 보기, 일정 추가·끝냄, 구글 캘린더용 .ics 내보내기
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, todayIso, isoDate, parseIso, addDays, dayLabel, download, eventLine, WD, CAT_VARS, CATEGORIES, askConfirm } from '../ui.js';
import { registerView, openTab, findTab, refreshSide, emit, on, openPopup } from '../shell.js';
import { openItem } from './inbox.js';
import { openSchoolCal } from './schoolcal.js';
import { renderWeek, openSchoolEdits } from './week.js';
import { openEventPop } from '../eventpop.js';

const MODE_KEY = 'desk.cal.mode';
let calMode = (() => { try { return localStorage.getItem(MODE_KEY) === 'week' ? 'week' : 'month'; } catch { return 'month'; } })();
let month = todayIso().slice(0, 7);  // 'YYYY-MM'
let upcoming = [];

function setCalMode(m, tab) {
    calMode = m === 'week' ? 'week' : 'month';
    try { localStorage.setItem(MODE_KEY, calMode); } catch { /* 무시 */ }
    tab?.rerender();
}

function modeSwitchEl(tab) {
    return el('span.wk-toggle', { role: 'group', 'aria-label': '달력 보기 방식' },
        el('button', { type: 'button', className: `btn small${calMode === 'month' ? ' primary' : ''}`, onclick: () => setCalMode('month', tab) }, '월간 달력'),
        el('button', { type: 'button', className: `btn small${calMode === 'week' ? ' primary' : ''}`, onclick: () => setCalMode('week', tab) }, '주간 계획'));
}

function openEvent(e) {
    if (e.item_source === 'school') openEventForm({ ...e, school: true });   // 학사일정은 묶음 항목 대신 그 줄을 고치기 (0.6.18)
    else if (e.item_id) openItem(e.item_id);
    else openEventForm(e);
}

export const exportIcs = guarded(async () => {
    const res = await api.get('/api/calendar.ics');
    download(await res.blob(), 'teacher-desk.ics');
    toast('달력 파일을 내려받았습니다. 구글 캘린더 → 설정 → 가져오기에서 올리세요.', 'info', 6000);
});

// e.school: 학사일정(나이스·파일에서 가져온 것) — 고치면 기록에 남고 다시 가져와도 고친 대로 (0.6.18)
export function openEventForm(e = {}) {
    const ev = { date: todayIso(), time: '', kind: 'event', category: '참고', text: '', ...e };
    const head = e.school ? '학사일정 고치기' : e.id ? '일정 고치기' : '새 일정';
    openPopup({
        id: e.id ? `event-${e.id}` : 'event-new', refresh: true, title: head,
        render(pane, tab) {
            const f = {
                date: el('input', { type: 'date', value: ev.date }),
                end: el('input', { type: 'date', value: ev.end_date || '' }),
                time: el('input', { type: 'time', value: ev.time || '' }),
                kind: el('select', el('option', { value: 'event', selected: ev.kind === 'event' }, '일정'),
                    el('option', { value: 'deadline', selected: ev.kind === 'deadline' }, '마감')),
                cat: el('select', CATEGORIES.map(c => el('option', { value: c, selected: c === ev.category }, c))),
                text: el('input', { type: 'text', value: ev.text, placeholder: '예: 학년 협의회' }),
                note: el('input', { type: 'text', maxLength: 200, placeholder: '예: 학교 안내로 날짜 바뀜 (적지 않아도 됩니다)' }),
            };
            const note = () => (e.school ? `?note=${encodeURIComponent(f.note.value.trim())}` : '');
            // 12-08 점검 2고-1·2어-9: 'undefined' 글자(e.school 이 없을 때 그대로 찍힘)·제목 두 번 없애고, 단추는 아래 단추 줄(B2)로
            pane.append(el('div.modal-pad',
                e.school ? el('p.small.muted', '가져온 학사일정입니다. 고치거나 지워도 다시 가져올 때 그대로 유지됩니다.') : null,
                el('div.grid2',
                    el('label.field', el('span', '날짜'), f.date),
                    el('label.field', el('span', '끝 날짜 (기간일 때)'), f.end),
                    el('label.field', el('span', '시각 (선택)'), f.time),
                    el('label.field', el('span', '종류'), f.kind),
                    el('label.field', el('span', '분류'), f.cat)),
                el('label.field', el('span', '내용'), f.text),
                e.school ? el('label.field', el('span', '고친 이유 (선택, 기록에 남음)'), f.note) : null));
            tab.setFoot(
                e.id ? el('span.foot-left', el('button.btn.ghost.danger', { type: 'button', onclick: guarded(async () => {
                    if (!(await askConfirm(e.school ? '이 학사일정을 지울까요? 지운 것도 기록에 남습니다.' : '이 일정을 지울까요?', { title: '일정 지우기', ok: '지우기', danger: true }))) return;
                    await api.del(`/api/events/${e.id}${note()}`);
                    tab.close();
                    emit('data-changed');
                }) }, '지우기')) : null,
                el('button.btn', { type: 'button', onclick: () => tab.close() }, '취소'),
                el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                        const body = { date: f.date.value, end_date: f.end.value || null, time: f.time.value || null,
                            kind: f.kind.value, category: f.cat.value, text: f.text.value };
                        if (e.school) body.note = f.note.value;
                        if (e.id) await api.patch(`/api/events/${e.id}`, body);
                        else await api.post('/api/events', body);
                        toast('저장했습니다');
                        tab.close();
                        emit('data-changed');
                    }) }, '저장'));
            setTimeout(() => f.text.focus(), 0);
        },
    });
}

function renderMonth(pane, tab) {
    const first = parseIso(`${month}-01`);
    const start = addDays(`${month}-01`, -first.getDay());
    const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
    const grid = el('div.cal', [...WD].map((d, i) => el('div', { className: `dow${i === 0 ? ' sun' : i === 6 ? ' sat' : ''}` }, d)));
    const cells = new Map();
    for (const d of days) {
        const dt = parseIso(d);
        const cell = el('div', {
            className: ['day', d.slice(0, 7) !== month && 'other', d === todayIso() && 'today',
                dt.getDay() === 0 && 'sun', dt.getDay() === 6 && 'sat'].filter(Boolean).join(' '),
            // 12-09 A3: 새 일정은 어디서나 같은 일정 창 (그 칸 옆에 작게). 넣은 일정 고치기는 원래 창
            ondblclick: ev => { if (!ev.target.closest('.ev, button')) openEventPop(cell, { date: d }); },
            title: '두 번 누르면 일정·할 일 넣기',
        }, el('div.num', dt.getDate()));
        cells.set(d, cell);
        grid.append(cell);
    }
    const title = `${first.getFullYear()}년 ${first.getMonth() + 1}월`;
    const move = n => () => {
        const d = parseIso(`${month}-01`);
        d.setMonth(d.getMonth() + n);
        month = isoDate(d).slice(0, 7);
        tab.rerender();
    };
    pane.append(
        el('div.cal-head',
            modeSwitchEl(tab),
            el('h1', title),
            el('button.btn.small', { onclick: move(-1) }, '◀'),
            el('button.btn.small', { onclick: () => { month = todayIso().slice(0, 7); tab.rerender(); } }, '오늘'),
            el('button.btn.small', { onclick: move(1) }, '▶'),
            el('span.spacer'),
            el('button.btn.small', { onclick: e => openEventPop(e.currentTarget, { date: todayIso() }) }, '📅 일정·할 일'),
            el('button.btn.small', { onclick: openSchoolCal, title: '학교 학사일정을 한꺼번에 넣기' }, '학사일정 가져오기'),
            el('button.btn.small', { onclick: openSchoolEdits, title: '학사일정을 언제·어떻게 고쳤는지 보기' }, '고친 기록'),
            el('button.btn.small', { onclick: exportIcs, title: '구글 캘린더 가져오기용' }, '.ics 내보내기')),
        grid,
        el('p.small.muted', '공휴일 표: 2026~2028년. 2028년은 한국천문연구원의 공식 발표 전 자료입니다. 그 밖의 연도와 임시공휴일은 직접 확인해 주세요.'),
        el('p.small.muted', '날짜 칸을 두 번 누르면 일정·할 일을 넣습니다. 일정을 누르면 원래 메시지·공문이 열립니다.'));
    guarded(async () => {
        const [evs, holidayNames, gevs] = await Promise.all([
            api.get(`/api/events?from=${days[0]}&to=${days[41]}`),
            api.get(`/api/holidays?from=${days[0]}&to=${days[41]}`),
            // 선생님 구글 캘린더에서 가져온 일정 (설정에서 켠 경우만, 읽기 전용). 못 읽어도 달력은 그대로
            api.get(`/api/gcal/events?from=${days[0]}&to=${days[41]}`).catch(() => []),
        ]);
        for (const [d, name] of Object.entries(holidayNames)) {
            const cell = cells.get(d);
            if (!cell) continue;
            cell.classList.add('holiday');
            const hasMatchingEvent = evs.some(e => e.date <= d && (e.end_date || e.date) >= d
                && (e.item_title || e.text) === name);
            if (!hasMatchingEvent) cell.append(el('div.holiday-name', { title: name }, name));
        }
        for (const e of evs) {
            // 기간 일정은 기간 안의 모든 날에 표시
            const last = e.end_date && e.end_date < days[41] ? e.end_date : (e.end_date ? days[41] : e.date);
            for (let d = e.date < days[0] ? days[0] : e.date; d <= last; d = addDays(d, 1)) {
                const cell = cells.get(d);
                if (!cell) continue;
                cell.append(el('button.chipev', {
                    className: `chipev${e.done ? ' done' : ''}`,
                    style: `--cc: var(${CAT_VARS[e.category] || '--c-ref'})`,
                    title: `${e.time ? e.time + ' ' : ''}${e.text}`,
                    onclick: () => openEvent(e),
                }, `${e.kind === 'deadline' ? '마감 ' : ''}${e.time && d === e.date ? e.time + ' ' : ''}${e.item_title || e.text}`));
            }
        }
        for (const g of gevs) {
            const last = g.end_date ? (g.end_date < days[41] ? g.end_date : days[41]) : g.date;
            for (let d = g.date < days[0] ? days[0] : g.date; d <= last; d = addDays(d, 1)) {
                const cell = cells.get(d);
                if (!cell) continue;
                cell.append(el('button.chipev.gcal', {
                    type: 'button',
                    title: `구글 캘린더 일정 (읽기 전용 — 고치려면 구글 캘린더에서): ${g.time ? g.time + ' ' : ''}${g.text}`,
                    onclick: () => toast('구글 캘린더에서 가져온 일정입니다. 고치거나 지우려면 구글 캘린더에서 하세요.', 'info', 4000),
                }, el('span.gcal-tag', '구글'), `${g.time && d === g.date ? g.time + ' ' : ''}${g.text}`));
            }
        }
    })();
}

function renderCalendar(pane, tab) {
    if (calMode === 'week') renderWeek(pane, tab, { modeSwitch: modeSwitchEl(tab) });
    else renderMonth(pane, tab);
}

export function openCalendar(mode) {
    if (mode === 'week' || mode === 'month') {
        calMode = mode;
        try { localStorage.setItem(MODE_KEY, calMode); } catch { /* 무시 */ }
    }
    openTab({ id: 'calendar', title: '달력', menu: true, wide: true, refresh: !!mode, render: renderCalendar });
}

async function loadUpcoming() {
    upcoming = await api.get(`/api/events?from=${todayIso()}&to=${addDays(todayIso(), 30)}`);
}

registerView({
    id: 'calendar', icon: '📅', label: '달력',
    renderSide(body, actions) {
        actions.append(el('button.icon-btn', { title: '일정·할 일 넣기', onclick: e => openEventPop(e.currentTarget, { date: todayIso() }) }, icon('plus')));
        const pending = upcoming.filter(e => !e.done);
        if (!pending.length) return body.append(el('div.empty', '30일 안에 일정이 없습니다'));
        const list = el('div', { style: 'padding: 4px 12px' });
        let last = '';
        for (const e of pending) {
            const d = e.date < todayIso() ? todayIso() : e.date;
            if (d !== last) {
                list.append(el('div.small', { style: 'font-weight: 700; margin-top: 8px' }, dayLabel(d)));
                last = d;
            }
            list.append(eventLine(e, openEvent));
        }
        body.append(list);
    },
    open: openCalendar,
});

on('data-changed', guarded(async () => {
    await loadUpcoming();
    refreshSide();
    findTab('calendar')?.rerender();
}));

export async function initCalendar() {
    await loadUpcoming();
}
