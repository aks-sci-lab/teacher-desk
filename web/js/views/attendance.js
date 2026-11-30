// 출결 메뉴에서 출석부, 조퇴·외출, 결석계, 월별 통계를 함께 제공
import { api } from '../api.js';
import { el, clear, guarded, modal, monthNav, monthKey, toast, todayIso, dayLabel } from '../ui.js';
import { registerView, openTab, refreshSide, findTab, on, emit } from '../shell.js';
import { renderPassesSide, openForm, openPass, passesMonth, setPassesMonth } from './passes.js';
import { renderAbsenceSide, openAbsenceForm, openAbsenceById } from './absence.js';

const SECTIONS = [
    { id: 'register', label: '출석부' },
    { id: 'passes', label: '조퇴·외출' },
    { id: 'absences', label: '결석계' },
    { id: 'month', label: '월별 통계' },
];
let section = 'passes';
// 기준 월은 왼쪽 조퇴·외출 목록의 ◀ 월 ▶ 과 같은 값 (passes.js 가 가짐)
let latestReport = null;
let reportRequest = 0;

// 조퇴·외출 첫 화면: 오늘 나간 학생과 아직 안 돌아온 외출 (빈 화면 대신, 0.6.20)
function todayPasses() {
    const box = el('section.card.pass-today', el('h3', el('span', '오늘 조퇴·외출')), el('p.muted.small', '불러오는 중…'));
    guarded(async () => {
        const list = (await api.get(`/api/passes?date=${todayIso()}`)).filter(p => p.status !== 'cancelled');
        const away = list.filter(p => p.kind === 'out' && p.status !== 'returned');
        clear(box, el('h3', el('span', '오늘 조퇴·외출'), el('span.count', list.length)),
            away.length > 0 && el('p.pass-away', `아직 안 돌아온 외출 ${away.length}명: `, away.map(p => p.student_name).join(', ')),
            list.length
                ? el('ul.list', list.map(p => el('li', { onclick: () => openPass(p) },
                    el('span.ttl', `${p.student_number != null ? p.student_number + '번 ' : ''}${p.student_name}`),
                    el('span.meta', el('span', { className: `badge cat ${p.kind === 'out' ? 'cat-수업·평가' : 'cat-행사'}` }, p.kind === 'out' ? '외출' : '조퇴'),
                        el('span', (p.time_out || '') + (p.time_return ? `~${p.time_return}` : '')),
                        p.kind === 'out' && el('span', p.status === 'returned' ? '복귀함' : '복귀 전')))))
                : el('p.muted.small', '오늘 발급한 조퇴증·외출증이 없습니다.'));
    })();
    return box;
}

function openAttendance() {
    const selected = SECTIONS.find(item => item.id === section);
    openTab({
        id: 'attendance',
        menu: true,
        title: selected.label,
        refresh: true,
        render(pane) {
            pane.append(el('h1', selected.label));
            if (section === 'passes') {
                pane.append(
                    // 새로 쓰는 단추는 왼쪽 목록 위에만 (같은 단추가 두 번 보이지 않게, 0.6.20)
                    el('p.sub', '왼쪽 목록에서 발급 기록을 누르면 열립니다. 새로 쓰려면 왼쪽 위 [+ 조퇴증]·[+ 외출증]을 누르세요.'));
                pane.append(todayPasses());
                return;
            }
            if (section === 'absences') {
                pane.append(
                    el('p.sub', '왼쪽 목록에서 결석계를 누르면 열립니다. 새로 쓰려면 왼쪽 위 [+ 결석계]를 누르세요.'));
                return;
            }
            if (section === 'register') return renderRegister(pane);
            renderMonthlyReport(pane);
        },
    });
}

function selectSection(id) {
    section = id;
    reportRequest++;
    refreshSide();
    openAttendance();
}

function renderSide(body, actions) {
    body.append(el('div.seg.attendance-sections', SECTIONS.map(item =>
        el('button', {
            className: item.id === section ? 'on' : '',
            type: 'button',
            onclick: () => item.id !== section && selectSection(item.id),
        }, item.label))));
    if (section === 'passes') renderPassesSide(body, actions);
    else if (section === 'absences') renderAbsenceSide(body, actions);
    else {
        if (section === 'register') body.append(el('p.small.muted.reg-legend',
            '칸을 눌러 결석·지각·조퇴·결과를 체크합니다. 결석은 결석계 초안이 함께 생깁니다. 표기 설명은 오른쪽 표 위에 있습니다.'));
        body.append(monthNav(`${passesMonth()}-01`, guarded(async iso => {
            await setPassesMonth(monthKey(iso));
            latestReport = null;
            reportRequest++;
            refreshSide();
            openAttendance();
        })));
    }
}

const typeLabel = type => type;
// 표·CSV 의 결석 종류 순서는 나이스와 같게: 질병·미인정·기타, 그다음 출석인정·미정 (0.6.31, 선생님 "표 레이블이 어색해")
const TYPE_ORDER = ['질병', '미인정', '기타', '출석인정', '미정'];
const orderedTypes = report => TYPE_ORDER.filter(t => t in report.totals.absence_days)
    .concat(Object.keys(report.totals.absence_days).filter(t => !TYPE_ORDER.includes(t)));
// 결석 합계에 출석인정을 넣을지 (0.6.31, 선생님 "체크박스에서 표시하거나 표시하지 않거나"). 기본은 나이스처럼 뺌, 이 PC 에 기억
const SUM_KEY = 'desk.attendance.sumWithRecognized';
let sumWithRecognized = false;
try { sumWithRecognized = localStorage.getItem(SUM_KEY) === '1'; } catch { /* 저장소를 못 쓰면 기본값 */ }
const sumTypes = types => types.filter(t => sumWithRecognized || t !== '출석인정');
const absenceSum = (row, types) => sumTypes(types).reduce((n, t) => n + (row.absence_days[t] || 0), 0);
const TYPE_TIP = { '미정': '종류를 아직 정하지 않은 결석 (출석부에서 체크해 만든 결석계 초안)', '출석인정': '출석으로 인정하는 결석' };

function csvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function downloadCsv(report) {
    const types = orderedTypes(report);
    const header = ['번호', '이름', ...types.map(type => `결석 ${typeLabel(type)}(일)`),
        sumWithRecognized ? '결석 합계(일, 출석인정 포함)' : '결석 합계(일, 출석인정 뺌)', '지각(회)', '조퇴(회)', '결과(회)', '외출(회)', '결석계(장)'];
    const lines = [
        header,
        ...report.rows.map(row => [
            row.student_number ?? '', row.student_name,
            ...types.map(type => row.absence_days[type]),
            absenceSum(row, types), row.late_count, row.early_count, row.result_count,
            row.out_count, row.absence_forms,
        ]),
        [
            '합계', '',
            ...types.map(type => report.totals.absence_days[type]),
            absenceSum(report.totals, types), report.totals.late_count,
            report.totals.early_count, report.totals.result_count,
            report.totals.out_count, report.totals.absence_forms,
        ],
    ].map(row => row.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', lines], { type: 'text/csv;charset=utf-8' }));
    const link = el('a', { href: url, download: `출결-${report.month}.csv` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 조퇴 숫자가 조퇴·외출 목록의 '조퇴 n건'(발급한 증만)과 다를 수 있어 나눠서 보여 줌 (0.6.18)
function earlyNote(t) {
    const parts = [];
    if (t.early_mark) parts.push(`조퇴 ${t.early_count}건 = 조퇴증 ${t.early_pass}건 + 증 없이 출석부에 체크한 조퇴 ${t.early_mark}건`);
    if (t.off_day_passes) parts.push(`수업일이 아닌 날(주말·휴업일)에 쓴 증 ${t.off_day_passes}건 포함 — 출석부 표에는 칸이 없습니다`);
    if (t.overlap_days) parts.push(`결석계 두 장에 같이 들어 있는 날 ${t.overlap_days}일은 한 번만 셌습니다 — 결석계 탭에서 겹친 결석계를 확인하세요`);
    return parts.length ? el('p.small.muted', parts.join(' · ')) : null;
}

function renderReportRows(report) {
    const types = orderedTypes(report);
    // 0 은 흐린 '–', 0 이 아니면 눌러서 날짜·사유를 보는 작은 단추 (숫자는 가운데 정렬)
    const numberCell = (tag, count, students, metric, label, type = null, cls = '') =>
        el(tag, { className: `num${cls ? ' ' + cls : ''}` }, count ? el('button.num-btn', {
            title: `${label} 날짜·사유 보기`,
            onclick: () => openDetails(report.month, students, metric, label, type),
        }, count) : el('span.zero', '–'));
    // 머리줄 (0.6.31): 결석(일) | 지각·조퇴·결과(회, 나이스 순서) | 외출(회)·결석계(장)
    const cells = (tag, row, students) => [
        ...types.map(type => numberCell(tag, row.absence_days[type], students, 'absence_days', `${type} 결석`, type)),
        numberCell(tag, absenceSum(row, types), students, 'absence_days', '결석 합계', sumTypes(types), 'sum-col'),
        numberCell(tag, row.late_count, students, 'late_count', '지각', null, 'group-start'),
        numberCell(tag, row.early_count, students, 'early_count', '조퇴'),
        numberCell(tag, row.result_count, students, 'result_count', '결과'),
        numberCell(tag, row.out_count, students, 'out_count', '외출', null, 'group-start'),
        numberCell(tag, row.absence_forms, students, 'absence_forms', '결석계'),
    ];
    return el('div.att-wrap', el('table.tbl.att-table',
        el('thead',
            el('tr',
                el('th', { rowSpan: 2, className: 'col-no' }, '번호'), el('th', { rowSpan: 2, className: 'col-name' }, '이름'),
                el('th', { colSpan: types.length + 1, className: 'group' }, '결석 (일)'),
                el('th', { colSpan: 3, className: 'group group-start' }, '지각·조퇴·결과 (회)'),
                el('th', { colSpan: 2, className: 'group group-start' }, '기타')),
            el('tr',
                types.map(type => el('th.num', { title: TYPE_TIP[type] || '' }, typeLabel(type))),
                el('th.num.sum-col', { title: sumWithRecognized ? '출석인정 결석도 더한 합계' : '출석인정 결석은 뺀 합계 (나이스와 같음)' },
                    sumWithRecognized ? '합계' : '합계*'),
                el('th.num.group-start', '지각'), el('th.num', '조퇴'),
                el('th.num', { title: '수업 일부에 빠진 것 (결과)' }, '결과'),
                el('th.num.group-start', { title: '외출증을 발급한 횟수' }, '외출(회)'),
                el('th.num', { title: '이 달에 걸친 결석계 장 수' }, '결석계(장)'))),
        el('tbody',
            report.rows.map(row => el('tr',
                el('td.col-no', row.student_number ?? '—'), el('td.col-name', row.student_name),
                cells('td', row, [row]))),
            el('tr.total',
                el('th.col-no', ''), el('th.col-name', '합계'),
                cells('th', report.totals, report.rows)))));
}

function openDetails(month, students, metric, label, type) {
    const details = students.flatMap(student => student.details[metric]
        .filter(detail => !type || (Array.isArray(type) ? type.includes(detail.kind) : detail.kind === type))
        .map(detail => ({ ...detail, number: student.student_number, name: student.student_name })))
        .sort((a, b) => a.date.localeCompare(b.date) || (a.number ?? 1000) - (b.number ?? 1000));
    const who = students.length === 1 ? students[0].student_name : '전체';
    // 탭이 아니라 팝업 (Esc·바깥을 누르면 닫힘)
    modal({
        title: `${who} · ${label}`, wide: true,
        body: el('div',
            el('p.sub', `${month} · ${details.length}건`),
            details.length
                ? el('table.tbl',
                    el('thead', el('tr', ['날짜', '번호', '이름', '종류', '사유'].map(text => el('th', text)))),
                    el('tbody', details.map(detail => el('tr',
                        el('td', `${detail.date}${detail.time ? ' ' + detail.time : ''}`),
                        el('td', detail.number ?? '—'), el('td', detail.name),
                        el('td', detail.kind), el('td', detail.reason || '기록 없음')))))
                : el('p.muted', '내역이 없습니다.')),
    });
}

function renderMonthlyReport(pane) {
    const reportBox = el('div');
    const exportButton = el('button.btn', {
        disabled: !latestReport,
        onclick: () => latestReport && downloadCsv(latestReport),
    }, 'CSV 내려받기');
    const checkBox = el('div');
    const reload = guarded(async () => {
        const selectedMonth = passesMonth();
        const request = ++reportRequest;
        clear(checkBox);
        exportButton.disabled = true;
        latestReport = null;
        clear(reportBox, el('p.muted', `${selectedMonth} 출결을 불러오는 중…`));
        const report = await api.get(`/api/attendance/month?month=${encodeURIComponent(selectedMonth)}`);
        if (request !== reportRequest || selectedMonth !== passesMonth()) return;
        latestReport = report;
        exportButton.disabled = false;
        drawReport();
        autoCheck(checkBox, selectedMonth);
    });
    const sumToggle = el('label.small', { style: 'display: inline-flex; gap: 6px; align-items: center; margin-left: 8px' },
        el('input', { type: 'checkbox', checked: sumWithRecognized, onchange: e => {
            sumWithRecognized = e.target.checked;
            try { localStorage.setItem(SUM_KEY, sumWithRecognized ? '1' : '0'); } catch { /* 기억만 못 함 */ }
            drawReport();
        } }), '결석 합계에 출석인정 넣기');
    const drawReport = () => {
        if (!latestReport) return;
        clear(reportBox,
            el('p.sub', `${latestReport.month} · 결석은 주말·학사일정 공휴일·휴업일을 제외합니다. 취소된 증은 집계하지 않습니다. 숫자를 누르면 날짜·사유가 나옵니다.`
                + (sumWithRecognized ? '' : ' 합계*는 출석인정을 뺀 결석일입니다 (나이스와 같음).')),
            earlyNote(latestReport.totals),
            latestReport.rows.length ? renderReportRows(latestReport) : el('p.empty', '집계할 출결 기록이 없습니다.'));
    };
    pane.append(el('div.row', el('button.btn', { onclick: reload }, '새로 고침'), exportButton, sumToggle), checkBox, reportBox);
    reload();
}

// 실제 자료 점검 (0.6.30): 통계·출석부를 열 때마다 자동으로, 이 PC 에 저장된 기록을 다시 세어 맞춰 봄
// (선생님 "자료 점검은 자동으로 하게해"). 모두 맞으면 한 줄, 살펴볼 것이 있으면 접어 두고, 어긋나면 펼쳐서 빨갛게.
let checkRequest = 0;
async function autoCheck(box, month, compact = false) {
    const request = ++checkRequest;
    let r;
    try {
        r = await api.get(`/api/attendance/check?month=${encodeURIComponent(month)}`);
    } catch (e) {
        return clear(box, el('p.small.muted', `자동 자료 점검을 하지 못했습니다: ${e.message}`));
    }
    if (request !== checkRequest || month !== passesMonth()) return;
    const bad = r.checks.filter(c => !c.ok);
    const detail = () => el('div',
        el('p.small.muted', `이 PC 의 기록: 증 ${r.counts.passes}건(취소 ${r.counts.cancelled}건) · 출석부 기록 ${r.counts.marks}개 · 결석계 ${r.counts.absences}건`),
        el('table.tbl', el('thead', el('tr', ['', '점검', '기록', '화면', '무엇을'].map(t => el('th', t)))),
            el('tbody', r.checks.map(c => el('tr', el('td', c.ok ? '✅' : '❌'), el('td', c.name),
                el('td.num', String(c.expected)), el('td.num', String(c.got)), el('td.small.muted', c.how))))),
        r.notes.length ? el('div', el('p', { style: 'margin: 10px 0 4px' }, el('b', '살펴볼 것')),
            el('ul.small', r.notes.map(n => el('li', { style: 'margin: 4px 0' }, n.text, ' ',
                n.open.map(o => el('button.btn.small', { style: 'margin: 2px 4px 2px 0', onclick: guarded(async () => {
                    if (o.kind === 'pass') openPass(await api.get(`/api/passes/${o.id}`));
                    else await openAbsenceById(o.id);
                }) }, o.label)),
                n.fix && el('button.btn.small', { onclick: guarded(async () => {
                    if (!window.confirm('결석인 날에 남은 지각·조퇴·결과 기록을 지울까요?\n(결석 기록과 결석계는 그대로 둡니다)')) return;
                    const res = await api.post('/api/attendance/check/fix', { month, fix: n.fix });
                    toast(`출석부 기록 ${res.removed}개를 정리했습니다`);
                    emit('absences-changed');   // 통계·출석부를 다시 그리며 점검도 다시 돎
                }) }, '정리하기'))))) : null);
    if (!r.ok) {
        const msg = `❌ 자동 자료 점검: ${r.month} 통계가 저장된 기록과 ${bad.length}곳 어긋납니다 (${bad.map(c => c.name).join(', ')})`;
        // 통계 셈과 저장된 기록이 다르면 앱(코드) 문제 → 이름 없는 숫자만 복사해 알려 주면 고침
        const report = `${msg}\n` + r.checks.map(c => `${c.ok ? '✅' : '❌'} ${c.name}: 기록 ${c.expected} / 화면 ${c.got}`).join('\n');
        return clear(box, el('div.card', { style: 'margin: 8px 0; padding: 10px 14px; border: 1px solid var(--danger)' },
            el('b', { style: 'color: var(--danger)' }, msg),
            el('p.small', '저장된 기록이 아니라 앱의 셈이 틀린 것입니다. [결과 복사]를 눌러 Claude 에게 붙여 주시면 고칩니다 (이름 없이 숫자만 복사됩니다).',
                ' ', el('button.btn.small', { onclick: guarded(async () => {
                    await navigator.clipboard.writeText(report);
                    toast('점검 결과를 복사했습니다');
                }) }, '결과 복사')),
            compact ? null : detail()));
    }
    if (compact && !r.notes.length) return clear(box);
    const more = el('div');
    const toggle = el('button.btn.small', { onclick: () => {
        const open = !more.firstChild;
        clear(more, open ? detail() : null);
        toggle.textContent = open ? '접기' : (r.notes.length ? `살펴볼 것 ${r.notes.length}개 보기` : '자세히');
    } }, r.notes.length ? `살펴볼 것 ${r.notes.length}개 보기` : '자세히');
    clear(box, el('div', { style: 'margin: 6px 0' },
        el('p.small', { style: 'margin: 0; display: flex; gap: 8px; align-items: center; flex-wrap: wrap' },
            `✅ 자동 자료 점검: ${r.month} 통계가 저장된 기록과 모두 맞습니다` + (r.notes.length ? ' · 다만 살펴볼 자료가 있습니다' : ''),
            toggle),
        more));
}

// ---------------------------------------------------------------- 출석부 (0.5.95)
const KIND_CHAR = { absent: '결', late: '지', early: '조', result: '과', out: '외' };
const KIND_NAME = { absent: '결석', late: '지각', early: '조퇴', result: '결과', out: '외출' };
const TYPE_CHAR = { '질병': '질', '출석인정': '인', '기타': '기', '미인정': '미', '미정': '?' };
const TYPE_NAME = { '질병': '질병', '출석인정': '인정', '기타': '기타', '미인정': '미인정', '미정': '미정' };
const WEEK = '일월화수목금토';
let registerRequest = 0;

function entryText(e) {
    if (e.src === 'absence') return `결석(${TYPE_NAME[e.type]}) · 결석계 ${e.serial}${e.draft ? ' · 작성 필요' : (e.status === 'printed' ? ' · 인쇄함' : ' · 작성 완료')}`;
    if (e.src === 'pass') return `${KIND_NAME[e.kind]}증 ${e.serial}${e.time ? ' ' + e.time : ''}`;
    return `${TYPE_NAME[e.type]} ${KIND_NAME[e.kind]}${e.periods ? ` (${e.periods}교시)` : ''}${e.no_pass ? ' · 증 없음' : ''}${e.note ? ' · ' + e.note : ''}`;
}

function cellNode(entries) {
    // 증이 있는 날의 조퇴 체크는 증 하나만 보여 줌
    const shown = entries.filter(e => !(e.src === 'mark' && e.kind === 'early' && !e.no_pass));
    return shown.map(e => el('span', {
        className: `reg-mark k-${e.kind}${e.draft ? ' draft' : ''}${e.no_pass ? ' no-pass' : ''}`,
    }, KIND_CHAR[e.kind], e.type ? el('sup', TYPE_CHAR[e.type]) : null, e.no_pass ? el('sup', '!') : null));
}

async function sendRegister(change) {
    try {
        await api.post('/api/attendance/register', change);
    } catch (e) {
        if (e.status !== 409) throw e;
        if (!window.confirm(`${e.message}\n계속할까요?`)) return false;
        await api.post('/api/attendance/register', { ...change, force: true });
    }
    emit('absences-changed');
    emit('passes-changed');
    return true;
}

function openCell(student, day, entries) {
    const d = new Date(`${day}T00:00:00`);
    const who = `${student.student_number != null ? student.student_number + '번 ' : ''}${student.student_name}`;
    const base = { student_number: student.student_number, student_name: student.student_name, date: day };
    const current = entries.find(e => e.src !== 'pass') || null;
    const pass = entries.find(e => e.src === 'pass' && e.kind === 'early');
    const state = {
        kind: current ? current.kind : (pass ? 'early' : 'absent'),
        type: current?.type || '미정',
        periods: current?.periods || '', note: current?.note || '',
    };
    const box = el('div.reg-pop');
    let dlg;
    const draw = () => {
        const seg = (items, key) => el('div.seg', items.map(([value, label]) => el('button', {
            type: 'button', className: state[key] === value ? 'on' : '',
            onclick: () => { state[key] = value; draw(); },
        }, label)));
        clear(box,
            entries.length
                ? el('ul.reg-now', entries.map(e => el('li', entryText(e))))
                : el('p.muted', '아직 기록이 없습니다 (출석).'),
            el('div.field', el('span', '출결'), seg([['absent', '결석'], ['late', '지각'], ['early', '조퇴'], ['result', '결과']], 'kind')),
            el('div.field', el('span', '종류 (나중에 정해도 됨)'), seg(Object.entries(TYPE_NAME), 'type')),
            state.kind === 'result' && el('label.field', el('span', '교시 (예: 3,4)'),
                el('input', { value: state.periods, maxLength: 20, oninput: e => { state.periods = e.target.value; } })),
            state.kind !== 'absent' && el('label.field', el('span', '메모 (선택)'),
                el('input', { value: state.note, maxLength: 200, oninput: e => { state.note = e.target.value; } })),
            state.kind === 'absent' && el('p.small.muted', '결석으로 저장하면 결석계 초안이 생기거나(이어진 날은 한 장으로) 늘어납니다. 사유는 결석계에서 씁니다.'),
            state.kind === 'early' && !pass && el('p.small.muted', '조퇴증 없이 기록만 남깁니다. 증이 필요하면 [조퇴증 발급]을 누르세요.'));
    };
    draw();
    const absence = entries.find(e => e.src === 'absence');
    dlg = modal({
        title: `${who} · ${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`,
        body: box,
        actions: [
            el('button.btn.primary', { onclick: guarded(async () => {
                const ok = await sendRegister({ ...base, kind: state.kind, type: state.type, periods: state.periods, note: state.note });
                if (ok) dlg.close();
            }) }, '저장'),
            entries.some(e => e.src !== 'pass') && el('button.btn', { onclick: guarded(async () => {
                if (await sendRegister({ ...base, kind: 'clear' })) dlg.close();
            }) }, '지우기'),
            absence && el('button.btn', { onclick: guarded(async () => { dlg.close(); await openAbsenceById(absence.id); }) }, '결석계 열기'),
            // 증이 있는 날: 출석부에서도 증을 취소할 수 있게 ([지우기]는 체크만 풀고 증은 남기므로, 0.6.30)
            pass && el('button.btn.danger', { onclick: guarded(async () => {
                if (!window.confirm(`조퇴증 ${pass.serial} 의 발급을 취소할까요?\n통계·출석부에서 빠집니다 (기록은 '취소'로 남습니다).`)) return;
                await api.patch(`/api/passes/${pass.id}`, { status: 'cancelled' });
                dlg.close();
                emit('data-changed');
                emit('passes-changed');
            }) }, '조퇴증 취소'),
            !pass && el('button.btn', { onclick: () => {
                dlg.close();
                openForm({ kind: 'early', student_name: student.student_name, student_number: student.student_number, date: day });
            } }, '조퇴증 발급'),
        ].filter(Boolean),
    });
}

function renderRegister(pane) {
    const box = el('div', el('p.muted', '출석부를 불러오는 중…'));
    // 표 바로 위에 표기 설명을 실제 칸과 같은 모양으로 (예전엔 왼쪽 작은 글씨뿐, 0.6.20)
    const chip = (kind, ch, label) => el('span.reg-key', el('span', { className: `reg-mark k-${kind}` }, ch), label);
    const legend = el('div.reg-legend-bar',
        chip('absent', '결', '결석'), chip('late', '지', '지각'), chip('early', '조', '조퇴'), chip('result', '과', '결과'), chip('out', '외', '외출'),
        el('span.reg-key', el('span.reg-mark.k-absent.draft', '결'), '점선 = 결석계 작성 필요'),
        el('span.reg-key.muted', '작은 글자: 질 질병 · 인 인정 · 기 기타 · 미 미인정 · ? 미정'));
    const checkBox = el('div');   // 자동 자료 점검: 어긋나거나 살펴볼 것이 있을 때만 한 줄 (0.6.30)
    pane.append(el('p.sub', '수업일만 보입니다 (주말·학사일정 공휴일·휴업일 제외). 칸을 눌러 체크하고, 결석은 결석계와, 조퇴는 조퇴증과 이어집니다.'), legend, checkBox, box);
    const selectedMonth = passesMonth();
    const request = ++registerRequest;
    guarded(async () => {
        const data = await api.get(`/api/attendance/register?month=${encodeURIComponent(selectedMonth)}`);
        if (request !== registerRequest) return;
        autoCheck(checkBox, selectedMonth, true);
        if (!data.students.length) return clear(box, el('p.empty', '학생 명단이 없습니다. 조퇴·외출 → 위의 [학생 명단] 단추에서 넣으세요.'));
        if (!data.days.length) return clear(box, el('p.empty', '이 달에는 수업일이 없습니다.'));
        const today = todayIso();
        const keyOf = s => `${s.student_number ?? ''}|${s.student_name}`;
        const offDay = data.off_day || [];
        clear(box, offDay.length > 0 && el('p.small', { style: 'margin: 0 0 8px; color: var(--danger)' },
            `수업일이 아닌 날(주말·휴업일)에 쓴 증 ${offDay.length}건은 이 표에 칸이 없어 따로 적습니다 (월별 통계에는 들어갑니다). 날짜를 잘못 썼다면 조퇴·외출에서 고치세요: `,
            offDay.map(p => `${dayLabel(p.date, false)} ${p.student_number ?? ''}번 ${KIND_NAME[p.kind]}증${p.time ? ' ' + p.time : ''}`).join(', ')),
        el('div.att-wrap.reg-wrap', el('table.tbl.reg-table',
            el('thead', el('tr',
                el('th.col-no', '번호'), el('th.col-name', '이름'),
                data.days.map(day => {
                    const d = new Date(`${day}T00:00:00`);
                    return el('th', { className: `reg-day${day === today ? ' today' : ''}`, title: day },
                        String(d.getDate()), el('small', WEEK[d.getDay()]));
                }))),
            el('tbody', data.students.map(s => {
                const row = data.cells[keyOf(s)] || {};
                return el('tr',
                    el('td.col-no', s.student_number ?? '—'), el('td.col-name', s.student_name),
                    data.days.map(day => {
                        const entries = row[day] || [];
                        // 칸 바탕도 종류 색으로 옅게 (결석 > 조퇴 > 외출 순, 0.6.31)
                        const main = ['absent', 'early', 'out'].find(k => entries.some(e => e.kind === k
                            && !(e.src === 'mark' && e.kind === 'early' && !e.no_pass)));
                        return el('td', { className: `reg-cell${day === today ? ' today' : ''}${main ? ' has-' + main : ''}` }, el('button', {
                            type: 'button', title: `${s.student_name} ${day}${entries.length ? ' · ' + entries.map(entryText).join(' / ') : ''}`,
                            onclick: () => openCell(s, day, entries),
                        }, cellNode(entries)));
                    }));
            })))));
    })();
}

registerView({
    id: 'attendance', icon: '☑', label: '출결',
    renderSide,
    open: openAttendance,
});

on('passes-changed', () => {
    if (section === 'month' || section === 'register') {
        latestReport = null;
        reportRequest++;
        if (findTab('attendance')) findTab('attendance').rerender();
    }
});

on('absences-changed', () => {
    if (section === 'month' || section === 'register') {
        latestReport = null;
        reportRequest++;
        if (findTab('attendance')) findTab('attendance').rerender();
    }
});
