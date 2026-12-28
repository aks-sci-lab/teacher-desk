// 과목별 학기 평가계획서 (V1): 평가 홈의 [계획서] 보기 — 영역 줄 표 + 과목·영역 줄 팝업
// - 영역 줄: 지필/수행 · 비율 · 시기 · 방법 · 담당(내가 다 / 나눠서 / 공동 교사만). 줄을 누르면 고치기 팝업, ⠿ 끌어서 순서.
// - 공동 교사 몫 줄은 빗금으로 흐리게(전체 계획서는 다 쓰되 진행은 내 몫만). '내 몫'은 반(예: 1~5반)이나 문항·영역(예: 1~13번) — 둘 다 됨.
// - 빈 곳·비율 합은 서버(desk/evalplan.py checks)가 규칙으로 찾아 주황 한 줄씩. AI 와 같이 쓰기·학교 양식 한글 내보내기는 V1b.
// - 작년 계획서·학교 양식 넣기(끌어 놓기·미리 보기·'파일에서' 표시)는 evalplan-src.js.
import { api } from '../api.js';
import { el, toast, guarded, modal, askConfirm } from '../ui.js';
import { srcLine, dropZone, pickSrc, lastYearList } from './evalplan-src.js';
import { fillForm } from './evalplan-form.js';
import { emptyPlan } from './evalplan-guide.js';
import { undoToast } from './evaltrash.js';
import { josa } from '../josa.js';
import { rowMenu, copyItem } from '../ctxmenu.js';

const FILLED = { file: '파일에서', ai: 'AI', changed: '결재 뒤 고침' };   // changed: 결재 끝 뒤 고친 줄(12-10 정-마)

const KIND = { written: '지필', perf: '수행' };
const OWNER = { me: '내가 다', split: '나눠서', other: '공동 교사만' };
const fmtRatio = n => `${Number(n || 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;

// 담당 한 줄 글: '나 1~5반 · 강이든 6~10반' 처럼
export function ownerText(a) {
    if (a.owner === 'me') return '내가 다';   // 줄 고치기 팝업 '담당' 단추 이름과 같게 (12-08 점검 2어-3)
    if (a.owner === 'other') return `${a.teacher || '공동 교사'} 담당`;
    const mine = [a.my_classes, a.my_items].filter(Boolean).join(' · ') || '내 몫';
    return `나 ${mine} · ${a.teacher || '공동 교사'}`;
}

// 단추가 여러 개인 줄(segPick)은 label 로 감싸지 않음: 글자를 누르면 첫 단추가 눌려 값이 말없이 바뀜(점검 5)
const field = (label, input, hint = '') => el(input.matches?.('input, select, textarea') ? 'label.ep-field' : 'div.ep-field', el('span', label), input, hint ? el('span.ep-hint', hint) : null);
const text = (value, attrs = {}) => el('input', { type: 'text', value: value || '', ...attrs });

// 고르기 단추 줄(스마트폰 같은 칸 나눔 단추) → { node, get value() }
function segPick(options, value, onPick) {
    let cur = value;
    const btns = Object.entries(options).map(([k, label]) => el('button', { type: 'button', className: k === cur ? 'on' : '', ariaPressed: String(k === cur),
        onclick: () => { cur = k; btns.forEach(b => { const on = b.dataset.k === k; b.className = on ? 'on' : ''; b.ariaPressed = String(on); }); onPick?.(k); },
        dataset: { k } }, label));
    return { node: el('div.seg.ep-seg', btns), get value() { return cur; } };
}

// 시간표(진도표)의 내 과목 칩: 누르면 이름·학년·반을 채움 (12-25, 손으로 다 치던 것). 반 글은 desk/evalplan.py parse_classes 가 읽는 모양
export function classText(nums) {
    const out = [];
    for (const n of [...nums].sort((a, b) => a - b)) {
        const run = out.at(-1);
        if (run && n === run[1] + 1) run[1] = n; else out.push([n, n]);
    }
    return out.map(([a, b]) => `${a === b ? a : `${a}~${b}`}반`).join(', ');
}
export function subjectPicks(courses) {   // 학년마다 하나씩: ['2-1','2-2','3-1'] → 2학년 1~2반, 3학년 1반
    return courses.filter(c => !c.subject?.made).flatMap(c => {   // 평가계획서를 보고 만든 진도표는 시간표 과목이 아님
        const by = new Map();
        for (const m of c.classes.map(k => /^(\d+)-(\d+)$/.exec(k)).filter(Boolean)) by.set(+m[1], [...(by.get(+m[1]) || []), +m[2]]);
        return [...by].map(([g, nums]) => ({ name: c.subject?.name || c.subj, grade: `${g}학년`, classes: classText(nums) }));
    });
}
const same = (a, b) => a.name.replace(/\s/g, '') === String(b.name || '').replace(/\s/g, '') && parseInt(a.grade, 10) === parseInt(b.grade, 10);
function subjectChips(fill, have = []) {
    const box = el('div.ep-field', { hidden: true });
    api.get('/api/lessons').then(({ courses }) => {
        const picks = subjectPicks(courses);
        box.hidden = !picks.length;
        box.append(el('span', '내 시간표에서'), el('div.ep-picks', picks.map(x => {
            const on = have.some(h => same(x, h));   // 이미 있는 과목을 또 권해 같은 과목이 둘 생기던 것(점검 152)
            return el('button.chip', { type: 'button', disabled: on, title: on ? '이미 있는 과목이에요' : '누르면 아래 칸이 채워져요', onclick: () => fill(x) },
                `${x.name} ${x.grade} ${x.classes}${on ? ' · 있음' : ''}`);
        })));
    }).catch(() => {});   // 시간표가 없으면 손으로 씀
    return box;
}

// 과목 더하기·고치기 팝업. onDeleted 가 있으면 [과목 지우기](30일 보관함 → 알림 [되돌리기]). term = 새 과목을 넣을 학기 {year, term, have: 이미 있는 과목들}
export function editSubject(s, onSaved, onDeleted, term = null) {
    const name = text(s?.name, { maxLength: 40, placeholder: '예) 통합과학1' });
    const grade = text(s?.grade, { maxLength: 20, placeholder: '예) 1학년' });
    const classes = text(s?.classes, { maxLength: 60, placeholder: '예) 1~10반' });
    const teachers = text(s?.teachers, { maxLength: 100, placeholder: '없으면 비워 두기 · 여럿이면 쉼표' });
    const save = guarded(async () => {
        if (!name.value.trim()) { name.focus(); toast('과목 이름을 써 주세요.', 'error'); return; }
        const body = { name: name.value, grade: grade.value, classes: classes.value, teachers: teachers.value, ...(s || !term ? {} : { year: term.year, term: term.term }) };
        const r = s ? await api.put(`/api/evalplan/subject/${s.id}`, body) : await api.post('/api/evalplan/subject', body);
        m.close();
        toast(s ? '과목 정보를 고쳤어요.' : `${josa(`'${r.name}'`, '을')} 더했어요. 이 학기 평가계획서를 써 보세요.`);
        await onSaved?.(r);
    });
    const remove = guarded(async () => {
        const ok = await askConfirm({ title: '과목 지우기', ok: '과목 지우기', danger: true,
            message: `'${s.name}' 과목과 학기마다의 계획서·영역 줄을 지울까요?\n만든 평가(블록·답)는 지우지 않고 '계획서에 안 붙은 평가' 로 옮겨요.\n30일 안에는 되돌릴 수 있어요.` });
        if (!ok) return;
        const r = await api.del(`/api/evalplan/subject/${s.id}`);
        m.close();
        undoToast('과목을 지웠어요. 평가는 남겨 두었어요.', r.trash_id, () => onSaved?.(s));
        await onDeleted?.();
    });
    const m = modal({
        title: s ? '과목 정보' : '과목 더하기', size: 'small',
        body: el('form.modal-pad.ep-form', { onsubmit: e => { e.preventDefault(); save(); } },
            s ? null : subjectChips(x => { name.value = x.name; grade.value = x.grade; classes.value = x.classes; name.focus(); }, term?.have),
            field('과목 이름', name), field('학년', grade), field('이 과목을 듣는 반 전체', classes, '공동 교사 반까지 모두'),
            field('공동 교사', teachers, '계획서 영역 줄에서 누가 어느 몫인지 고를 때 써요')),
        foot: [s && onDeleted ? el('span.foot-left', el('button.btn.ghost.danger', { type: 'button', onclick: remove }, '과목 지우기')) : null,
            el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'),
            el('button.btn.primary', { type: 'button', onclick: save }, s ? '저장' : '더하기')],
    });
    name.focus();
}

// 영역 줄 복사 (12-16 선생님 '복사 기능이 필요한 곳'): 같은 값으로 바로 아래에 한 줄 → 곧바로 고치기 팝업(이름·시기만 바꾸면 됨)
let shownAreas = [];   // 마지막으로 그린 계획서의 줄 차례 (복사 뒤 다시 그려도 최신 차례로 넣으려고)
const AREA_KEYS = ['kind', 'label', 'title', 'ratio', 'when_text', 'method', 'owner', 'my_classes', 'my_items', 'teacher'];
async function copyArea({ plan, subject, areas, reload }, a) {
    const body = Object.fromEntries(AREA_KEYS.map(k => [k, a[k] ?? (k === 'ratio' ? 0 : '')]));
    const made = await api.post(`/api/evalplan/plan/${plan.id}/area`, body);
    const ids = (shownAreas.length ? shownAreas : areas).map(x => x.id).filter(id => id !== made.id);
    ids.splice(ids.indexOf(a.id) + 1, 0, made.id);
    await api.post(`/api/evalplan/plan/${plan.id}/order`, { ids });
    await reload();
    toast(`'${a.label}' 줄을 복사했어요. 바뀌는 곳만 고쳐 주세요.`);
    editArea({ plan, subject, area: made, reload, areas: shownAreas });
}

async function removeArea(area, reload) {
    const ok = await askConfirm({ title: '영역 줄 지우기', ok: '줄 지우기', danger: true,
        message: `'${area.label}' 줄을 지울까요?${area.drafts?.length ? '\n붙어 있던 평가는 지우지 않고 이 과목의 \'줄 없음\' 카드로 남겨요.' : ''}` });
    if (!ok) return false;
    await api.del(`/api/evalplan/area/${area.id}`);
    toast('영역 줄을 지웠어요.');
    await reload();
    return true;
}

// 영역 줄 더하기·고치기 팝업
function editArea({ plan, subject, area, reload, areas = null }) {
    const a = area || { kind: 'perf', owner: 'me' };
    const label = text(a.label, { maxLength: 20, placeholder: '예) 수행 A' });
    const title = text(a.title, { maxLength: 80, placeholder: '예) 산과 염기 탐구 보고서' });
    const ratio = el('input', { type: 'number', min: 0, max: 100, step: 0.5, value: area ? a.ratio : '', placeholder: '20' });
    const when = text(a.when_text, { maxLength: 30, placeholder: '예) 5월 2주 · 4/28' });
    const method = text(a.method, { maxLength: 120, placeholder: '예) 태블릿 · 교사 안내 · 조별 / 선택형 20·서술형 5' });
    const myClasses = text(a.my_classes, { maxLength: 60, placeholder: '예) 1~5반' });
    const myItems = text(a.my_items, { maxLength: 60, placeholder: '예) 1~13번 · 실험 영역' });
    const names = (subject.teachers || '').split(',').map(x => x.trim()).filter(Boolean);
    const listId = `ep-teachers-${Date.now()}`;
    const teacher = text(a.teacher || (names.length === 1 ? names[0] : ''), { maxLength: 40, placeholder: '공동 교사 이름', list: listId });
    const mineBox = el('div.ep-mine', field('내 몫 반', myClasses, '비우면 반 구분 없음'), field('내 몫 문항·영역', myItems, '둘 중 하나만 써도 돼요'));
    const teacherBox = field('공동 교사', el('span.ep-inline', teacher, el('datalist', { id: listId }, names.map(n => el('option', { value: n })))));
    const showOwner = k => { mineBox.hidden = k !== 'split'; teacherBox.hidden = k === 'me'; };
    const kind = segPick(KIND, a.kind);
    const owner = segPick(OWNER, a.owner, showOwner);
    showOwner(a.owner);
    const formBody = () => ({ kind: kind.value, label: label.value, title: title.value, ratio: Number(ratio.value) || 0, when_text: when.value,
        method: method.value, owner: owner.value, my_classes: owner.value === 'split' ? myClasses.value : '',
        my_items: owner.value === 'split' ? myItems.value : '', teacher: owner.value === 'me' ? '' : teacher.value });
    const save = guarded(async () => {
        const body = { kind: kind.value, label: label.value, title: title.value, ratio: Number(ratio.value) || 0, when_text: when.value,
            method: method.value, owner: owner.value, my_classes: owner.value === 'split' ? myClasses.value : '',
            my_items: owner.value === 'split' ? myItems.value : '', teacher: owner.value === 'me' ? '' : teacher.value };
        if (area) await api.put(`/api/evalplan/area/${area.id}`, body);
        else await api.post(`/api/evalplan/plan/${plan.id}/area`, body);
        m.close();
        await reload();
    });
    const remove = guarded(async () => { if (await removeArea(area, reload)) m.close(); });
    // 고치던 값 그대로 복사(아직 저장 안 한 것까지): 이 줄은 저장하지 않고, 바로 아래 새 줄로
    const copy = guarded(async () => { m.close(); await copyArea({ plan, subject, areas, reload }, { ...area, ...formBody() }); });
    const m = modal({
        title: area ? `영역 줄 고치기 · ${area.label}` : '영역 줄 더하기',
        body: el('form.modal-pad.ep-form', { onsubmit: e => { e.preventDefault(); save(); } },
            field('종류', kind.node),
            el('div.ep-two', field('짧은 이름', label), field('반영 비율(%)', ratio)),
            field('내용', title),
            el('div.ep-two', field('시기', when), field('방법', method)),
            field('담당', owner.node, '공동 교사가 있어도 계획서는 전체를 쓰고, 진행은 내 몫만 카드가 돼요'),
            mineBox, teacherBox),
        foot: [area ? el('span.foot-left', el('button.btn.ghost.danger', { type: 'button', onclick: remove }, '줄 지우기'),
            areas ? el('button.btn.ghost', { type: 'button', onclick: copy, title: '이 값 그대로 바로 아래에 한 줄 더 만들어요' }, '복사') : null) : null,
            el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'),
            el('button.btn.primary', { type: 'button', onclick: save }, area ? '저장' : '더하기')],
    });
    (area ? title : label).focus();
}

// 계획서 한 장: data = GET /api/evalhome 결과
export function planSheet(data, { reload }) {
    const { subject, plan, areas, checks } = data;
    shownAreas = areas;
    const total = Math.round(areas.reduce((n, a) => n + Number(a.ratio || 0), 0) * 10) / 10;
    const setStatus = guarded(async status => { await api.put(`/api/evalplan/plan/${plan.id}`, { status }); await reload(); });
    const status = segPick({ draft: '작성 중', ...(plan.status === 'changed' ? { changed: '결재 뒤 고침' } : {}), done: '결재 끝' }, plan.status, k => setStatus(k));
    const note = el('textarea.ep-note', { rows: 3, maxLength: 2000, placeholder: '예) 결시생은 인정점(같은 영역 평균의 ○%), 전입생은 전 학교 성적 환산…' }, plan.note || '');
    note.addEventListener('change', guarded(async () => { await api.put(`/api/evalplan/plan/${plan.id}`, { note: note.value }); toast('유의점을 저장했어요.'); await reload(); }));
    const open = a => editArea({ plan, subject, area: a, reload, areas });
    const starter = guarded(async () => { await api.post(`/api/evalplan/plan/${plan.id}/starter`); await reload(); });

    // ⠿ 끌어서 줄 순서 바꾸기
    let dragId = 0;
    const reorder = guarded(async (from, to) => {
        const ids = areas.map(a => a.id).filter(id => id !== from);
        ids.splice(ids.indexOf(to) + (areas.findIndex(a => a.id === from) < areas.findIndex(a => a.id === to) ? 1 : 0), 0, from);
        await api.post(`/api/evalplan/plan/${plan.id}/order`, { ids });
        await reload();
    });
    const row = a => rowMenu(el('div.ep-row', {
        role: 'row', tabIndex: 0, dataset: { owner: a.owner, filled: a.filled || '' },
        title: a.filled === 'changed' ? '결재 끝 뒤에 고친 줄 · 다시 결재 받고 [결재 끝]을 누르면 표시가 없어져요' : a.filled ? `넣은 파일에서 채운 줄${a.filled === 'ai' ? '(AI 가 읽음)' : ''} · 누르면 고치기(고치면 표시가 없어져요)` : '누르면 고치기 · 오른쪽 클릭: 복사·지우기',
        draggable: 'true',
        onclick: () => open(a), onkeydown: e => { if (e.key === 'Enter') open(a); },
        ondragstart: e => { dragId = a.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(a.id)); },
        ondragover: e => { if (dragId && dragId !== a.id) { e.preventDefault(); e.currentTarget.classList.add('drop-on'); } },
        ondragleave: e => e.currentTarget.classList.remove('drop-on'),
        ondrop: e => { e.preventDefault(); e.currentTarget.classList.remove('drop-on'); if (dragId && dragId !== a.id) reorder(dragId, a.id); dragId = 0; },
    },
    el('span.ep-grip', { 'aria-hidden': 'true', title: '끌어서 순서 바꾸기' }, '⠿'),
    el('span.ep-c-name', el('b', a.label), a.title ? ` ${a.title}` : '', a.filled ? el('span.ep-filled', FILLED[a.filled] || '파일에서') : null),
    el('span.ep-c-ratio', fmtRatio(a.ratio)),
    el('span.ep-c-when', a.when_text || el('span.ep-empty', '시기 비어 있음')),
    el('span.ep-c-method', [KIND[a.kind], a.method].filter(Boolean).join(' · ')),
    el('span.ep-c-owner', a.owner === 'me' ? el('b.ep-mine-txt', '내가 다') : a.owner === 'split' ? [el('b.ep-mine-txt', `나 ${[a.my_classes, a.my_items].filter(Boolean).join(' · ') || '(내 몫 비어 있음)'}`), ` · ${a.teacher || '공동 교사'}`] : `${a.teacher || '공동 교사'} 담당`)), () => [
        { label: '고치기', onclick: () => open(a) },
        copyItem(() => copyArea({ plan, subject, areas, reload }, a), '이 줄 값 그대로 바로 아래에 한 줄 더 만들고 고치기 팝업을 열어요'),
        '-',
        { label: '줄 지우기', danger: true, onclick: () => removeArea(a, reload) }]);

    const mine = areas.filter(a => a.owner !== 'other').length;
    const ctx = { subject, plan, areas, reload };
    return el('div.eh-scroll',
        dropZone(el('section.eh-card.ep-sheet',
            el('div.eh-row.ep-head',
                el('b.eh-h', `${subject.name} 평가계획서`),
                checks.length && areas.length ? el('span.gd-chip', { title: checks.join('\n') }, `채울 곳 ${checks.length}`) : null,
                el('span.eh-sub', [subject.grade, subject.classes, subject.teachers ? `공동 교사 ${subject.teachers}` : ''].filter(Boolean).join(' · ')),
                el('span.grow'),
                status.node,
                areas.length ? el('button.btn', { type: 'button', onclick: () => open(null) }, '+ 영역 줄') : null,
                // 12-07 시안: 다 쓰면 오른쪽 위 하나로 학교 양식 한글을 만듦 (evalplan-form.js)
                areas.length ? el('button.btn.primary', { type: 'button', onclick: e => fillForm(e, ctx),
                    title: '이 표의 영역·비율·시기·방법으로 학교 한글 양식을 채워 결재용 문서를 만들어요(원본은 그대로, 올해 이름의 사본)' }, '학교 양식으로 내보내기') : null),
            // 빈 계획서: 큰 끌어 놓기 칸 + [빈 양식으로 시작] (12-06 '평가 처음' 시안, evalplan-guide.js)
            areas.length ? null : emptyPlan({ pick: e => pickSrc(e, ctx), starter, found: lastYearList(ctx) }),
            srcLine(ctx),
            areas.length
                ? el('div.ep-table', { role: 'table', 'aria-label': '평가 영역' },
                    el('div.ep-row.ep-th', { role: 'row' }, el('span'), el('span', '영역'), el('span', '비율'), el('span', '시기'), el('span', '방법'), el('span', '담당')),
                    areas.map(row),
                    el('div.ep-row.ep-sum', { role: 'row' }, el('span'), el('b', '합계'),
                        el('b', { className: total === 100 ? '' : 'ep-bad' }, total === 100 ? '100%' : `! ${fmtRatio(total)}`),
                        el('span'), el('span'), el('span.eh-sub', `내 몫이 있는 줄 ${mine}/${areas.length} · 공동 교사 몫이 있는 줄 ${areas.filter(a => a.owner !== 'me').length}/${areas.length}`)))
                : null,
            checks.length && areas.length ? el('ul.ep-checks', checks.map(c => el('li', `! ${c}`))) : null,
            areas.length ? el('div.ep-notebox', el('b', '유의점'), note) : null), ctx));
}
