// 출결: 하위 메뉴 없는 한 화면 (0.6.164, 선생님 2026-12-06 "출결도 하위메뉴 없애")
// 머리 한 줄(◀ 월 ▶ · 날짜별/합계 · + 조퇴증 · + 외출증 · + 결석계) → 요약 칩(누르면 팝업 목록) → 출석부 표
// 칸을 누르면 오른쪽에 그 학생 그날 상세가 밀려나오고(표는 그대로), 오른쪽 클릭으로 증·결석계를 바로 씀
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, guarded, modal, monthKey, todayIso, stepNav } from '../ui.js';
import { registerView, openTab, findTab, on, emit, showView } from '../shell.js';
import { openForm, openPass, openPassList, openRoster, passesMonth, setPassesMonth } from './passes.js';
import { openAbsenceForm, openAbsenceList, setAbsenceMonth } from './absence.js';
import { renderRegister, closeDetail, readyToRedraw } from './attregister.js';
import { renderMonthlyReport, resetReport } from './attreport.js';

// 보기: 날짜별(출석부) / 합계(월별 통계). 이 PC 에 기억
const VIEW_KEY = 'desk.attendance.view';
let mode = 'date';
try { if (localStorage.getItem(VIEW_KEY) === 'sum') mode = 'sum'; } catch { /* 기억만 못 함 */ }

const who = p => `${p.student_number != null ? p.student_number + '번 ' : ''}${p.student_name}`;

function shiftMonth(key, delta) {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const goMonth = guarded(async key => {
    await Promise.all([setPassesMonth(key), setAbsenceMonth(key)]);
    resetReport();
    closeDetail();
    rerender();
});

function setMode(next) {
    if (next === mode) return;
    mode = next;
    try { localStorage.setItem(VIEW_KEY, mode); } catch { /* 기억만 못 함 */ }
    resetReport();
    closeDetail();
    rerender();
}

function rerender() {
    findTab('attendance')?.rerender();
}

// ---------------------------------------------------------------- 머리 한 줄
function headRow() {
    const key = passesMonth();
    const [y, m] = key.split('-');
    const thisMonth = monthKey(todayIso());
    const viewBtn = (id, label, title) => el('button', {
        type: 'button', className: mode === id ? 'on' : '', title, 'aria-pressed': String(mode === id),
        onclick: () => setMode(id),
    }, label);
    return el('div.att-head.page-head',
        el('button.btn.small.soft', { type: 'button', title: '학급 첫 화면으로', onclick: () => showView('classroom') }, '← 우리 반 오늘'),
        el('h1', '이달 출석부'),
        stepNav({   // B2 날짜 이동 부품
            label: `${y}년 ${Number(m)}월`, onStep: d => goMonth(shiftMonth(key, d)),
            atToday: key === thisMonth, onToday: () => goMonth(thisMonth), todayLabel: '이번 달',
            prevTitle: '이전 달', nextTitle: '다음 달' }),
        el('span.spacer'),
        el('span.seg.att-view', { role: 'group', 'aria-label': '보기 바꾸기' },
            viewBtn('date', '날짜별', '학생 × 날짜 출석부 (칸을 눌러 체크)'),
            viewBtn('sum', '합계', '이 달 학생별 결석·지각·조퇴·결과 합계 (월별 통계)')),
        el('button.btn.primary', { onclick: () => openForm({ kind: 'early' }) }, '+ 조퇴증'),
        el('button.btn', { onclick: () => openForm({ kind: 'out' }) }, '+ 외출증'),
        el('button.btn', { onclick: () => openAbsenceForm() }, '+ 결석계'),
        el('button.icon-btn', { title: '학생 명단', 'aria-label': '학생 명단', onclick: openRoster }, icon('users')));
}

// ---------------------------------------------------------------- 요약 칩 (누르면 팝업 목록)
let chipRequest = 0;
function chipRow() {
    const row = el('div.att-chips', el('span.muted.small', '불러오는 중…'));
    const request = ++chipRequest;
    const key = passesMonth();
    guarded(async () => {
        const [today, month, absences] = await Promise.all([
            api.get(`/api/passes?date=${todayIso()}`),
            api.get(`/api/passes?month=${key}`),
            api.get(`/api/absences?month=${key}`),
        ]);
        if (request !== chipRequest) return;
        const live = list => list.filter(p => p.status !== 'cancelled');
        const todayLive = live(today);
        const early = todayLive.filter(p => p.kind === 'early'), out = todayLive.filter(p => p.kind === 'out');
        // 12-09 아직 나가지 않은 외출(13:00 외출을 10:55 에 미리 발급)은 '안 돌아온 외출' 에서 뺌
        const nowHM = new Date().toTimeString().slice(0, 5);
        const away = out.filter(p => p.status !== 'returned' && (!p.time_out || p.time_out <= nowHM));
        const monthLive = live(month);
        const drafts = absences.filter(a => a.status === 'draft').length;
        const chip = (cls, label, title, onclick) => el(`button.att-chip${cls}`, { type: 'button', title, onclick }, ...label);
        const n = v => el('b', String(v));
        clear(row,
            chip('', ['오늘 조퇴 ', n(early.length), ' · 외출 ', n(out.length)], '오늘 발급한 조퇴증·외출증', () => openTodayPopup(todayLive)),
            away.length > 0 && chip('.warn', ['아직 안 돌아온 외출: ',
                away.slice(0, 2).map(p => `${p.student_name} ${p.time_return || ''}`.trim()).join(', '),
                away.length > 2 ? ` 외 ${away.length - 2}명` : ''], '눌러서 복귀 확인', () => openTodayPopup(away, true)),
            chip('', [`${Number(key.slice(5))}월 증 `, n(monthLive.length), '장 ›'], '이 달 발급한 조퇴증·외출증 목록', openPassList),
            chip(drafts ? '.warn' : '', ['결석계 ', n(absences.length), drafts ? ` · 작성 필요 ${drafts}` : '', ' ›'], '이 달 결석계 목록', openAbsenceList));
    })();
    return row;
}

// 오늘 조퇴·외출 팝업 (안 돌아온 외출만 볼 때는 복귀 확인 단추)
function openTodayPopup(list, awayOnly = false) {
    let dlg;
    const body = el('div.att-pop',
        list.length
            ? el('ul.list.att-pop-list', list.map(p => el('li', { onclick: () => { dlg.close(); openPass(p); } },
                el('span.ttl', who(p)),
                el('span.meta',
                    el('span', { className: `badge cat ${p.kind === 'out' ? 'cat-수업·평가' : 'cat-행사'}` }, p.kind === 'out' ? '외출' : '조퇴'),
                    el('span', (p.time_out || '') + (p.time_return ? `~${p.time_return}` : '')),
                    p.kind === 'out' && p.status !== 'returned'
                        ? el('button.btn.small', { onclick: guarded(async e => {
                            e.stopPropagation();
                            await api.patch(`/api/passes/${p.id}`, { status: 'returned' });
                            dlg.close();
                            emit('data-changed');
                            emit('passes-changed');
                        }) }, '복귀 확인')
                        : p.kind === 'out' && el('span', '복귀함')))))
            : el('p.muted', '오늘 발급한 조퇴증·외출증이 없습니다.'));
    dlg = modal({ title: awayOnly ? '아직 안 돌아온 외출' : '오늘 조퇴·외출', body });
}

// ---------------------------------------------------------------- 화면
function openAttendance() {
    openTab({
        id: 'attendance',
        menu: true,
        wide: true,
        title: '출결',
        refresh: true,
        render(pane) {
            const body = el('div.att-body');
            pane.append(headRow(), chipRow(), body);
            if (mode === 'sum') renderMonthlyReport(body);
            else renderRegister(body, { onMonth: key => goMonth(key) });
        },
    });
}

registerView({
    // 2026-12-09 출결은 학급 안으로: 왼쪽 메뉴 단추 없이 학급 '이달 출석부' 단추로 들어옴
    id: 'attendance', icon: '☑', label: '이달 출석부', noSide: true, noMenu: true, parent: 'classroom',
    renderSide() {},
    open: openAttendance,
});

// 증·결석계·출석부·학생 명단이 바뀌면 칩과 표를 다시 그림 (옆 칸은 같은 칸을 새 내용으로).
// 옆 칸에 글을 쓰는 중이면 다 쓴 뒤에 (교시를 저장하는 사이 쓰기 시작한 메모가 사라지지 않게, 12-28)
let waiting = false;
for (const name of ['passes-changed', 'absences-changed', 'students']) {
    on(name, () => {
        resetReport();
        if (waiting || !findTab('attendance')) return;
        waiting = true;
        setTimeout(async () => {   // passes.js·absence.js 가 먼저 이 달 목록을 다시 읽게
            await readyToRedraw();
            waiting = false;
            rerender();
        }, 0);
    });
}
