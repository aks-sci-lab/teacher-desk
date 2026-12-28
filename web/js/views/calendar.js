// 📅 달력: 한 달 보기, 일정 추가·끝냄, 구글 캘린더용 .ics 내보내기
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, todayIso, isoDate, parseIso, addDays, download, WD, CAT_VARS, CATEGORIES, askConfirm } from '../ui.js';
import { registerView, findPopup, emit, on, openPopup } from '../shell.js';
import { openItem } from './inbox.js';
import { openSchoolCal } from './schoolcal.js';
import { renderWeek, openSchoolEdits } from './week.js';
import { rowMenu, moreButton, copyItem } from '../ctxmenu.js';
import { openEventPop } from '../eventpop.js';
import { eventUrl, eventFrom } from '../rowref.js';

const MODE_KEY = 'desk.cal.mode';
let calMode = (() => { try { return localStorage.getItem(MODE_KEY) === 'week' ? 'week' : 'month'; } catch { return 'month'; } })();
let month = todayIso().slice(0, 7);  // 'YYYY-MM'
let markDay = '';   // 찾기에서 고른 일정의 날 (그 칸에 테두리)

function setCalMode(m, tab) {
    calMode = m === 'week' ? 'week' : 'month';
    try { localStorage.setItem(MODE_KEY, calMode); } catch { /* 무시 */ }
    tab?.rerender();
}

function modeSwitchEl(tab) {
    return el('div.seg', { role: 'group', 'aria-label': '달력 보기 방식' },
        [['month', '월간 달력'], ['week', '주간 계획']].map(([m, name]) =>
            el('button', { type: 'button', className: calMode === m ? 'on' : '', 'aria-pressed': calMode === m ? 'true' : 'false',
                onclick: () => setCalMode(m, tab) }, name)));
}

function openEvent(e) {
    if (e.item_source === 'school') openEventForm({ ...e, school: true });   // 학사일정은 묶음 항목 대신 그 줄을 고치기 (0.6.18)
    else openEventForm(e);   // 12-10 점검 고-8: 쪽지로 만든 일정도 고치기 창부터(쪽지 창이 달력 뒤에 숨던 것) — [쪽지 보기]로 원래 쪽지
}

export const exportIcs = guarded(async () => {
    const res = await api.get('/api/calendar.ics');
    download(await res.blob(), 'teacher-desk.ics');
    toast('달력 파일을 내려받았습니다. 구글 캘린더 → 설정 → 가져오기에서 올리세요.', 'info', 6000);
});

// 일정 복사 (12-16 '복사 기능이 필요한 곳'): 같은 내용·시각·분류로 새 일정 창 — 날짜만 바꿔 [저장]. 학사일정·쪽지 일정도 내 일정으로
export function copyEvent(e) {
    openEventForm({ date: e.date, end_date: e.end_date || '', time: e.time || '', kind: e.kind || 'event',
        category: e.category || '참고', text: e.item_title && !e.text ? e.item_title : e.text, copied: true });
}
// 쪽지 창은 팝업보다 뒤에 뜨므로 달력을 먼저 닫음 (12-28 점검 C1)
function showMemo(e) {
    findPopup('calendar')?.close();
    openItem(e.item_id);
}
// 달력·주간 계획의 일정 줄: ⋯(마우스를 올리면 나옴)와 오른쪽 클릭이 같은 메뉴 — 고치기·복사 (쪽지 일정은 쪽지 보기도)
export function eventMenu(node, e) {
    const items = () => [
        { label: '고치기', onclick: () => openEventForm(e.item_source === 'school' ? { ...e, school: true } : e) },
        copyItem(() => copyEvent(e), '같은 내용으로 새 일정 창을 열어요 (날짜만 바꿔 저장)'),
        e.item_id && { label: '쪽지 보기', onclick: () => showMemo(e) },
    ];
    return rowMenu(el('div.ev-row', node, moreButton(items, '고치기·복사')), items);
}

// e.school: 학사일정(나이스·파일에서 가져온 것) — 고치면 기록에 남고 다시 가져와도 고친 대로 (0.6.18)
export function openEventForm(e = {}) {
    const ev = { date: todayIso(), time: '', kind: 'event', category: '참고', text: '', ...e };
    const head = e.copied ? '일정 복사 — 날짜를 바꿔 저장하세요' : e.school ? '학사일정 고치기' : e.id ? '일정 고치기' : '새 일정';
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
            const typed = () => Object.values(f).map(x => x.value).join('\n');
            const first = typed();
            const toMemo = async () => {   // 고치던 것이 있으면 ✕ 로 닫을 때처럼 먼저 물음
                if (typed() !== first && !(await askConfirm({ title: '고치던 내용이 있어요', message: '저장하지 않고 쪽지를 열면 고친 내용이 사라집니다.',
                    ok: '저장 안 하고 쪽지 보기', cancel: '계속 고치기', danger: true }))) return;
                tab.close();
                showMemo(e);
            };
            const note = () => (e.school ? `&note=${encodeURIComponent(f.note.value.trim())}` : '');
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
                    await api.del(eventUrl(e) + note());
                    tab.close();
                    emit('data-changed');
                }) }, '지우기'), e.item_id ? el('button.btn.ghost', { type: 'button', onclick: guarded(toMemo) }, icon('messenger'), '쪽지 보기') : null,
                    el('button.btn.ghost', { type: 'button', title: '고치던 내용 그대로 새 일정 창을 열어요 (이 일정은 그대로)', onclick: () => {
                        tab.close();
                        copyEvent({ date: f.date.value, end_date: f.end.value, time: f.time.value, kind: f.kind.value, category: f.cat.value, text: f.text.value });
                    } }, '복사')) : null,
                el('button.btn', { type: 'button', onclick: () => tab.close() }, '취소'),
                el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                        const body = { date: f.date.value, end_date: f.end.value || null, time: f.time.value || null,
                            kind: f.kind.value, category: f.cat.value, text: f.text.value };
                        if (e.school) body.note = f.note.value;
                        const saved = e.id ? await api.patch(`/api/events/${e.id}`, { ...body, from: eventFrom(e) }) : await api.post('/api/events', body);
                        tab.close();
                        emit('data-changed');
                        // 학사일정은 고친 기록이 따로 남으므로(지금처럼) 되돌리기 없이
                        if (e.school) return toast('저장했습니다');
                        const old = { date: e.date, end_date: e.end_date || null, time: e.time || null, kind: e.kind, category: e.category || '참고', text: e.text };
                        toast('저장했습니다', 'ok', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
                            try {
                                await (e.id ? api.patch(`/api/events/${e.id}`, { ...old, from: eventFrom(saved) }) : api.del(eventUrl(saved)));
                            } catch (err) {      // 그 사이 지웠거나 다시 고친 일정: 고장이 아니라 되돌릴 것이 없음
                                if (err.status !== 404 && err.status !== 409) throw err;
                                toast('그 사이 지웠거나 다시 고친 일정이라 되돌리지 않았어요', 'warn');
                            }
                            emit('data-changed');
                        }) } });
                    }) }, '저장'));
            setTimeout(() => (e.copied ? f.date : f.text).focus(), 0);   // 복사는 날짜부터 바꾸게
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
            className: ['day', d.slice(0, 7) !== month && 'other', d === todayIso() && 'today', d === markDay && 'found',
                dt.getDay() === 0 && 'sun', dt.getDay() === 6 && 'sat'].filter(Boolean).join(' '),
            // 새 일정은 어디서나 같은 일정 창 (그 칸 옆에 작게). 넣은 일정 고치기는 원래 창
            ondblclick: ev => { if (!ev.target.closest('.ev, button')) openEventPop(cell, { date: d }); },
            title: '두 번 누르면 일정·할 일 넣기',
        }, el('div.num', dt.getDate()),
            el('button.row-more.cell-add', { type: 'button', title: '이 날짜에 일정·할 일 넣기', 'aria-label': `${dt.getMonth() + 1}월 ${dt.getDate()}일 일정·할 일 넣기`, onclick: () => openEventPop(cell, { date: d }) }, '+'));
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
    pane.classList?.remove('wk-pane', 'two-weeks');
    pane.classList?.add('sched-pane', 'cal-pane');
    tab.box?.classList.add('sched-modal');
    pane.append(
        el('div.cal-head',
            modeSwitchEl(tab),
            el('h1', title),
            el('div.sched-nav',
                el('button.btn.small.sched-nav-step', { type: 'button', title: '이전 달', 'aria-label': '이전 달', onclick: move(-1) }, '◀'),
                el('button.btn.small', { type: 'button', onclick: () => { month = todayIso().slice(0, 7); tab.rerender(); } }, '오늘'),
                el('button.btn.small.sched-nav-step', { type: 'button', title: '다음 달', 'aria-label': '다음 달', onclick: move(1) }, '▶')),
            el('span.spacer'),
            el('button.btn.small.primary', { type: 'button', onclick: e => openEventPop(e.currentTarget, { date: todayIso() }) }, icon('plus'), '일정·할 일'),
            el('button.btn.small', { type: 'button', onclick: openSchoolCal, title: '학교 학사일정을 한꺼번에 넣기' }, '학사일정 가져오기'),
            el('button.btn.small', { type: 'button', onclick: openSchoolEdits, title: '학사일정을 언제·어떻게 고쳤는지 보기' }, '고친 기록'),
            el('button.btn.small', { type: 'button', onclick: exportIcs, title: '구글 캘린더 가져오기용' }, '.ics 내보내기')),
        grid,
        el('div.sched-notes',
            el('p.sched-note', '날짜 칸의 + 로 일정·할 일을 넣어요(칸을 두 번 눌러도 돼요). 일정을 누르면 고치기, 일정 옆 ⋯ 에서 복사(같은 일정을 다른 날에).'),
            el('p.sched-note', '공휴일 표: 2026~2028년. 2028년은 한국천문연구원의 공식 발표 전 자료입니다. 그 밖의 연도와 임시공휴일은 직접 확인해 주세요.')));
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
                cell.append(eventMenu(el('button.chipev', {
                    className: `chipev${e.done ? ' done' : ''}`,
                    style: `--cc: var(${CAT_VARS[e.category] || '--c-ref'})`,
                    title: `${e.time ? e.time + ' ' : ''}${e.text}`,
                    onclick: () => openEvent(e),
                }, `${e.kind === 'deadline' ? '마감 ' : ''}${e.time && d === e.date ? e.time + ' ' : ''}${e.item_title || e.text}`), e));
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
    markDay = '';
    const pop = openPopup({ id: 'calendar', title: '달력', size: 'big', refresh: !!mode, render: renderCalendar });   // [+ 일정] 은 달력 안 단추 줄에 이미 있음
    pop?.box?.classList.add('sched-modal');
}

// 찾기에서 고른 일정: 그 달을 펴고 그 날 칸에 테두리 (전에는 늘 이번 달이 열려 못 찾았음, 12-28 점검 S7)
export function openCalendarAt(iso) {
    month = iso.slice(0, 7);
    markDay = iso;
    calMode = 'month';
    const pop = openPopup({ id: 'calendar', title: '달력', size: 'big', refresh: true, render: renderCalendar });
    pop?.box?.classList.add('sched-modal');
}

// 12-09 학사: 메뉴 대신 큰 판 팝업 (학사 [달력] 단추·브리핑·쪽지 날짜·찾기에서 엶). 30일 일정 목록은 브리핑 '다가오는 일정' 위젯이 맡음
registerView({ id: 'calendar', icon: '📅', label: '달력', popup: true, parent: 'classroom', renderSide() {}, open: openCalendar });

on('data-changed', () => findPopup('calendar')?.rerender());

export async function initCalendar() { /* 12-09: 왼쪽 목록 칸이 없어져 미리 불러올 것 없음 (main.js 가 부름) */ }
