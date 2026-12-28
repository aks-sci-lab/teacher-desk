// 🏫 학사 첫 화면 '우리 반 오늘' (12-09 메뉴 이름 학급 → 학사, 위에 [시간표]·[달력] 팝업 단추) (2026-12-09 선생님이 고른 안: 자리 배치도 크게 + 오른쪽 좁은 칸)
// - 자리마다 번호·이름(크게) · 역할 굵게 + 선생님 특징 메모 한 줄 · 오늘 출결 · 안 낸 제출물
// - 자리를 누르면(또는 오른쪽 클릭) 그 자리 옆 학생 팝업: 오늘 지각·결석 표시 · 증 쓰기 · 연락처 · 특징 메모 · 상담
// - 자리를 끌어 다른 자리에 놓으면 서로 바뀜 (자리 바꾸기 화면과 같은 저장)
// - 오른쪽: 오늘 챙길 것 · 오늘 당번·청소 · 제출물. 하위 메뉴 없이 위 단추로 자리·모둠·역할·투표·제출물·상담·이달 출석부
// 특징 메모는 이 PC 에만(desk/classhome.py) — 검색·브리핑·AI·텔레그램으로 보내지 않음
import { api } from '../api.js';
import { el, clear, guarded, toast, longDate, askConfirm } from '../ui.js';
import { findTab, showView, emit } from '../shell.js';
import { openPopover, closePopover, anchorAt } from '../popover.js';
import { store } from '../store.js';
import { icon } from '../icons.js';
import { openForm, openRoster } from './passes.js';
import { openAbsenceForm } from './absence.js';
import { showCounselOf } from './classrecords.js';

const KIND_CLASS = { absent: 'absent', early: 'early', out: 'out', late: 'late' };
let data = null;

const classTitle = () => {
    const s = store.settings || {};
    return [s.grade && `${s.grade}학년`, s.class_no && `${s.class_no}반`].filter(Boolean).join(' ') || '우리 반';
};
const rerender = () => findTab('classroom')?.rerender();

export function resetClassHome() { data = null; }

// 자리 순서: 저장된 배치가 있으면 그대로(교사 쪽 보기는 180도), 아무도 안 앉았으면 번호 순서로 채움
// 12-10 원격 확인 고장: 기본 5줄×6칸(30자리)에 35명 반이면 31~35번이 안 보였음 → 아직 안 앉았으면 모두 들어가게 줄을 늘리고,
// 책상 없는 칸(off)은 건너뛰어 채움
function layout(d) {
    let s = d.seats;
    const seated = s.cells.some(n => n != null);
    let total = s.rows * s.cols;
    let cells = s.cells.slice(0, total);
    if (!seated) {
        const nums = d.students.map(x => x.number);
        const free = n => [...Array(n).keys()].filter(i => !s.off.includes(i)).length;
        let rows = s.rows;
        while (free(rows * s.cols) < nums.length && rows < 30) rows++;
        if (rows !== s.rows) s = { ...s, rows };
        total = s.rows * s.cols;
        let k = 0;
        cells = Array.from({ length: total }, (_, i) => (s.off.includes(i) ? null : nums[k++] ?? null));
    }
    const order = [...Array(total).keys()];
    if (s.view === 'teacher') order.reverse();
    return { s, cells, order, seated };
}

function seatNode(d, cells, i, nameOf, onSwap) {
    const s = d.seats;
    if (s.off.includes(i)) return el('div.ch-seat.off', { 'aria-hidden': 'true' });
    const n = cells[i];
    if (n == null) {
        const empty = el('div.ch-seat.empty', { title: '빈 자리' });
        dropOn(empty, from => onSwap(from, i));
        return empty;
    }
    const st = d.status[n];
    const roles = d.roles[n] || [];
    const memo = d.memo[n] || '';
    const miss = d.missing[n] || [];
    const node = el('button', {
        type: 'button', className: `ch-seat${st ? ' st-' + KIND_CLASS[st.kind] : ''}`, draggable: true, 'data-ai-keep': '',   // AI 에 이름·출결이 감(이름은 가려서), 메모는 안 감
        title: '누르면 이 학생 팝업 · 끌어서 다른 자리와 바꾸기',
        onclick: e => openStudent(d, n, nameOf(n), e.currentTarget),
        oncontextmenu: e => { e.preventDefault(); openStudent(d, n, nameOf(n), e.currentTarget); },
        ondragstart: e => { e.dataTransfer.setData('text/plain', JSON.stringify({ seat: i })); e.dataTransfer.effectAllowed = 'move'; },
    },
    el('span.ch-name', el('i', n), nameOf(n)),
    el('span.ch-memo', { 'data-ai-skip': '' }, roles.length ? el('b', roles.join('·')) : null, roles.length && memo ? ' · ' : '', memo),
    el('span.ch-chips',
        st && el('span', { className: `pill st-${KIND_CLASS[st.kind]}` }, st.label),
        miss.length ? el('span.ch-miss', { title: miss.join(', ') }, st ? `안 냄 ${miss.length}` : miss.length > 1 ? `안 낸 것 ${miss.length}` : `안 냄 · ${miss[0]}`) : null));
    dropOn(node, from => onSwap(from, i));
    return node;
}

function dropOn(node, fn) {
    node.addEventListener('dragover', e => { e.preventDefault(); node.classList.add('drop'); });
    node.addEventListener('dragleave', () => node.classList.remove('drop'));
    node.addEventListener('drop', e => {
        e.preventDefault();
        node.classList.remove('drop');
        try {
            const x = JSON.parse(e.dataTransfer.getData('text/plain') || '{}');
            if (x.seat != null) fn(x.seat);
        } catch { /* 다른 끌기는 무시 */ }
    });
}

function room(d, nameOf, openSection) {
    const { s, cells, order, seated } = layout(d);
    const swap = guarded(async (from, to) => {
        if (from === to || !seated) {
            if (!seated) toast('먼저 [자리 바꾸기]에서 자리를 정해 주세요', 'error');
            return;
        }
        const next = s.cells.slice();
        [next[from], next[to]] = [next[to], next[from]];
        const locked = s.locked.map(x => (x === from ? to : x === to ? from : x)).filter(x => next[x] != null);
        const r = await api.put('/api/class/seats', { seats: { ...s, cells: next, locked } });
        d.seats = r.seats;
        rerender();
    });
    const grid = el('div.ch-desks', { style: `--cols: ${s.cols}; --rows: ${s.rows}` });
    order.forEach((i, k) => {
        const node = seatNode(d, cells, i, nameOf, swap);
        const next = order[k + 1];
        if (s.pair && (k + 1) % s.cols && (i % s.cols) >> 1 !== (next % s.cols) >> 1) node.classList.add('aisle');
        grid.append(node);
    });
    // 자리표에 없는 학생(전입생·자리에서 뺀 학생)도 눌러서 출결·증·상담을 쓸 수 있게 (12-25 점검 21)
    const inGrid = new Set(cells.filter((n, i) => n != null && !s.off.includes(i)));
    const noSeat = seated ? d.students.filter(x => !inGrid.has(x.number)) : [];
    const outside = noSeat.length > 0 && el('div.ch-noseat',
        el('span.muted.small', `자리 없는 학생 ${noSeat.length}`),
        noSeat.map(({ number: n }) => {
            const st = d.status[n];
            const open = e => { e.preventDefault(); openStudent(d, n, nameOf(n), e.currentTarget); };
            return el('button.ch-chip', { type: 'button', 'data-ai-keep': '', title: '누르면 이 학생 팝업', onclick: open, oncontextmenu: open },
                el('i', n), nameOf(n), st && el('span', { className: `pill st-${KIND_CLASS[st.kind]}` }, st.label));
        }),
        el('button.ch-link', { type: 'button', onclick: () => openSection('seats') }, '자리 정하기 ›'));
    const board = el('div.ch-board', s.view === 'teacher' ? '칠판 · 교탁 (선생님 쪽에서 본 모습)' : '칠판 · 교탁');
    const c = d.counts;
    return el('section.ch-room',
        el('div.ch-room-head',
            el('b', '교실 자리'),
            el('span.muted.small', seated ? '자리를 누르면 그 학생 팝업 · 끌어서 자리 바꾸기' : '아직 자리를 정하지 않아 번호 순서로 보여요'),
            !seated && el('button.btn.small', { type: 'button', onclick: () => openSection('seats') }, '자리 정하기'),
            el('span.spacer'),
            el('span.muted.small', `출석 ${c.present} · 결석 ${c.absent} · 조퇴 ${c.early} · 외출 ${c.out}${c.late ? ` · 지각·결과 ${c.late}` : ''}`)),
        ...(s.view === 'teacher' ? [grid, board] : [board, grid]), outside);
}

function sidePanels(d, nameOf, openSection) {
    const todo = el('section.ch-pane.grow', el('h4', '오늘 챙길 것', d.todo.length ? el('span.ch-n', d.todo.length) : null),
        d.todo.length ? d.todo.map(t => el('div.ch-todo',
            el('div', el('b', t.number != null ? `${t.number} ${nameOf(t.number)} ${t.title}` : t.title), el('small', { className: t.over ? 'over' : '' }, t.sub)),
            t.kind === 'mark'   // 결석·지각 종류는 그 자리에서 학생 작은 창으로 (12-25)
                ? el('button.btn.small.soft', { type: 'button', onclick: e => openStudent(d, t.number, nameOf(t.number), e.currentTarget, true) }, '정하기')
                : el('button.btn.small.soft', { type: 'button', onclick: () => (t.kind === 'task' ? openSection('tasks') : showView('attendance', true)) },
                    t.kind === 'task' ? '보기' : '출결'))) : el('p.ch-none', '✓ 오늘 챙길 것 없음'));
    const du = d.duty || {};
    const nm = list => list.map(x => x.name || nameOf(x.number)).join(' · ');
    const rows = [
        du.day?.length && ['당번', nm(du.day)],
        du.week?.length && ['주번', nm(du.week)],
        ...((du.clean?.areas) || []).map(a => [a.name, nm(a.students)]),
    ].filter(Boolean);
    const duty = el('section.ch-pane', el('h4', '오늘 당번·청소', el('button.ch-link', { type: 'button', onclick: () => openSection('roles') }, '역할 ›')),
        rows.length ? el('dl.ch-kv', rows.map(([k, v]) => [el('dt', k), el('dd', v)]).flat()) : el('p.muted.small', '역할을 정하면 여기에 보여요.'));
    const tasks = el('section.ch-pane', el('h4', '제출물', el('button.ch-link', { type: 'button', onclick: () => openSection('tasks') }, '+ 더하기')),
        d.tasks.length ? el('dl.ch-kv', d.tasks.map(t => [el('dt', t.due ? t.due.slice(5).replace('-', '/') : '—'),
            el('dd', `${t.title} ${t.done}/${t.total}`)]).flat()) : el('p.muted.small', '진행 중인 제출물이 없어요.'));
    return el('div.ch-side', todo, duty, tasks);
}

// 학생 팝업 (흐름 검토 공통 규칙 7 '사람은 어디서나 같은 작은 창'): 그 자리 옆에 작게 뜨고 바깥·Esc 로 닫힘.
// 오늘 출결([지각]·[결석] 바로 표시 + 되돌리기) · 증 쓰기 · 학부모 연락처 · 특징 메모 · 안 낸 제출물 · 상담
const MARKS = [['late', '지각'], ['absent', '결석']];

// 종류(질병·인정…)도 여기서: 이달 출석부로 옮겨 가 7번 누르던 것 (12-25). 이름은 이달 출석부와 같음
const TYPES = [['질병', '질병'], ['출석인정', '인정'], ['기타', '기타'], ['미인정', '미인정']];

async function send(d, n, name, change) {
    const full = { student_number: n, student_name: name, date: d.date, ...change };
    let r;
    try {
        r = await api.post('/api/attendance/register', full);
    } catch (e) {
        if (e.status !== 409) throw e;
        if (!(await askConfirm(`${e.message}\n계속할까요?`, { title: '확인해 주세요', ok: '계속' }))) return null;
        r = await api.post('/api/attendance/register', { ...full, force: true });
    }
    emit('absences-changed');
    emit('passes-changed');
    return r;
}
const mark = (d, n, name, kind, on) => send(d, n, name, on ? { kind: 'clear', only: kind } : { kind });
// 화면 자료를 새로 받아 자리표를 다시 그림. reopen 이면 같은 자리에 학생 작은 창을 이어서 띄움(종류를 마저 고르게)
async function refresh(d, reopen) {
    Object.assign(d, await api.get('/api/class/home'));
    rerender();
    reopen?.();
}

// typeFirst: 종류 고르기 줄에 바로 초점
// fresh: 방금 이 창에서 체크하고 이어서 종류를 고르는 중 → 알림은 하나만, [되돌리기]는 체크까지 지움 (12-28 점검 N2)
function openStudent(d, n, name, anchor, typeFirst = false, fresh = false) {
    const st = d.status[n];
    const info = (store.students || []).find(x => x.number === n) || {};
    const phones = [info.parent_phone, info.parent_phone2].filter(Boolean);
    const input = el('input', { type: 'text', maxLength: 60, value: d.memo[n] || '', placeholder: '예: 방송부 · 앞자리 원함', 'aria-label': '간단한 특징' });
    const saveMemo = guarded(async () => {
        if ((d.memo[n] || '') === input.value.trim()) return;
        const r = await api.put('/api/class/memo', { number: n, text: input.value });
        if (r.text) d.memo[n] = r.text;
        else delete d.memo[n];
        toast('특징을 저장했어요 (이 PC 에만)');
        rerender();
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); saveMemo(); closePopover(); } });
    input.addEventListener('change', saveMemo);
    const go = fn => () => { closePopover(); fn(); };
    const onKind = kind => st?.mark === kind;
    const at = anchorAt(anchor);   // 자리표를 다시 그려도 같은 자리에 다시 띄우게
    const again = () => openStudent(d, n, name, at, true, true);
    const markBtn = ([kind, label]) => el('button', {
        type: 'button', className: `btn small${onKind(kind) ? ' on' : ''}`, 'aria-pressed': String(onKind(kind)),
        title: onKind(kind) ? `${label} 표시 지우기` : `오늘 ${label}으로 표시 (이달 출석부에 바로 들어감)`,
        onclick: guarded(async () => {
            const on = onKind(kind);
            closePopover();
            if (!(await mark(d, n, name, kind, on))) return;
            await refresh(d, on ? null : again);
            toast(on ? `${n} ${name} ${label} 표시를 지웠어요` : `${n} ${name} 오늘 ${label}`, 'info', 8000, on ? { key: 'class-mark' } : {
                key: 'class-mark',
                action: { label: '되돌리기', onClick: guarded(async () => { closePopover(); await mark(d, n, name, kind, true); await refresh(d); }) },
            });
        }),
    }, label);
    const typeBtn = ([type, label]) => el('button', {
        type: 'button', className: st.type === type ? 'on' : '', 'aria-pressed': String(st.type === type),
        onclick: guarded(async () => {
            if (st.type === type) return closePopover();
            const { mark: kind, type: before } = st;
            const word = kind === 'absent' ? '결석' : st.label;
            closePopover();
            const r = await send(d, n, name, { kind, type, type_only: true });
            if (!r) return;
            await refresh(d);
            toast(r.message || `${n} ${name} ${word} · ${label}`, 'info', 8000, { key: 'class-mark', action: { label: '되돌리기', onClick: guarded(async () => {
                if (fresh) await mark(d, n, name, kind, true);
                else await send(d, n, name, { kind, type: before, type_only: true, force: true });
                await refresh(d);
            }) } });
        }),
    }, label);
    const prefill = { student_number: n, student_name: name };
    openPopover(anchor, {
        title: `${n} ${name}`, width: 340,
        body: el('div.ch-pop',
            el('div.ch-pop-row', el('span.ch-pop-k', '오늘'),
                st ? el('span', { className: `pill st-${KIND_CLASS[st.kind]}` }, st.label) : el('span.muted', '출결 기록 없음'),
                el('span.spacer'), MARKS.map(markBtn)),
            st?.mark ? el('div.ch-pop-row', el('span.ch-pop-k', '종류'),
                el('span.seg.ch-pop-type', { role: 'group', 'aria-label': '출결 종류' }, TYPES.map(typeBtn))) : null,
            el('div.ch-pop-row', el('span.ch-pop-k', '증'),
                el('button.btn.small', { type: 'button', onclick: go(() => openForm({ kind: 'early', ...prefill })) }, '조퇴증'),
                el('button.btn.small', { type: 'button', onclick: go(() => openForm({ kind: 'out', ...prefill })) }, '외출증'),
                el('button.btn.small', { type: 'button', onclick: go(() => openAbsenceForm(prefill)) }, '결석계')),
            el('div.ch-pop-row', el('span.ch-pop-k', '연락처'),
                phones.length ? el('span', phones.join(' · ')) : el('span.muted', '없음 (이달 출석부 › 학생 명단에서 넣기)')),
            (d.roles[n] || []).length ? el('div.ch-pop-row', el('span.ch-pop-k', '역할'), el('span', d.roles[n].join(', '))) : null,
            (d.missing[n] || []).length ? el('div.ch-pop-row', el('span.ch-pop-k', '안 낸 것'), el('span', d.missing[n].join(', '))) : null,
            el('label.ch-pop-memo', el('span.ch-pop-k', '특징'), input),
            el('div.ch-pop-row.foot', el('span.muted', '특징은 이 PC 에만 · Enter 로 저장'), el('span.spacer'),
                el('button.btn.small.soft', { type: 'button', title: `${name} 학생의 상담 기록만`, onclick: go(() => { showCounselOf(n); d.openSection('counsel'); }) }, '상담 기록'))),
    });
    if (typeFirst) document.querySelector('.ch-pop-type button')?.focus();
}

// 다른 화면(찾기)에서 그 학생 작은 창만 띄움 — 학사 화면으로 옮기지 않음
export async function openStudentCard(number, name, anchor) {
    const d = await api.get('/api/class/home');
    const { openClassroom } = await import('./classroom.js');
    d.openSection = openClassroom;
    openStudent(d, number, name, anchor);
}

export function renderClassHome(pane, openSection) {
    const body = el('div.ch', el('p.muted', '불러오는 중…'));
    pane.append(body);
    guarded(async () => {
        data = await api.get('/api/class/home');
        const d = data;
        d.openSection = openSection;
        const names = new Map(d.students.map(x => [x.number, x.name]));
        const nameOf = n => names.get(n) || '';
        const tool = (label, sec, title) => el('button.btn', { type: 'button', title, onclick: () => openSection(sec) }, label);
        clear(body,
            el('div.ch-head.page-head',
                el('h1', classTitle(), el('small', ` ${longDate(d.date)} · 출석 ${d.counts.present} / ${d.students.length}`)),
                // 12-09 학사: 전체 시간표·달력은 메뉴 대신 여기서 큰 판 팝업으로
                el('button.btn', { type: 'button', title: '내 시간표·학급별·같이 비는 시간', onclick: () => showView('timetable') }, icon('timetable'), '시간표'),
                el('button.btn', { type: 'button', title: '한 달·한 주 달력, 일정 넣기', onclick: () => showView('calendar') }, icon('calendar'), '달력'),
                el('span.ch-sep', { 'aria-hidden': 'true' }),
                el('button.btn', { type: 'button', onclick: () => openForm({ kind: 'early' }) }, '+ 조퇴증'),
                el('button.btn', { type: 'button', onclick: () => openForm({ kind: 'out' }) }, '+ 외출증'),
                el('button.btn', { type: 'button', onclick: () => openAbsenceForm() }, '+ 결석계'),
                el('span.spacer'),
                tool('자리 바꾸기', 'seats', '무작위 배치·고정·인쇄'),
                tool('모둠', 'groups'), tool('역할', 'roles', '청소·1인 1역·주번·당번'), tool('투표', 'votes'),
                tool('상담', 'counsel'),
                el('button.btn', { type: 'button', title: '이달 출석부·조퇴·외출·결석계 목록', onclick: () => showView('attendance', true) }, '이달 출석부')),
            !d.students.length
                ? el('div.ch-empty', el('p', '학생 명단이 비어 있어요. 번호와 이름을 붙여 넣으면 자리 배치도와 출결이 나와요.'),
                    el('button.btn.primary', { type: 'button', onclick: () => openRoster() }, '우리 반 명단 넣기'))
                : el('div.ch-main', room(d, nameOf, openSection), sidePanels(d, nameOf, openSection)));
    })();
}
