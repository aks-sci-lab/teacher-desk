// 출결 '날짜별' 보기: 출석부 표 + 칸을 누르면 오른쪽에 밀려나오는 상세 칸 + 오른쪽 클릭 메뉴 (0.6.164)
// 예전(0.5.95~)에는 칸을 누르면 가운데 팝업이었음 → 표를 가리지 않게 옆 칸으로, 다른 칸을 누르면 내용만 바뀜
import { api } from '../api.js';
import { el, clear, guarded, toast, todayIso, dayLabel, askConfirm, addDays, isoDate, monthKey } from '../ui.js';
import { icon } from '../icons.js';
import { josa } from '../josa.js';
import { undoToast } from '../undo.js';
import { emit } from '../shell.js';
import { store } from '../store.js';
import { openForm, openPass, openRoster, passesMonth } from './passes.js';
import { openAbsenceForm, openAbsenceById } from './absence.js';
import { autoCheck } from './attreport.js';
import { handsFree } from './classredraw.js';
import { dayLessons, dayLessonsNow, periodPicks, periodText } from './slipform.js';

const KIND_CHAR = { absent: '결', late: '지', early: '조', result: '과', out: '외' };
const KIND_NAME = { absent: '결석', late: '지각', early: '조퇴', result: '결과', out: '외출' };
const TYPE_CHAR = { '질병': '질', '출석인정': '인', '기타': '기', '미인정': '미', '미정': '?' };
const TYPE_NAME = { '질병': '질병', '출석인정': '인정', '기타': '기타', '미인정': '미인정', '미정': '미정' };
// 교시 줄: [칩으로 고를 때, 시간표가 없어 글로 적을 때]
const PERIOD_ASK = {
    late: ['어느 교시까지 빠졌나요', '교시까지 빠짐 (예: 2)'],
    early: ['어느 교시부터 빠졌나요', '교시부터 빠짐 (예: 5)'],
    result: ['빠진 교시 (그날 우리 반 수업)', '교시 (예: 3,4)'],
};
const WEEK = '일월화수목금토';
let registerRequest = 0;
// 12-09 선생님 "1주일 단위로 표시하게 하고 펼치면 월단위로 표시, 조퇴나 외출 결석 통계를 표시"
// scope: 'week'(기본, 그 주 수업일만 넓게) · 'month'(한 달 다). 고른 것은 이 PC 에 기억. weekOf = 보고 있는 주의 아무 날
const SCOPE_KEY = 'desk.att.scope';
let scope = (() => { try { return localStorage.getItem(SCOPE_KEY) === 'month' ? 'month' : 'week'; } catch { return 'week'; } })();
let weekOf = null;
let expanding = false;   // 방금 '한 달로 펼치기' 를 눌렀으면 새로 나온 날짜 칸이 차례로 나타남
let folding = false;     // 방금 접었으면 표가 살짝 나타남
const mondayOf = iso => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return isoDate(d); };
let detail = null;      // 열린 옆 칸: { key, day } — 표를 다시 그려도 같은 칸을 새 내용으로 다시 엶
let lastData = null;    // 마지막으로 받은 달(.month) — 체크할 때마다 표가 깜박이지 않게 먼저 이것으로 그림
let refocus = '';       // 다시 그려도 초점이 남을 단추·글 칸 (data-f)
let picked = null;      // 그 글 칸에서 골라 둔 범위 {value, at: [처음, 끝]}: Tab 으로 가면 전체가 골라지는데, 풀리면 앞 글 뒤에 이어 써짐

const keyOf = s => `${s.student_number ?? ''}|${s.student_name}`;
const whoOf = s => `${s.student_number != null ? s.student_number + '번 ' : ''}${s.student_name}`;
const dayText = day => { const d = new Date(`${day}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`; };

// 옆 칸에 글을 쓰는 중이거나 단추를 누르고 있으면 끝날 때까지 기다렸다가, 지금 고른 칸을 기억하고 다시 그리게 함
const sideBox = () => document.querySelector('.att-detail');
export async function readyToRedraw() {
    await handsFree(sideBox);
    const cur = document.activeElement;
    picked = sideBox()?.contains(cur) && cur.type === 'text' ? { value: cur.value, at: [cur.selectionStart, cur.selectionEnd] } : null;
    if (sideBox()?.contains(cur)) refocus = cur.dataset.f || '';
    else if (cur && cur !== document.body) refocus = '';     // 다른 곳을 누르고 있으면 초점을 뺏지 않음
}

export function closeDetail() {
    detail = null;
    document.querySelector('.att-reg')?.classList.remove('with-detail');
    document.querySelector('.att-detail')?.replaceChildren();
    document.querySelectorAll('.reg-cell.sel').forEach(c => c.classList.remove('sel'));
}

function entryText(e) {
    if (e.src === 'absence') return `결석(${TYPE_NAME[e.type]}) · 결석계 ${e.serial}${e.draft ? ' · 작성 필요' : (e.status === 'printed' ? ' · 인쇄함' : ' · 작성 완료')}`;
    if (e.src === 'pass') return `${KIND_NAME[e.kind]}증 ${e.serial}${e.time ? ' ' + e.time : ''}`;
    return `${TYPE_NAME[e.type]} ${KIND_NAME[e.kind]}${e.periods ? ` (${periodText(e.kind, e.periods)})` : ''}${e.no_pass ? ' · 증 없음' : ''}${e.note ? ' · ' + e.note : ''}`;
}

function cellNode(entries) {
    // 증이 있는 날의 조퇴 체크는 증 하나만 보여 줌
    const shown = entries.filter(e => !(e.src === 'mark' && e.kind === 'early' && !e.no_pass));
    return shown.map(e => el('span', {
        className: `reg-mark k-${e.kind}${e.draft ? ' draft' : ''}${e.no_pass ? ' no-pass' : ''}`,
    }, KIND_CHAR[e.kind], e.type ? el('sup', TYPE_CHAR[e.type]) : null, e.no_pass ? el('sup', '!') : null));
}

const redraw = () => { emit('absences-changed'); emit('passes-changed'); };

// 누르면 바로 바꾸고 알림에 [되돌리기] (12-25, 자리 화면의 학생 작은 창과 같게). 차례대로 하나씩 보냄
let sending = Promise.resolve();
const sendRegister = (change, message) => (sending = sending.catch(() => {}).then(async () => {
    let r;
    try {
        r = await api.post('/api/attendance/register', change);
    } catch (e) {
        if (e.status !== 409) throw e;
        if (!(await askConfirm(`${e.message}\n계속할까요?`, { title: '확인해 주세요', ok: '계속' }))) return;
        r = await api.post('/api/attendance/register', { ...change, force: true });
    }
    redraw();
    undoToast(r.message || message, r.undo, redraw, 'attendance');     // r.message: 이어진 결석에서 누른 날만 떼었을 때
}));

// 증·결석계 새로 쓰기: 그 학생·그날을 채워서
const passFor = (student, day, kind) => openForm({ kind, student_name: student.student_name, student_number: student.student_number, date: day });
const absenceFor = (student, day) => openAbsenceForm({ student_name: student.student_name, student_number: student.student_number, start_date: day, end_date: day });

// ---------------------------------------------------------------- 옆 칸 (그 학생 그날)
function monthCounts(row) {
    const n = { absent: 0, late: 0, early: 0, result: 0, out: 0 };
    for (const entries of Object.values(row || {})) {
        for (const k of Object.keys(n)) {
            if (entries.some(e => e.kind === k && !(e.src === 'mark' && k === 'early' && !e.no_pass))) n[k]++;
        }
    }
    return n;
}

// 오른쪽 이달 통계 칸: 결석·지각·조퇴·외출 (날 수, monthCounts 와 같은 셈). 0 은 흐린 점
const STAT_KINDS = [['absent', '결석'], ['late', '지각'], ['early', '조퇴'], ['out', '외출']];
function statCells(row) {
    const n = monthCounts(row);
    return STAT_KINDS.map(([k, name]) => el('td', { className: `reg-stat k-${k}${n[k] ? ' on' : ''}`, title: `이달 ${name} ${n[k]}일` }, n[k] ? String(n[k]) : '·'));
}

// 보이는 날: 주 보기면 weekOf 가 든 주(월~일)의 수업일. 그 달의 주가 아니면 오늘 주 → 첫 주
function visibleDays(all) {
    if (scope === 'month' || !all.length) return all;
    const ref = [weekOf, todayIso()].find(d => d && [d, addDays(mondayOf(d), 6)].some(x => monthKey(x) === monthKey(all[0])));
    // 그 주가 통째로 쉬면(방학·재량휴업) 바로 앞 수업 주 (12-28 점검 16)
    const pick = ref && all.findLast(d => mondayOf(d) <= mondayOf(ref));
    const mon = mondayOf(pick || all[0]);
    weekOf = mon;
    return all.filter(d => mondayOf(d) === mon);
}

// 조퇴증 발급 취소. B2·UI 규칙 13: 되돌릴 수 있어 묻지 않고 취소, 알림에 [되돌리기] (통계·출석부에서 빠지고 기록은 '취소'로 남음)
const cancelBtn = pass => el('button.btn.small', { type: 'button', title: `조퇴증 ${pass.serial} 발급 취소 (알림에서 되돌리기)`, onclick: guarded(async () => {
    const setStatus = async status => {
        await api.patch(`/api/passes/${pass.id}`, { status });
        emit('data-changed');
        emit('passes-changed');
    };
    await setStatus('cancelled');
    toast(`조퇴증 ${pass.serial} 발급을 취소했어요`, 'info', 6000, { action: { label: '되돌리기', onClick: guarded(() => setStatus('issued')) } });
}) }, '발급 취소');   // 이달 증 목록과 같은 이름 (12-08 점검 어-13)

// 출결 고르기: 누르면 바로 적용, 켜진 것을 다시 누르면 지움. 종류·교시·메모는 체크한 뒤에 그 아래 나옴
function checkForm(student, day, marks, base, hasPass) {
    const at = `${student.student_name} ${dayText(day)}`;
    const send = (focus, change, message) => guarded(async () => {
        if (focus) refocus = focus;     // 글 칸은 이미 다음 칸으로 옮겨 갔으므로 그대로 둠
        await sendRegister({ ...base, ...change }, message);
    })();
    const btn = (focus, label, on, title, onclick) => el('button', { type: 'button', className: on ? 'on' : '', 'aria-pressed': String(on), title, dataset: { f: focus }, onclick }, label);
    const kinds = ['absent', 'late', 'early', 'result'].map(kind => {
        const name = KIND_NAME[kind], on = marks.some(m => m.kind === kind);
        return btn(kind, name, on, on ? `다시 누르면 ${name} 체크를 지움` : `${josa(name, '로')} 바로 체크`, () => (on
            ? send(kind, { kind: 'clear', only: kind }, `${at} ${name} 체크를 지웠어요`)
            : send(kind, { kind }, `${at} ${josa(name, '로')} 체크했어요`)));
    });
    const typeRow = m => el('div.field', el('span', `${KIND_NAME[m.kind]} 종류`), el('div.seg', { role: 'group', 'aria-label': `${KIND_NAME[m.kind]} 종류` },
        Object.entries(TYPE_NAME).map(([type, label]) => btn(`${m.kind}-${type}`, label, m.type === type, '', () => m.type !== type
            && send(`${m.kind}-${type}`, { kind: m.kind, type, type_only: true }, `${at} ${KIND_NAME[m.kind]} 종류를 ${josa(label, '로')} 바꿨어요`)))));
    const text = (m, field, label, maxLength, saved = '메모를') => el('label.field', el('span', label), el('input', {
        type: 'text', value: m[field] || '', maxLength, dataset: { f: `${m.kind}-${field}` },
        onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) e.target.blur(); },     // 칸을 벗어나면 저장
        onchange: e => {
            m[field] = e.target.value.trim();
            send(null, { kind: m.kind, text_only: true, [field]: m[field] }, `${at} ${saved} 저장했어요`);
        },
    }));
    // 교시: 그날 우리 반 수업을 눌러 고름. 지각은 '까지', 조퇴는 '부터' 하나만, 결과는 여러 개.
    // 시간표가 없거나 다른 말이 적혀 있으면 글로 (12-28 가9, 지각·조퇴는 나이스 출결 준비)
    const periodRow = m => {
        const box = el('div.att-periods');
        const draw = lessons => {
            const picks = periodPicks(m.kind, m.periods, lessons);
            const [ask, write] = PERIOD_ASK[m.kind];
            if (!picks) return void clear(box, text(m, 'periods', write, 20, '교시를'));
            clear(box, el('div.field', el('span', ask), el('div.chips', { role: 'group', 'aria-label': `${KIND_NAME[m.kind]} 교시` }, picks.map(c =>
                el(`button.chip${c.on ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(c.on), dataset: { f: `${m.kind}-${c.key}` },
                    onclick: () => send(`${m.kind}-${c.key}`, { kind: m.kind, text_only: true, periods: c.next }, `${at} 교시를 저장했어요`) }, c.label)))));
        };
        const now = dayLessonsNow(day);
        draw(now);
        dayLessons(day).then(l => { if (l !== now) draw(l); });
        return box;
    };
    return [
        el('div.field', el('span', '출결 (누르면 바로 적용)'), el('div.seg', { role: 'group', 'aria-label': '출결' }, kinds)),
        ...marks.flatMap(m => [typeRow(m),
            PERIOD_ASK[m.kind] && periodRow(m),
            m.kind !== 'absent' && text(m, 'note', '메모 (선택)', 200)]),
        marks.some(m => m.kind === 'absent') ? el('p.small.muted', '결석은 결석계와 이어져 있어요. 이어진 날은 한 장으로 묶여요.')
            : hasPass && !marks.some(m => m.kind === 'early') && el('p.small.muted', '조퇴증이 있어 이미 조퇴로 세요. 종류를 남기려면 [조퇴]를 누르세요.'),
    ];
}

function drawDetail(box, student, day, entries, row) {
    const base = { student_number: student.student_number, student_name: student.student_name, date: day };
    const passes = entries.filter(e => e.src === 'pass');
    const earlyPass = passes.find(e => e.kind === 'early');
    const absence = entries.find(e => e.src === 'absence');
    const form = el('div.att-detail-form', checkForm(student, day, entries.filter(e => e.src !== 'pass'), base, !!earlyPass));

    // 증: 눌러서 열기, 외출은 복귀 확인 (증의 상태·사유는 따로 불러옴)
    const passBox = el('ul.att-detail-list');
    for (const e of passes) {
        const li = el('li', el('button.linkish', { onclick: guarded(async () => openPass(await api.get(`/api/passes/${e.id}`))) }, entryText(e)));
        passBox.append(li);
        // 출석부에서도 조퇴증을 취소할 수 있게 그 증 옆에 (출결 단추는 체크만 풀고 증은 남김, 0.6.30)
        if (e === earlyPass) li.append(cancelBtn(e));
        guarded(async () => {
            const p = await api.get(`/api/passes/${e.id}`);
            if (p.reason) li.append(el('span.muted', ` · ${p.reason}`));
            if (p.kind === 'out') li.append(p.status === 'returned'
                ? el('span.att-ok', ` · 복귀함 ${(p.returned_at || '').slice(11, 16)}`)
                : el('button.btn.small', { onclick: guarded(async () => {
                    await api.patch(`/api/passes/${p.id}`, { status: 'returned' });
                    toast(`${student.student_name} 복귀 확인`);
                    emit('data-changed');
                    emit('passes-changed');
                }) }, '복귀 확인'));
        })();
    }
    const n = monthCounts(row);
    const phone = store.students.find(s => s.name === student.student_name && s.number === student.student_number)?.parent_phone;
    clear(box,
        el('div.att-detail-head',
            el('h2', `${whoOf(student)} · ${dayText(day)}`),
            el('button.icon-btn', { title: '닫기 (Esc)', 'aria-label': '닫기', onclick: closeDetail }, '✕')),
        entries.length
            ? el('div.att-detail-now',
                entries.filter(e => e.src !== 'pass').map(e => el('p', e.src === 'absence'
                    ? el('button.linkish', { onclick: guarded(() => openAbsenceById(e.id)) }, entryText(e))
                    : entryText(e))),
                passBox)
            : el('p.muted', '기록 없음 (출석)'),
        form,
        el('div.att-detail-acts',
            el('span.small.muted', '새로 쓰기'),
            el('div.row',
                !earlyPass && el('button.btn', { onclick: () => passFor(student, day, 'early') }, '조퇴증'),
                el('button.btn', { onclick: () => passFor(student, day, 'out') }, '외출증'),
                absence
                    ? el('button.btn', { onclick: guarded(() => openAbsenceById(absence.id)) }, '결석계 열기')
                    : el('button.btn', { onclick: () => absenceFor(student, day) }, '결석계'))),
        el('dl.att-detail-month',
            el('dt', '이번 달'), el('dd', [...STAT_KINDS.slice(0, 3), ['result', '결과'], STAT_KINDS[3]].map(([k, name]) => `${name}\u00a0${n[k]}일`).join(' · ')),
            phone && el('dt', '보호자'), phone && el('dd', phone)));
    const back = refocus && box.querySelector(`[data-f="${refocus}"]`);
    if (back) {
        back.focus({ preventScroll: true });
        if (picked && back.type === 'text' && back.value === picked.value) back.setSelectionRange(...picked.at);
    }
}

function openDetail(student, day) {
    if (!lastData) return;
    detail = { key: keyOf(student), day };
    const wrap = document.querySelector('.att-reg');
    const box = document.querySelector('.att-detail');
    if (!wrap || !box) return;
    wrap.classList.add('with-detail');
    document.querySelectorAll('.reg-cell.sel').forEach(c => c.classList.remove('sel'));
    wrap.querySelector(`.reg-cell[data-key="${CSS.escape(detail.key)}"][data-day="${day}"]`)?.classList.add('sel');
    const row = lastData.cells[detail.key] || {};
    drawDetail(box, student, day, row[day] || [], row);
}

// ---------------------------------------------------------------- 오른쪽 클릭 메뉴
let menuEl = null;
function closeMenu() {
    menuEl?.remove();
    menuEl = null;
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', menuKey, true);
}
const outside = e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); };
const menuKey = e => { if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); } };

function openMenu(x, y, student, day, entries) {
    closeMenu();
    const base = { student_number: student.student_number, student_name: student.student_name, date: day };
    const absence = entries.find(e => e.src === 'absence');
    const hasMark = entries.some(e => e.src !== 'pass');
    const item = (label, fn, cls = '') => el(`button.att-menu-item${cls}`, { type: 'button', role: 'menuitem', onclick: () => { closeMenu(); fn(); } }, label);
    const at = `${student.student_name} ${dayText(day)}`;
    const mark = kind => guarded(() => sendRegister({ ...base, kind }, `${at} ${josa(KIND_NAME[kind], '로')} 체크했어요`));
    menuEl = el('div.att-menu', { role: 'menu' },
        el('div.att-menu-title', `${whoOf(student)} · ${dayText(day)}`),
        item('조퇴증 쓰기', () => passFor(student, day, 'early')),
        item('외출증 쓰기', () => passFor(student, day, 'out')),
        absence ? item('결석계 열기', guarded(() => openAbsenceById(absence.id))) : item('결석계 쓰기', () => absenceFor(student, day)),
        el('hr'),
        item('결석으로 체크', mark('absent')),
        item('지각으로 체크', mark('late')),
        item('결과로 체크', mark('result')),
        hasMark && item('체크 지우기', guarded(() => sendRegister({ ...base, kind: 'clear' }, `${at} 체크를 지웠어요`))),
        el('hr'),
        item('자세히 (옆 칸)', () => openDetail(student, day)));
    document.body.append(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 8))}px`;
    menuEl.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 8))}px`;
    menuEl.querySelector('.att-menu-item')?.focus();
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', menuKey, true);
}

// 화살표로 칸 옮기기 (Enter = 옆 칸 열기)
function arrowMove(e) {
    const dirs = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const d = dirs[e.key];
    const td = e.target.closest?.('.reg-cell');
    if (!d || !td) return;
    const tr = td.parentElement;
    const rows = [...tr.parentElement.children];
    const col = [...tr.children].indexOf(td);
    const next = rows[rows.indexOf(tr) + d[0]]?.children[col + d[1]];
    if (next?.classList.contains('reg-cell')) {
        e.preventDefault();
        next.querySelector('button')?.focus();
    }
}

// ---------------------------------------------------------------- 표
// onMonth(key): 주를 넘기다 다른 달로 가면 attendance.js 가 그 달을 불러옴
export function renderRegister(pane, { onMonth } = {}) {
    const box = el('div.att-table-box');
    // 표 바로 위에 표기 설명을 실제 칸과 같은 모양으로 (0.6.20)
    const chip = (kind, ch, label) => el('span.reg-key', el('span', { className: `reg-mark k-${kind}` }, ch), label);
    const legend = el('div.reg-legend-bar',
        chip('absent', '결', '결석'), chip('late', '지', '지각'), chip('early', '조', '조퇴'), chip('result', '과', '결과'), chip('out', '외', '외출'),
        el('span.reg-key', el('span.reg-mark.k-absent.draft', '결'), '점선 = 결석계 작성 필요'),
        el('span.reg-key.muted', '작은 글자: 질 질병 · 인 인정 · 기 기타 · 미 미인정 · ? 미정'),
        el('span.spacer'),
        el('span.reg-key.muted', '칸을 누르면 옆에서 체크하고 증·결석계도 써요'));
    const checkBox = el('div');   // 자동 자료 점검: 어긋나거나 살펴볼 것이 있을 때만 한 줄 (0.6.30)
    const side = el('aside.att-detail', { 'aria-label': '고른 칸 자세히' });
    const wrap = el('div.att-reg', box, side);
    pane.append(legend, checkBox, wrap);
    const selectedMonth = passesMonth();
    const request = ++registerRequest;
    const paint = data => {
        // 0.6.177: 위 👥 아이콘을 찾게 하지 않고 빈 화면 가운데에 주 단추 하나 (UI-RULES 빈 화면)
        if (!data.students.length) return clear(box, el('div.empty',
            el('p', '아직 학생 명단이 없어요. 명단을 넣으면 출석부가 만들어져요.'),
            el('button.btn.primary', { type: 'button', onclick: openRoster }, icon('users'), '학생 명단 넣기')));
        if (!data.days.length) return clear(box, el('p.empty', '이 달에는 수업일이 없습니다.'));
        const draw = () => {
            const today = todayIso();
            const offDay = data.off_day || [];
            const days = visibleDays(data.days);
            const week = scope === 'week';
            const fresh = expanding ? new Set(data.days.filter(d => mondayOf(d) !== weekOf)) : new Set();
            const order = new Map(data.days.map((d, i) => [d, i]));
            const fold = folding;
            expanding = false;
            folding = false;
            // 주 넘기기: 달 끝을 넘으면 다음·전 달을 불러옴
            const month = monthKey(data.days[0]);
            const goWeek = (day, target) => {
                weekOf = mondayOf(day);
                if (target === month || !onMonth) draw();
                else onMonth(target);
            };
            const stepWeek = n => {      // 통째로 쉬는 주는 건너뜀
                const next = n > 0 ? data.days.find(d => mondayOf(d) > weekOf) : data.days.findLast(d => mondayOf(d) < weekOf);
                if (next) return goWeek(next, month);
                const edge = n > 0 ? `${monthKey(addDays(`${month}-28`, 4))}-01` : addDays(`${month}-01`, -1);
                goWeek(edge, monthKey(edge));      // 달에 걸친 주(11/30~12/4)는 두 달에서 나눠 보임
            };
            // [이번 주]로 가면 보일 주: 이번 주가 통째로 쉬면 바로 앞 수업 주
            const thisWeek = monthKey(today) !== month ? today : data.days.findLast(d => mondayOf(d) <= mondayOf(today)) || data.days[0];
            const setScope = next => {
                scope = next;
                try { localStorage.setItem(SCOPE_KEY, scope); } catch { /* 기억만 못 함 */ }
                // 보기 바꿈 움직임(UI-RULES 움직임과 손맛): 펼치면 새 날짜 칸이 왼쪽부터 차례로, 접으면 표가 살짝 나타남. 동작 줄이기 PC 는 CSS 가 끔
                expanding = next === 'month';
                folding = next === 'week';
                draw();
            };
            const first = days[0], last = days[days.length - 1];
            const md = iso => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}`;
            // 12-11 선생님 "한 달로 펼치기가 잘 안 보임": 작은 글자 단추 대신, 지금 어느 쪽인지 보이는 두 칸 고르기를 맨 앞에
            const bar = el('div.reg-scope',
                el('span.seg.reg-expand', { role: 'group', 'aria-label': '출석부 보기 범위', title: '이번 주만 넓게 보기 / 이 달 날짜를 모두 보기' },
                    el('button', { type: 'button', className: week ? 'on' : '', 'aria-pressed': String(week), onclick: () => week || setScope('week') }, '이번 주만'),
                    el('button', { type: 'button', className: week ? '' : 'on', 'aria-pressed': String(!week), onclick: () => week && setScope('month') }, '한 달 전체')),
                week && el('span.reg-week-nav',
                    el('button.btn.small', { type: 'button', title: '지난주', onclick: () => stepWeek(-1) }, '◀'),
                    el('b', `${md(first)} ~ ${md(last)}`),
                    el('button.btn.small', { type: 'button', title: '다음 주', onclick: () => stepWeek(1) }, '▶'),
                    mondayOf(thisWeek) !== weekOf && el('button.btn.small', { type: 'button', onclick: () => goWeek(today, monthKey(today)) }, '이번 주')),
                el('span.spacer'));
            clear(box, offDay.length > 0 && el('p.small', { style: 'margin: 0 0 8px; color: var(--danger)' },
                `수업일이 아닌 날(주말·휴업일)에 쓴 증 ${offDay.length}건은 표에 칸이 없어 따로 적습니다 (합계에는 들어갑니다). 날짜를 잘못 썼다면 위 '증' 칩에서 열어 고치세요: `,
                offDay.map(p => `${dayLabel(p.date, false)} ${p.student_number ?? ''}번 ${KIND_NAME[p.kind]}증${p.time ? ' ' + p.time : ''}`).join(', ')),
            bar,
            el('div.att-wrap.reg-wrap', el('table', { className: `tbl reg-table ${week ? 'week' : 'month'}${fold ? ' reg-fold' : ''}`, onkeydown: arrowMove },
                el('thead', el('tr',
                    el('th.col-no', '번호'), el('th.col-name', '이름'),
                    days.map(day => {
                        const d = new Date(`${day}T00:00:00`);
                        return el('th', { className: `reg-day${day === today ? ' today' : ''}${fresh.has(day) ? ' reg-new' : ''}`, title: day, style: fresh.has(day) ? `--i: ${order.get(day)}` : null },
                            week ? `${d.getMonth() + 1}/${d.getDate()}` : String(d.getDate()), el('small', WEEK[d.getDay()]));
                    }),
                    STAT_KINDS.map(([k, name], i) => el('th', { className: `reg-stat-h k-${k}${i === 0 ? ' first' : ''}`, title: `이달 ${name} 날 수` }, name, el('small', '이달(일)'))))),
                el('tbody', data.students.map(s => {
                    const row = data.cells[keyOf(s)] || {};
                    return el('tr', { className: s.student_number != null ? `reg-row-${s.student_number}` : '' },
                        el('td.col-no', s.student_number ?? '—'), el('td.col-name', s.student_name),
                        days.map(day => {
                            const entries = row[day] || [];
                            // 칸 바탕도 종류 색으로 옅게 (결석 > 조퇴 > 외출 순, 0.6.31)
                            const main = ['absent', 'early', 'out'].find(k => entries.some(e => e.kind === k
                                && !(e.src === 'mark' && e.kind === 'early' && !e.no_pass)));
                            return el('td', {
                                className: `reg-cell${day === today ? ' today' : ''}${main ? ' has-' + main : ''}${fresh.has(day) ? ' reg-new' : ''}`,
                                style: fresh.has(day) ? `--i: ${order.get(day)}` : null,
                                dataset: { key: keyOf(s), day },
                            }, el('button', {
                                type: 'button', title: `${s.student_name} ${day}${entries.length ? ' · ' + entries.map(entryText).join(' / ') : ''}`,
                                onclick: () => openDetail(s, day),
                                oncontextmenu: e => {
                                    e.preventDefault();
                                    const r = e.currentTarget.getBoundingClientRect();
                                    // 키보드 메뉴 키는 좌표가 0 → 칸 아래에
                                    openMenu(e.clientX || r.left, e.clientY || r.bottom, s, day, entries);
                                },
                            }, cellNode(entries)));
                        }),
                        statCells(row));
                })))));
            // 다시 그렸으면(저장 뒤 등) 열려 있던 칸을 새 내용으로
            if (detail) {
                const s = data.students.find(x => keyOf(x) === detail.key);
                if (s && days.includes(detail.day)) openDetail(s, detail.day);
                else closeDetail();
            }
        };
        draw();
    };
    if (lastData?.month === selectedMonth) paint(lastData);
    else box.append(el('p.muted', '출석부를 불러오는 중…'));
    guarded(async () => {
        const data = await api.get(`/api/attendance/register?month=${encodeURIComponent(selectedMonth)}`);
        if (request !== registerRequest) return;
        lastData = { ...data, month: selectedMonth };
        autoCheck(checkBox, selectedMonth, true);
        await readyToRedraw();      // 받는 사이에 쓰기 시작한 글도 지우지 않음
        if (request !== registerRequest) return;
        paint(lastData);
        refocus = '';
    })();
}

// Esc 로 옆 칸 닫기 (팝업이 떠 있으면 팝업이 먼저)
document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && detail && !document.querySelector('.modal-back') && !menuEl
        && document.querySelector('.att-reg.with-detail')?.offsetParent) {
        if (sideBox().contains(document.activeElement)) document.activeElement.blur();     // 쓰던 글은 저장하고 닫음
        closeDetail();
    }
});
