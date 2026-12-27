// 결석계: 작성 → 미리보기 → 인쇄 → 기록
import { api } from '../api.js';
import { el, clear, toast, guarded, oneAtATime, todayIso, dayLabel, longDate, monthKey, dayHead, askConfirm, plainName } from '../ui.js';
import { refreshSide, on, emit, openPopup } from '../shell.js';
import { store } from '../store.js';
import { openForm, fitPreview, schoolDayOk } from './passes.js';
import { slipKindSeg } from './slipform.js';

const TYPE_LABELS = { '질병': '병결', '출석인정': '인정결', '기타': '기타결', '미인정': '미인정결' };
let absences = [];
let selectedDate = todayIso();   // 목록이 보여 주는 달 (새 결석계의 날짜 기본값으로는 쓰지 않음 — 늘 오늘)

async function loadDay() {
    absences = await api.get(`/api/absences?month=${monthKey(selectedDate)}`);
}

function absenceNode(a) {
    const s = store.settings;
    const cls = [s.grade && `${s.grade}학년`, s.class_no && `${s.class_no}반`].filter(Boolean).join(' ');
    const range = a.start_date === a.end_date
        ? longDate(a.start_date)
        : `${longDate(a.start_date)} ~ ${longDate(a.end_date)}`;
    return el('div.absence-paper',
        el('div.school', s.school_name || ''),
        el('h1', '결 석 계'),
        el('p.absence-note', '기본 양식 · 학교에서 별도로 정한 공식 서식이 있으면 해당 서식을 확인해 주세요.'),
        el('table',
            el('tbody',
                el('tr', el('th', '학 반'), el('td', `${cls || '　학년　반'}  ${a.student_number != null ? a.student_number + '번' : ''}`)),
                el('tr', el('th', '성 명'), el('td', plainName(a.student_name))),
                el('tr', el('th', '결석 기간'), el('td', range)),
                el('tr', el('th', '결석 종류'), el('td', TYPE_LABELS[a.absence_type] || a.absence_type)),
                a.dates && el('tr', el('th', '실제 결석일'), el('td',
                    `${a.dates.join(', ') || '해당 없음'} (총 ${a.dates.length}일, 주말·학사일정 공휴일·휴업일 제외)`)),
                el('tr', el('th', '결석 사유'), el('td.absence-reason', a.reason)),
                a.note && el('tr', el('th', '비 고'), el('td', a.note)))),
        el('p.absence-confirm', '위와 같이 결석하였음을 알려 드립니다.'),
        el('div.absence-sign',
            el('div', `보호자 ${a.guardian_name || ''}  (서명)`),
            el('div', `${longDate(a.end_date)}`, el('br'), `담임 ${s.teacher_name || '　　　　　　'}  (인)`)),
        el('div.absence-school', `${s.school_name || ''} 귀중`),
        a.serial && el('div.absence-serial', `작성 번호 ${a.serial}`));
}

async function printAbsence(a) {
    if (a.status === 'draft' && (!TYPE_LABELS[a.absence_type] || !(a.reason || '').trim())) {
        toast('출석부에서 만든 초안입니다. [고치기]에서 결석 종류·사유를 채워 저장한 뒤 인쇄하세요', 'error');
        return;
    }
    const area = document.getElementById('print-area');
    clear(area, absenceNode(a));
    window.print();
    // 인쇄한 결석계는 출석부에서 바꿀 때 한 번 더 물음
    if (a.id) Object.assign(a, await api.post(`/api/absences/${a.id}/printed`, {}));
}

const isDraft = a => a.status === 'draft';

// 출석부에서 '결석계 열기'
export async function openAbsenceById(id) {
    const rows = await api.get('/api/absences');
    const found = rows.find(a => a.id === id);
    if (found) openAbsence(found);
    else toast('결석계를 찾지 못했습니다', 'error');
}

// 출결 화면과 같은 달을 봄 (출결 머리 줄 ◀ 월 ▶, 0.6.164)
export async function setAbsenceMonth(key) {
    if (key === monthKey(selectedDate)) return;
    selectedDate = key === monthKey(todayIso()) ? todayIso() : `${key}-01`;
    await loadDay();
}

// 출결 한 화면(0.6.164): 왼쪽 목록 칸 대신 위 '결석계' 칩을 누르면 뜨는 팝업 목록
export function openAbsenceList() {
    openPopup({
        id: 'absence-list', refresh: true, title: `${Number(monthKey(selectedDate).slice(5))}월 결석계`,
        render(pane, tab) {
            const first = `${monthKey(selectedDate)}-01`;
            // 결석 일수 (0.6.30): 결석계마다 수업일 수, 달을 넘으면 이 달 몫도
            const inMonth = a => (a.dates || []).filter(d => d.startsWith(monthKey(selectedDate))).length;
            const monthDays = new Set(absences.flatMap(a => (a.dates || []).filter(d => d.startsWith(monthKey(selectedDate)))
                .map(d => `${a.student_number ?? ''}|${a.student_name}|${d}`))).size;
            const daysText = a => {
                if (!a.dates) return '';
                const here = inMonth(a);
                return `${a.dates.length}일` + (here !== a.dates.length ? `(이 달 ${here}일)` : '');
            };
            const list = el('ul.list.att-pop-list');
            if (!absences.length) list.append(el('li.empty', '이 달 결석계가 없습니다'));
            // 시작 날짜별로 묶음 (전달에서 이어진 결석은 '전달부터' 묶음)
            const groupOf = a => (a.start_date < first ? 'prev' : a.start_date);
            let lastGroup = null;
            for (const a of absences) {
                const g = groupOf(a);
                if (g !== lastGroup) {
                    lastGroup = g;
                    list.append(dayHead(g === 'prev' ? '전달부터 이어짐' : dayLabel(g, false), absences.filter(x => groupOf(x) === g).length));
                }
                list.append(el('li', { onclick: () => { tab.close(); openAbsence(a); } },
                    el('span.ttl', `${a.student_number != null ? a.student_number + '번 ' : ''}${a.student_name}`),
                    el('span.meta', isDraft(a) && el('span.badge.draft-badge', '작성 필요'),
                        a.dates && el('b', daysText(a)),
                        `${a.absence_type === '미정' ? '종류 미정' : a.absence_type} · ${a.start_date === a.end_date ? a.start_date : `${a.start_date}~${a.end_date}`}`)));
            }
            pane.append(
                el('div.row.att-pop-head',
                    el('span', `결석계 ${absences.length}건 · 결석 ${monthDays}일 (주말·휴업일 제외)`),
                    el('span.spacer'),
                    el('button.btn.small', { onclick: () => { tab.close(); openAbsenceForm(); } }, '+ 결석계')),
                list);
        },
    });
}

export function openAbsenceForm(initial = {}) {
    const editing = !!initial.id;
    const a = {
        student_name: '',
        student_number: null,
        start_date: todayIso(),   // 열 때마다 오늘 (전에는 화면을 켠 날·마지막 저장일이 남았음)
        end_date: todayIso(),
        absence_type: '질병',
        reason: '',
        guardian_name: '',
        note: '',
        ...initial,
    };
    openPopup({
        id: editing ? `absence-edit-${a.id}` : 'absence-new',
        refresh: !editing,
        title: editing ? `${a.student_name} 결석계 고치기` : '결석계 쓰기',
        render(pane, tab) {
            const preview = el('div.preview-box');
            const fit = fitPreview(preview);
            const redraw = () => { clear(preview, absenceNode(a)); fit(); };
            let dateRequest = 0;
            const updateDates = guarded(async () => {
                const request = ++dateRequest;
                a.dates = null;
                redraw();
                const result = await api.post('/api/absences/preview', {
                    start_date: a.start_date, end_date: a.end_date,
                });
                if (request !== dateRequest) return;
                a.dates = result.dates;
                redraw();
            });
            const student = store.students.length
                ? el('select', { value: a.student_number == null ? '' : String(a.student_number), onchange: e => {
                    const selected = e.target.value === 'manual'
                        ? null
                        : store.students.find(s => String(s.number) === e.target.value);
                    manual.hidden = e.target.value !== 'manual';   // 명단에서 고르면 번호·이름 칸은 숨김
                    if (selected) {
                        a.student_name = selected.name;
                        a.student_number = selected.number;
                        name.value = selected.name;
                        number.value = selected.number;
                    } else if (e.target.value === 'manual') {
                        a.student_name = '';
                        a.student_number = null;
                        name.value = '';
                        number.value = '';
                    }
                    redraw();
                } },
                    el('option', { value: '' }, '— 학생 선택 —'),
                    store.students.map(s => el('option', {
                        value: s.number, selected: s.number === a.student_number,
                    }, `${s.number}번 ${s.name}`)),
                    el('option', { value: 'manual' }, '직접 입력…'))
                : null;
            const number = el('input', {
                type: 'text', inputMode: 'numeric', value: a.student_number ?? '',
                placeholder: '번호', 'aria-label': '학생 번호',
                oninput: e => { a.student_number = /^\d+$/.test(e.target.value) ? Number(e.target.value) : null; redraw(); },
            });
            const name = el('input', {
                type: 'text', value: a.student_name, placeholder: '학생 이름',
                oninput: e => { a.student_name = e.target.value; redraw(); },
            });
            const reason = el('textarea', {
                rows: 4, value: a.reason, placeholder: '결석 사유를 입력하세요',
                oninput: e => { a.reason = e.target.value; redraw(); },
            });
            const field = (label, key, type = 'text') => el('label.field', el('span', label),
                el('input', {
                    type, value: a[key], onchange: e => {
                        a[key] = e.target.value;
                        if (type === 'date') updateDates();
                        else redraw();
                    },
                }));
            const save = oneAtATime(async printAfter => {   // 저장이 끝나기 전에 또 눌러도 한 장만
                if (!a.student_name.trim()) return toast('학생을 고르거나 이름을 입력하세요', 'error');
                if (!a.reason.trim()) return toast('결석 사유를 입력하세요', 'error');
                if (!TYPE_LABELS[a.absence_type]) return toast('결석 종류를 고르세요', 'error');
                const payload = {
                    student_name: a.student_name.trim(), student_number: a.student_number,
                    start_date: a.start_date, end_date: a.end_date, absence_type: a.absence_type,
                    reason: a.reason.trim(), guardian_name: a.guardian_name, note: a.note,
                };
                if (!(await schoolDayOk(a.start_date, a.end_date, '결석계를'))) return;
                const saved = editing
                    ? await api.patch(`/api/absences/${a.id}`, payload)
                    : await api.post('/api/absences', payload);
                toast(`결석계 저장 (${saved.serial})`);
                selectedDate = saved.start_date;
                await loadDay();
                refreshSide();
                emit('absences-changed', saved);
                tab.close();
                openAbsence(saved);
                if (printAfter) printAbsence(saved);
            });
            const known = store.students.some(s => s.number === a.student_number && s.name === a.student_name);
            const manual = el('div.student-row', { hidden: !!student && (known || !a.student_name) }, number, name);
            if (student && a.student_name && !known) student.value = 'manual';
            const studentField = student ? el('div.student-row', student, manual) : manual;
            const type = el('div.seg', Object.keys(TYPE_LABELS).map(value => el('button', {
                type: 'button', className: a.absence_type === value ? 'on' : '',
                onclick: () => { a.absence_type = value; redraw(); tab.rerender(); },
            }, TYPE_LABELS[value])));
            pane.append(
                el('p.sub', '이 기본 양식은 학교의 공식 서식과 다를 수 있습니다.'),
                el('div.pass-layout',
                    el('div.pass-form',
                        !editing && el('div.field', el('span', '종류'), slipKindSeg('absence', k => {   // 증 쓰기 한 장: 조퇴·외출증으로 바꾸기
                            tab.close();
                            openForm({ kind: k, student_name: a.student_name, student_number: a.student_number, date: a.start_date });
                        })),
                        el('div.field', el('span', '학생'), studentField),
                        el('div.pass-times',
                            field('결석 시작일', 'start_date', 'date'),
                            field('결석 종료일', 'end_date', 'date')),
                        el('div.field', el('span', '결석 종류'), type),
                        el('label.field', el('span', '결석 사유'), reason),
                        field('보호자 이름 (선택)', 'guardian_name'),
                        field('비고 (선택)', 'note'),
                        el('p.hint.small', '학교에서 별도 공식 결석계를 사용한다면 그 양식으로 제출해야 합니다.')),
                    el('div.pass-preview', preview)));
            // B2: 단추는 팝업 아래 줄에 — 노트북 150% 에서도 굴리지 않고 보임
            tab.setFoot(
                el('button.btn', { type: 'button', onclick: guarded(() => save(false)) }, '저장'),
                el('button.btn.primary', { type: 'button', onclick: guarded(() => save(true)) }, '저장하고 인쇄'));
            redraw();
            updateDates();
        },
    });
}

export function openAbsence(a) {
    openPopup({
        id: `absence-${a.id}`, title: `${a.student_name} 결석계`,
        render(pane, tab) {
            pane.append(
                el('h1', '결석계'),
                el('p.sub', `${a.student_number != null ? a.student_number + '번 ' : ''}${a.student_name} · ${a.start_date}~${a.end_date} · ${a.absence_type === '미정' ? '종류 미정' : a.absence_type} · ${a.serial}`),
                ...(isDraft(a) ? [el('p.draft-note', '출석부에서 결석을 체크해 만든 초안입니다. [고치기]에서 결석 종류·사유를 채워 저장하면 작성 완료가 됩니다.')] : []),
                el('div.row',
                    el('button.btn.primary', { onclick: guarded(() => printAbsence(a)) }, '인쇄'),
                    el('button.btn', { onclick: () => openAbsenceForm(a) }, '고치기'),
                    el('button.btn.danger', { onclick: guarded(async () => {
                        if (!await askConfirm({ title: '결석계 지우기', message: `이 결석계(${a.serial})를 지울까요?\n출석부의 결석 체크(${a.start_date}~${a.end_date})도 함께 풀립니다. 되돌릴 수 없어요.`,
                            ok: '지우기', danger: true })) return;
                        await api.del(`/api/absences/${a.id}`);
                        toast('결석계를 지웠습니다');
                        tab.close();
                        await loadDay();
                        refreshSide();
                        emit('absences-changed');
                    }) }, '지우기')),
                el('div.preview-box.wide', absenceNode(a)));
        },
    });
}

on('absences-changed', guarded(async () => { await loadDay(); refreshSide(); }));

export async function initAbsences() {
    await loadDay();
}
