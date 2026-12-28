// 출결 '합계' 보기(월별 통계)와 자동 자료 점검 — 출결 한 화면(0.6.164)에서 attendance.js 를 나눔
import { api } from '../api.js';
import { el, clear, guarded, modal, toast, askConfirm, plainName } from '../ui.js';
import { emit } from '../shell.js';
import { openPass, passesMonth } from './passes.js';
import { openAbsenceById } from './absence.js';

let latestReport = null;
let reportRequest = 0;
// 달을 바꾸거나 자료가 바뀌면 지난 결과를 버림
export function resetReport() {
    latestReport = null;
    reportRequest++;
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
            row.student_number ?? '', plainName(row.student_name),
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
    if (t.overlap_days) parts.push(`결석계 두 장에 같이 들어 있는 날 ${t.overlap_days}일은 한 번만 셌습니다 — 위 '결석계' 칩에서 겹친 결석계를 확인하세요`);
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

export function renderMonthlyReport(pane) {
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
export async function autoCheck(box, month, compact = false) {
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
                    if (!(await askConfirm('결석인 날에 남은 지각·조퇴·결과 기록을 지울까요?\n(결석 기록과 결석계는 그대로 둡니다)', { title: '남은 기록 지우기', ok: '지우기', danger: true }))) return;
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
