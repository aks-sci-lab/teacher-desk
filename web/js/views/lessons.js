// 수업 진도표 (R1, 선생님 12-07 '전자칠판 화면·진도까지', 12-09 "수업별 진도표") — desk/lessons.py
// 왼쪽 메뉴 [수업] 의 화면 하나에 다 담음(12-24 선생님 "학사에서 수업 메뉴 따로 빼서"): 머리 줄(과목 칩·차시 넣기·전자칠판)
// → 반 칩(반 고르기는 이 줄 하나에서만, 12-25)과 그 반 다음 차시·자료·[했어요] 한 줄 → 학기 지도 띠(lessonmap.js) → 진도표(줄 = 차시, 칸 = 반, 표만 굴러감) + 오른쪽 수업 카드(lesson-card.js).
// 시간표 [진도표]·'다음 N차시' 칩·브리핑 수업 카드·찾기·AI 채팅도 모두 이 화면으로(openLessons).
// - 칸 누르기 = 그 반이 '여기까지' 함(앞 차시도 ✓), 마지막 ✓ 를 다시 누르면 한 칸 되돌림. '이 칸만'은 줄 끝 ⋯ 나 칸 오른쪽 클릭
// - 차시는 여러 줄 붙여 넣기(엑셀 표도), 줄 ⠿ 를 끌어 순서 바꾸기, 자료는 주소·업무 폴더 파일(R5, 자리만)을 끌어 놓거나 [+ 자료]
// - 차시 줄 끝 ⋯(또는 오른쪽 클릭) = 이 칸만 체크·복사(바로 아래에)·자료·지우기 (12-16, ⋯ 는 12-25)
// - 평가계획서를 이으면 지필·수행평가가 차시 사이에 한 줄씩(lesson-evals.js, 차시 번호는 안 먹음)
// - 지우기·체크는 묻지 않고 하고 알림의 [되돌리기] (UI 규칙 13). 학생 정보는 없음
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, askConfirm, closeModals, emptyState, errorState, loadingState } from '../ui.js';
import { registerView, openTab, showView, on } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';
import { qrDataUrl } from './passes.js';
import { DESK_FILE_MIME, currentDeskDrag, clearDeskFileDrag } from '../filedrag.js';
import { rowMenu, moreButton, copyItem } from '../ctxmenu.js';
import { BASE } from '../desk-link.js';
import { rowsOf, dropSpot } from '../lesson-order.js';
import { evalRow, evalName, planButton, markSeen } from './lesson-evals.js';
import { lessonMap, followTable, showRow } from './lessonmap.js';
import { lessonCard } from './lesson-card.js';
import { pasteBox } from './lesson-paste.js';
import { linkForm as linkPop } from './lesson-links.js';
import { lessonRolled } from './rosterask.js';
import { settingsBtn } from '../gosettings.js';

// 시간표 칸의 반 글('2-3'·'2학년 3반'·'203')을 진도표 반 이름으로 (desk/lessons.py class_key 와 같게)
export function classKey(v) {
    const t = String(v || '').replace(/\s+/g, '');
    const m = t.match(/^(\d{1,2})(?:-|학년)(\d{1,2})반?$/);
    if (m && +m[1] && +m[2]) return `${+m[1]}-${+m[2]}`;
    if (/^\d{3}$/.test(t) && +t[0] && +t.slice(1)) return `${+t[0]}-${+t.slice(1)}`;
    return t.slice(0, 20);
}

// 시간표 칸 안 '다음 N차시' 칩. slot = /api/lessons/slots 의 한 칸
export function nextChip(slot, subj, cls) {
    if (!slot || !slot.total) return null;
    const ev = slot.eval;   // 다음 수업이 수행평가
    const end = slot.no == null && !ev;
    return el('button', { type: 'button', className: `lp-next${end ? ' end' : ''}`,
        title: ev ? `다음 수업은 ${evalName(ev)} — 눌러서 진도표 열기` : end ? `${cls} ${subj} 진도 끝` : `다음 ${slot.no}차시 ${slot.title} — 눌러서 자료 열기·진도 체크`,
        onclick: e => { e.stopPropagation(); openLessons({ subj, cls: classKey(cls) }); } },
        ev ? `다음 ${ev.name}` : end ? '진도 끝' : `다음 ${slot.no}차시`);
}

export const KIND_ICON = { doc: '📄', sheet: '📊', slide: '📽', form: '📝', drive: '📁', video: '▶', web: '🔗', file: '🗂' };
const md = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };

let state = null;   // 화면이 그려져 있는 동안 { courses, cid, cls, body, want, need, ready, draft, step: 카드에 펼친 차시, open: 좁은 화면에서 카드를 열었나 }
let last = { cid: null, cls: '' };   // 다른 메뉴에 갔다 와도 보던 과목·반 그대로

function renderPane(pane) {
    pane.classList.add('lp-pane');
    const body = el('div.lp');
    state = { courses: [], cid: last.cid, cls: last.cls, body, want: '', ready: false, draft: '' };
    clear(pane, body);
    clear(body, head(null), loadingState());
}

// 메뉴 [수업], 시간표의 '다음 N차시' 칩·[진도표], 브리핑 수업 카드가 모두 여기로. subj·cls 를 주면 그 과목·반을 골라 둠
export function openLessons({ subj = '', cls = '' } = {}) {
    closePopover();
    closeModals();   // 이 메뉴 위에 시간표 팝업이 떠 있었으면 닫고 보여 줌
    openTab({ id: 'lessons', title: '수업', menu: true, wide: true, render: renderPane,
        onClose() { state?.body.parentElement?.classList.remove('lp-pane'); state = null; } });   // 메뉴 칸은 다음 메뉴가 다시 씀
    if (subj) Object.assign(state, { want: subj, cls });
    load();
}

const load = guarded(async () => {
    const st = state;
    if (!st) return;
    let r;
    try { r = await api.get('/api/lessons?screen=1'); } catch (e) {
        if (st !== state) return;
        if (st.ready) throw e;   // 이미 보이는 표는 그대로 두고 알림만
        return clear(st.body, head(null), errorState(e.message, load));
    }
    if (st !== state) return;
    state.courses = r.courses;
    if (r.rolled) lessonRolled(r.rolled, load);
    state.need = r.need;
    state.plans = r.plans;
    state.drive = r.drive;
    state.week = r.week;
    if (state.want) {
        state.cid = (r.courses.find(c => c.subj === state.want) || {}).id ?? state.cid;
        state.want = '';
    }
    if (!r.courses.some(c => c.id === state.cid)) state.cid = r.courses[0]?.id ?? null;
    const c = cur();
    if (c && state.cls && !c.classes.includes(state.cls)) state.cls = '';
    render();
});

const cur = () => state?.courses.find(c => c.id === state.cid) || null;

function render() {
    const { body } = state;
    const c = cur();
    const same = state.ready && last.cid === state.cid;
    const at = same ? body.querySelector('.lp-wrap')?.scrollTop : null;   // 체크할 때마다 표가 맨 위로 튀지 않게
    last = { cid: state.cid, cls: state.cls };
    state.ready = true;
    clear(body, head(c), c ? [focusBar(c), map(c), tray(c), c.steps.length ? el('div.lp-main', table(c)) : addBox(c)] : noCourse());
    const wrap = body.querySelector('.lp-wrap');
    if (!wrap) return;
    drawCard();
    if (at != null) { wrap.scrollTop = at; return followTable(body); }
    // 처음 열 때: 다음에 할 차시(고른 반, 없으면 가장 앞선 반)가 보이게
    const nexts = c.steps.filter(s => (state.cls ? [state.cls] : c.classes).some(k => c.next[k] === s.id));
    const row = nexts.length && wrap.querySelector(`tr[data-id="${nexts.at(-1).id}"]`);
    if (row) wrap.scrollTop = Math.max(0, row.offsetTop - wrap.clientHeight / 2);
    followTable(body);
}

// ---------------------------------------------------------------- 오른쪽 수업 카드
const isWide = () => state.body.clientWidth >= 1200;   // lessons.css '@container (min-width: 1200px)' 과 같게
function cardStep(c) {   // 누른 차시, 없으면 고른 반(없으면 가장 앞선 반)의 다음 차시
    const nexts = c.steps.filter(s => (state.cls ? [state.cls] : c.classes).some(k => c.next[k] === s.id));
    return c.steps.find(s => s.id === state.step) || nexts.at(-1) || c.steps.at(-1);
}
function drawCard() {
    const c = cur(), main = state.body.querySelector('.lp-main');
    if (!c || !main) return;
    const s = cardStep(c);
    const card = lessonCard(c, s, { cls: state.cls, week: state.week, linkChip, close: closeCard,
        addLink: a => linkForm(a, s), slides: () => showSlides(s) });
    card.classList.toggle('open', !!state.open);
    main.querySelector('.lp-card')?.remove();
    main.append(card);
    state.body.style.setProperty('--lc-top', `${(state.body.querySelector('.lp-map') || main).offsetTop}px`);
    main.querySelectorAll('tr.lp-sel').forEach(x => x.classList.remove('lp-sel'));
    main.querySelector(`tr[data-id="${s.id}"]`)?.classList.add('lp-sel');
}
function openCard(id, slide = true) {   // slide: 좁은 화면에서도 밀려 나오게(글 칸을 누를 때는 아님)
    if (!slide && !isWide()) return;
    if (state.step === id && (state.open || !slide)) return;
    const was = state.open;
    Object.assign(state, { step: id, open: was });
    drawCard();
    if (!slide || was) return;
    state.open = true;
    const card = state.body.querySelector('.lp-card');
    card.getBoundingClientRect();   // 닫힌 모습을 한 번 그린 뒤 밀려 나오게
    card.classList.add('open');
}
function closeCard() {
    if (!state?.open) return;
    state.open = false;
    state.body.querySelector('.lp-card')?.classList.remove('open');
}
document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !state?.open || isWide() || document.querySelector('.modal-back, .pop-card')) return;
    if (document.activeElement?.closest('.lp-card')) document.activeElement.blur();   // 쓰던 글은 저장하고 닫음
    closeCard();
});

const pickClass = k => {
    state.cls = state.cls === k ? '' : k;
    state.step = null;   // 카드도 그 반의 다음 차시로
    render();
    if (!state.cls) return;   // 고른 반의 다음 줄이 안 보이면 거기로
    const c = cur(), me = c.due[k] ? ['eval', c.due[k]] : c.next[k] ? ['step', c.next[k]] : null;
    const tr = me && state.body.querySelector(`.lp-wrap tr[data-key="${me.join('-')}"]`), wrap = tr?.closest('.lp-wrap');
    if (tr && (tr.offsetTop - tr.offsetHeight < wrap.scrollTop || tr.offsetTop + tr.offsetHeight > wrap.scrollTop + wrap.clientHeight)) showRow(...me);
};
function map(c) {
    const order = rowsOf(c);
    return lessonMap(c, order, { cls: state.cls, redraw: render, drag: (n, me) => dragRow(n, c, order, me, null, true) });
}

// ---------------------------------------------------------------- 머리 줄: 제목·과목 칩·단추
function head(c) {
    return el('div.lp-courses.page-head', el('h1', '수업'), state.courses.map(c => el('button.lp-chip', {
        type: 'button', className: `lp-chip${c.id === state.cid ? ' on' : ''}`,
        onclick: () => { Object.assign(state, { cid: c.id, cls: '', step: null, open: false }); render(); } },
        el('b', c.title), el('span', c.classes.length ? `${c.classes.length}개 반` : '반 없음'))),
        c && el('button.icon-btn.lp-more', { type: 'button', title: '과목 이름·반 바꾸기, 지우기', 'aria-label': '과목 설정',
            onclick: e => courseForm(e.currentTarget, cur()) }, icon('edit')),
        c && el('button.btn.small.lp-add', { type: 'button', onclick: e => courseForm(e.currentTarget) }, icon('plus'), '과목'),
        c && planButton(c, state.plans, load),
        el('span.spacer'),
        c?.steps.length ? el('button.btn.small', { type: 'button', title: '진도 계획을 붙여 넣어 차시 더하기', onclick: e => addPop(e.currentTarget, cur()) },
            icon('plus'), '차시 넣기') : null,
        el('button.btn.small', { type: 'button', title: '전자칠판에서 지금 반 자료를 열고 진도를 체크하는 화면', onclick: e => boardPop(e.currentTarget) },
            icon('lessons'), '전자칠판'),
        el('button.btn.small', { type: 'button', title: '이번 주 시간표 보기·수업 바꾸기', onclick: () => showView('timetable') },
            icon('timetable'), '시간표'));
}

function noCourse() {
    const make = e => courseForm(e.currentTarget);
    if (!state.need) return emptyState('진도표를 만들 과목이 없어요. 과목과 반을 적으면 시작돼요', { label: '+ 과목 만들기', onClick: make });
    const file = state.need === 'file';
    const box = emptyState(file ? '학교 시간표 엑셀을 불러오면 내 과목과 반으로 진도표가 저절로 생겨요' : '시간표에서 내 이름을 고르면 내 과목과 반으로 진도표가 저절로 생겨요',
        { label: file ? '시간표 불러오기' : '내 이름 고르기', onClick: () => showView('timetable') });
    box.querySelector('.btn').classList.add('primary');
    box.append(el('button.btn.ghost', { type: 'button', onclick: make }, '시간표 없이 과목 만들기'));
    return box;
}

function courseForm(anchor, c = null) {
    const subj = el('input', { value: c?.subj || '', placeholder: '과목 (예: 통합과학)', disabled: !!c, maxLength: 40 });
    const title = el('input', { value: c && c.title !== c.subj ? c.title : '', placeholder: '보이는 이름 (비우면 과목 이름)', maxLength: 60 });
    const classes = el('input', { value: (c?.classes || []).join(', '), placeholder: '반 (예: 2-1, 2-3)' });
    const save = guarded(async () => {
        const list = classes.value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
        if (c) {
            const r = await api.put(`/api/lessons/courses/${c.id}`, { title: title.value, classes: list });
            classToast(c, r);
        }
        else {
            const r = await api.post('/api/lessons/courses', { subj: subj.value, title: title.value, classes: list });
            if (state) state.cid = r.id;
        }
        closePopover();
        load();
    });
    const del = c && el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
        closePopover();
        if (!(await askConfirm(`'${c.title}' 진도표를 지울까요?\n차시 ${c.steps.length}개와 반별 진도·자료 주소가 모두 지워져요.`,
            { title: '과목 지우기', ok: '지우기', danger: true }))) return;
        await api.del(`/api/lessons/courses/${c.id}`);
        if (state) state.cid = null;
        load();
    }) }, '과목 지우기');
    const form = el('form.lp-form', { onsubmit: e => { e.preventDefault(); save(); } },
        el('label.field', el('span', '과목'), subj), el('label.field', el('span', '이름'), title),
        el('label.field', el('span', '반'), classes),
        el('div.row', del, el('span.spacer'), el('button.btn.small.primary', { type: 'submit' }, c ? '저장' : '만들기')));
    openPopover(anchor, { title: c ? '과목 바꾸기' : '과목 더하기', body: form, width: 340 });
    (c ? title : subj).focus();
}

// 반을 빼도 진도 체크는 서버에 남음(2026-12-24, desk/lessons.py update_course) — 뺀 것과 돌아온 것을 알려 줌
function classToast(c, { gone, back }) {
    const names = Object.keys(gone), left = names.filter(k => gone[k]), again = Object.keys(back);
    const say = [names.length && `${names.join(', ')} 반을 뺐어요.${left.length ? ' 진도 체크는 남겨 두어서 반을 다시 적으면 돌아와요.' : ''}`,
        again.length && `${again.join(', ')} 반의 진도 체크가 돌아왔어요.`].filter(Boolean).join(' ');
    if (!say) return;
    toast(say, 'info', 7000, names.length ? { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.put(`/api/lessons/courses/${c.id}`, { classes: c.classes });
        load();
    }) } } : {});
}

// ---------------------------------------------------------------- 고른 반: 다음 차시 한 줄
function focusBar(c) {
    const cls = state.cls;
    if (!c.classes.length) return el('div.lp-focus.muted', '반이 없어요. 위 연필 단추에서 반을 적어 주세요.');
    if (!cls) return el('div.lp-focus',
        el('div.lp-pick', c.classes.map(k => classChip(c, k))), el('span.muted', c.steps.length ? '반을 누르면 다음 차시와 자료가 여기 나와요' : '아래에 진도 계획을 붙여 넣으면 반마다 진도를 체크할 수 있어요'));
    const sid = c.next[cls];
    const s = c.steps.find(x => x.id === sid);
    const doneN = Object.keys(c.done[cls] || {}).length;
    const ev = c.evals.find(e => e.area_id === c.due[cls]);
    return el('div.lp-focus',
        el('div.lp-pick', c.classes.map(k => classChip(c, k))),
        ev ? el('div.lp-now',
            el('b', '다음 수업은 평가'), el('span.lp-now-t', { title: evalName(ev) }, evalName(ev)),
            s ? el('span.muted.lp-then', `그다음 ${s.no}차시`) : null, el('span.spacer'),
            el('button.btn.primary', { type: 'button', onclick: guarded(() => markSeen(ev.area_id, ev.cells[cls].key, `${cls} ${ev.name}`, load)) }, icon('check'), '오늘 봤어요'))
          : s ? el('div.lp-now',
            el('b', `${s.no}차시`), el('button.lp-now-t', { type: 'button', title: `${s.title} — 수업 카드 보기`, onclick: () => openCard(s.id) }, s.title || '(내용 없음)'),
            el('span.lp-links', s.links.map(linkChip)),
            el('span.spacer'),
            el('button.btn.primary', { type: 'button', onclick: () => mark(c, cls, s.id, 'done') }, icon('check'), `${s.no}차시 했어요`))
          : el('div.lp-now',
            el('b', c.steps.length ? `${c.steps.length}차시 모두 했어요` : '차시를 먼저 넣어 주세요'),
            el('span.muted', c.steps.length ? ` · ${doneN}개 ✓` : '')));
}

function classChip(c, k) {
    const sid = c.next[k];
    const s = c.steps.find(x => x.id === sid);
    const ev = c.evals.find(e => e.area_id === c.due[k]);
    return el('button', { type: 'button', className: `lp-cls${state.cls === k ? ' on' : ''}`,
        onclick: () => pickClass(k) },
        el('b', k), el('span', ev ? `다음 ${ev.name}` : s ? `다음 ${s.no}` : c.steps.length ? '끝' : '—'));
}

// 자료 칩 하나(웹 주소는 새 탭, R5 업무 폴더 파일은 이 PC 프로그램으로) — 브리핑 '오늘 수업' 카드도 씀
export function linkChip(l) {
    if (l.kind === 'file') {   // R5 업무 폴더 파일: 이 PC 의 기본 프로그램으로 열기
        return el('a.lp-link', { href: '#', title: `업무 폴더: ${l.url}`, draggable: false,
            onclick: guarded(async e => { e.preventDefault(); await api.post('/api/filetags/open', { path: l.url }); }) },
            el('span.lp-k', KIND_ICON.file), l.title);
    }
    return el('a.lp-link', { href: l.url, target: '_blank', rel: 'noopener noreferrer', title: l.url, draggable: false },
        el('span.lp-k', KIND_ICON[l.kind] || '🔗'), l.title);
}

// ---------------------------------------------------------------- R3 전자칠판 링크·QR (desk/lessonboard.py)
async function boardPop(anchor) {
    const body = el('div.lp-board', el('p.muted', '불러오는 중…'));
    openPopover(anchor, { title: '전자칠판 수업 화면', body, width: 380 });
    const draw = guarded(async (r = null) => {
        r ||= await api.get('/api/lessons/board');
        if (!r.connected) return clear(body, el('p', '평가 클라우드에 선생님 계정을 먼저 연결해 주세요.'), el('div.row', el('span.spacer'), settingsBtn('evalcloud')));
        if (!r.url) return clear(body, el('p', '전자칠판에서 이 진도표를 열 링크를 만들어요. 칠판에는 학생 정보 없이 과목·반·차시·자료 주소·진도만 올라가요.'),
            el('div.row', el('span.spacer'), el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => draw(await api.post('/api/lessons/board/start'))) }, '링크 만들기')));
        const img = el('img.lp-qr', { alt: '전자칠판에서 찍을 QR' });
        qrDataUrl(r.url).then(src => { if (src) img.src = src; });
        clear(body,
            r.rules_ok === false && el('p.lp-warn', '게시된 Firebase 규칙이 예전 것이라 칠판이 안 열려요: ⚙ 설정 → 학생 태블릿 평가 → [규칙 복사] 뒤 콘솔에 붙여 넣고 [게시] 한 번(모든 기능 규칙이 하나로 들어 있어요)'),
            r.error && el('p.lp-warn', r.error),
            el('ol.lp-steps', el('li', '전자칠판 브라우저 주소 칸에 ', el('b', r.short), ' 입력'),
                r.phone ? el('li', '칠판에 뜬 QR 을 휴대폰 카메라로 찍고 텔레그램 [시작] — 한 번이면 그 칠판이 기억해요')
                    : el('li', '아래 번호 6자리를 칠판 숫자 판에 누르기 — 한 번이면 그 칠판이 기억해요')),
            r.phone ? el('p.muted', '휴대폰이 없을 땐 칠판 [번호로 열기]에 이 번호를 넣어요')
                : el('p.muted', '텔레그램을 연결하면 칠판 QR 을 휴대폰으로 찍어 열 수 있어요(⚙ 설정 → 텔레그램)'),
            r.pair ? el('div.lp-code', el('b', r.pair.code.replace(/(\d{3})(\d{3})/, '$1 $2')), el('span.muted', `${Math.ceil(r.pair.left / 60)}분 동안`))
                : el('p.muted', '번호 시간이 지났어요.'),
            el('div.row', el('button.btn.small', { type: 'button', onclick: guarded(async () => draw(await api.post('/api/lessons/board/pair'))) }, icon('refresh'), '새 번호'),
                el('span.spacer'), el('span.muted', '칠판에서 누른 체크는 2분 안에 여기에 들어와요')),
            el('details.lp-qr-more', el('summary', '휴대폰·태블릿으로 열기 (QR)'), img),
            el('div.row',
                el('button.btn.small', { type: 'button', onclick: guarded(async () => { await navigator.clipboard.writeText(r.url); toast('칠판 링크를 복사했어요'); }) }, icon('copy'), '긴 링크 복사'),
                el('button.btn.small', { type: 'button', onclick: guarded(async () => { const x = await api.post('/api/lessons/board/sync'); toast(`칠판 체크 ${x.pulled}개 반영`); load(); }) }, icon('refresh'), '지금 맞추기')),
            el('div.row',
                el('button.btn.small', { type: 'button', title: '옛 링크는 더 열리지 않아요',
                    onclick: guarded(async () => { if (await askConfirm('새 링크를 만들까요?\n전에 연결한 칠판에서는 더 열리지 않아요(번호를 다시 넣어야 해요).', { title: '링크 새로 만들기', ok: '새로 만들기' })) draw(await api.post('/api/lessons/board/start')); }) }, '링크 새로 만들기'),
                el('span.spacer'),
                el('button.btn.small.danger', { type: 'button',
                    onclick: guarded(async () => { if (await askConfirm('전자칠판 링크를 끌까요?\n칠판에 올린 진도표를 클라우드에서 지워요.', { title: '칠판 링크 끄기', ok: '끄기', danger: true })) { await api.post('/api/lessons/board/stop'); draw(); } }) }, '끄기')));
    });
    draw();
}

// ---------------------------------------------------------------- R2 드라이브에서 고르기
// 고르기는 도우미가 주는 작은 창(desk/lessondrive.py)에서만 — 구글 스크립트를 이 화면에 들이지 않음. 창이 닫히면 다시 읽음
function openPick(cid, step = null) {
    closePopover();
    const w = window.open(`${BASE}/drivepick/?course=${cid}${step ? `&step=${step}` : ''}`, 'td-drivepick', 'width=1080,height=740');
    if (!w) return toast('작은 창이 막혔어요. 주소창 오른쪽의 팝업 허용을 눌러 주세요', 'error');
    const t = setInterval(() => { if (w.closed) { clearInterval(t); load(); } }, 800);
}

function tray(c) {
    if (!c.inbox?.length) return null;
    return el('div.lp-tray', el('span.lp-tray-l', `고른 자료 ${c.inbox.length}`), el('span.muted', '차시 줄로 끌어 놓으세요'),
        c.inbox.map(f => {
            const chip = el('span.lp-lw.lp-tchip', { draggable: true, title: '차시 줄로 끌어 놓기' },
                el('span.lp-link', el('span.lp-k', KIND_ICON[f.kind] || '🔗'), f.title),
                el('button.lp-lx', { type: 'button', title: '고른 자료에서 빼기', 'aria-label': `${f.title} 빼기`, onclick: () => dropInbox(f) }, '×'));
            chip.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-lesson-inbox', String(f.id)); e.dataTransfer.effectAllowed = 'move'; });
            return chip;
        }));
}

const dropInbox = guarded(async f => {
    const r = await api.del(`/api/lessons/inbox/${f.id}`);
    toast(`'${f.title}' 를 뺐어요`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post(`/api/lessons/courses/${r.saved.course}/picked`, { files: [{ title: r.saved.title, url: r.saved.url }] });
        load();
    }) } });
    load();
});

// ---------------------------------------------------------------- 진도표
function table(c) {
    if (!c.steps.length) return null;
    const head = el('tr', el('th.lp-h'), el('th.lp-no', '차시'), el('th.lp-unit', '단원'), el('th.lp-title', '내용'), el('th.lp-res', '자료'),
        c.classes.map(k => el('th', { className: `lp-c${state.cls === k ? ' on' : ''}` }, k)),
        el('th.lp-x'));
    let prevUnit = null;
    const order = rowsOf(c);
    const rows = order.map(({ kind, row: s }) => {
        if (kind === 'eval') return dragRow(evalRow(c, s, { cls: state.cls, load }), c, order, { kind, id: s.area_id });
        const same = s.unit && s.unit === prevUnit;
        prevUnit = s.unit;
        return dragRow(stepRow(c, s, same), c, order, { kind, id: s.id }, s);
    });
    return el('div.lp-wrap', el('table.lp-table', { className: `lp-table${c.classes.length >= 7 ? ' many' : ''}` }, el('thead', head), el('tbody', rows)));
}

// 단원 이름만 바뀌었을 때: 표를 새로 그리지 않고(다음 칸에 쓰던 글이 남게) 단원 칸·지도·카드만 맞춤
function setUnits(c, ids, unit) {
    if (!state || cur()?.id !== c.id) return;
    const now = cur();
    let prev = null;
    for (const s of now.steps) {
        if (ids.includes(s.id)) s.unit = unit;
        const input = state.body.querySelector(`.lp-wrap tr[data-id="${s.id}"] .lp-unit input`);
        if (input) {
            if (input !== document.activeElement) input.value = s.unit;
            input.classList.toggle('same', !!s.unit && s.unit === prev);
        }
        prev = s.unit;
    }
    state.body.querySelector('.lp-map')?.replaceWith(map(now));
    if (!state.body.querySelector('.lp-card')?.contains(document.activeElement)) drawCard();
}

function stepRow(c, s, sameUnit) {
    const save = field => guarded(async e => {
        const v = e.target.value;
        if (v === (s[field] || '')) return;
        await api.put(`/api/lessons/steps/${s.id}`, { [field]: v });
        s[field] = v;
    });
    // 단원의 첫 줄을 고치면 그 단원으로 이어진 아래 차시까지 함께 (아래 줄은 단원 칸이 비어 보이므로, 12-28)
    const saveUnit = guarded(async e => {
        const v = e.target.value.trim(), old = s.unit || '';
        if (v === old) return;
        const { ids } = await api.put(`/api/lessons/steps/${s.id}`, { unit: v, run: old && !e.target.classList.contains('same') ? true : [s.id] });
        setUnits(c, ids, v);
        if (ids.length > 1) toast(`단원 이름을 ${ids.length}개 차시에 함께 고쳤어요`, 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
            await api.put(`/api/lessons/steps/${s.id}`, { unit: old, run: ids });
            setUnits(c, ids, old);
        }) } });
    });
    const unit = el('input.lp-in', { value: s.unit, className: `lp-in${sameUnit ? ' same' : ''}`, placeholder: '단원',
        'aria-label': `${s.no}차시 단원`, onchange: saveUnit, 'data-autosave': '' });
    const title = el('input.lp-in', { value: s.title, placeholder: '차시 내용', 'aria-label': `${s.no}차시 내용`, onchange: save('title'), 'data-autosave': '' });
    const tr = el('tr', { dataset: { id: s.id } },
        el('td.lp-h', el('span.lp-grip', { title: '끌어서 순서 바꾸기', onmousedown: () => { tr.draggable = true; } }, '⠿')),
        el('td.lp-no', el('button.lp-nob', { type: 'button', title: '수업 카드 보기 (목표·흐름·자료)', 'aria-label': `${s.no}차시 수업 카드`, onclick: () => openCard(s.id) }, s.no)),
        el('td.lp-unit', unit),
        el('td', title),
        el('td.lp-res', el('div.lp-links', s.links.map(l => el('span.lp-lw', linkChip(l),
            el('button.lp-lx', { type: 'button', title: '자료 빼기', 'aria-label': `${l.title} 빼기`, onclick: () => dropLink(l) }, '×'))),
            el('button', { type: 'button', className: `lp-plus${s.links.length ? '' : ' show'}`, title: '자료 주소 붙이기 (주소를 이 줄에 끌어 놓아도 돼요)',
                onclick: e => linkForm(e.currentTarget, s) }, '+ 자료'),
            el('button', { type: 'button', className: `lp-plus lp-slides dev-only${s.slides ? ' show has' : ''}`, title: '이 차시 슬라이드 보기·발표 (개발 중)',
                onclick: () => showSlides(s) }, icon('slides'), s.slides ? `슬라이드 ${s.slides}` : '슬라이드'))),
        c.classes.map(k => doneCell(c, s, k)),
        el('td.lp-x', moreButton(() => items(), `${s.no}차시: 이 칸만 체크·복사·지우기`)));
    tr.addEventListener('focusin', () => openCard(s.id, false));   // 넓은 화면: 글 칸을 눌러도 옆 카드가 그 차시로
    // 오른쪽 클릭: 복사·자료·지우기 (반 칸은 원래대로 '그 칸만', 글 쓰는 중인 칸은 브라우저 메뉴)
    // '이 칸만'은 고른 반 하나, 고른 반이 없으면 반마다 한 줄
    const items = () => [
        ...(state.cls ? [state.cls] : c.classes).map(k => ({ label: `${k} 이 칸만 ${c.done[k]?.[s.id] ? '체크 빼기' : '체크'}`, tip: '앞뒤 차시는 그대로 두고 이 차시만 체크하거나 뺌', onclick: () => mark(c, k, s.id, 'toggle') })),
        '-',
        { label: '수업 카드', onclick: () => openCard(s.id) },
        copyItem(() => copyStep(c, s), '단원·내용·목표·자료를 그대로 바로 아래 차시로 하나 더 만들어요'),
        { label: '+ 자료', onclick: () => linkForm(tr.querySelector('.lp-plus'), s) },
        document.body.classList.contains('dev') && { label: '슬라이드', onclick: () => showSlides(s) },
        '-',
        { label: '이 차시 지우기', danger: true, onclick: () => dropStep(s) },
    ];
    rowMenu(tr, items, { skip: e => !!e.target.closest('.lp-d') || (e.target.matches('input') && e.target === document.activeElement) });
    return tr;
}

// 순서 바꾸기(⠿ 끌기, 차시·평가 줄 모두) + 차시 줄(s)에는 주소·파일 끌어 놓기
const ROW_DRAG = { step: 'text/x-lesson-step', eval: 'text/x-lesson-eval' };
// across = 학기 지도의 칸(옆으로 늘어섬)
function dragRow(tr, c, order, me, s = null, across = false) {
    tr.dataset.key = `${me.kind}-${me.id}`;
    const isRow = t => Object.values(ROW_DRAG).some(x => t.includes(x));
    tr.addEventListener('dragstart', e => {
        e.dataTransfer.setData(ROW_DRAG[me.kind], String(me.id));
        e.dataTransfer.effectAllowed = 'move';
        tr.classList.add('lp-dragging');
    });
    tr.addEventListener('dragend', () => { if (!across) tr.draggable = false; tr.classList.remove('lp-dragging'); clearDrop(); });
    tr.addEventListener('dragover', e => {
        const t = e.dataTransfer.types;
        if (!isRow(t) && !s) return;
        if (!isRow(t) && !t.includes('text/x-lesson-inbox') && !t.includes(DESK_FILE_MIME) && !t.includes('text/uri-list') && !t.includes('text/plain')) return;
        e.preventDefault();
        clearDrop();
        tr.classList.add(isRow(t) ? (lowerHalf(e, tr, across) ? 'lp-drop-after' : 'lp-drop-before') : 'lp-drop-link');
    });
    tr.addEventListener('dragleave', e => { if (!tr.contains(e.relatedTarget)) tr.classList.remove('lp-drop-before', 'lp-drop-after', 'lp-drop-link'); });
    tr.addEventListener('drop', guarded(async e => {
        e.preventDefault();
        clearDrop();
        for (const kind of Object.keys(ROW_DRAG)) {
            const id = Number(e.dataTransfer.getData(ROW_DRAG[kind]));
            if (!id) continue;
            const spot = dropSpot(order, { kind, id }, me, lowerHalf(e, tr, across));
            if (!spot) return;
            if (kind === 'step') await api.post(`/api/lessons/steps/${id}/move`, spot);
            else await api.put(`/api/lessons/courses/${c.id}/evals/${id}`, spot);
            return load();
        }
        if (!s) return;
        const picked = Number(e.dataTransfer.getData('text/x-lesson-inbox'));
        if (picked) {
            await api.post(`/api/lessons/inbox/${picked}/place`, { step: s.id });
            toast(`${s.no}차시에 자료를 넣었어요`);
            return load();
        }
        let desk = null;   // R5 업무 폴더 창·찾기에서 끌어온 파일(여러 개도) — 파일은 그대로, 자리만 기억
        try { desk = JSON.parse(e.dataTransfer.getData(DESK_FILE_MIME) || 'null'); } catch { desk = null; }
        desk ||= currentDeskDrag();
        clearDeskFileDrag();
        if (desk?.files?.length) {
            let n = 0;
            for (const f of desk.files) { await api.post(`/api/lessons/steps/${s.id}/links`, { path: f.path, title: f.name }); n++; }
            toast(`${s.no}차시에 업무 폴더 파일 ${n}개를 붙였어요`);
            return load();
        }
        const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split('\n').map(x => x.trim()).find(x => /^https?:\/\//i.test(x));
        if (!url) return toast('http 로 시작하는 주소만 끌어 놓을 수 있어요', 'error');
        await api.post(`/api/lessons/steps/${s.id}/links`, { url });
        toast(`${s.no}차시에 자료를 붙였어요`);
        load();
    }));
    return tr;
}

const lowerHalf = (e, tr, across) => { const r = tr.getBoundingClientRect(); return across ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2; };
const clearDrop = () => state?.body.querySelectorAll('.lp-drop-before, .lp-drop-after, .lp-drop-link')
    .forEach(n => n.classList.remove('lp-drop-before', 'lp-drop-after', 'lp-drop-link'));

function doneCell(c, s, k) {
    const at = (c.done[k] || {})[s.id];
    const next = c.next[k] === s.id && !c.due[k];   // 바로 앞에 볼 평가가 있으면 '다음' 은 그 줄에
    const skipped = !at && (c.skipped?.[k] || []).includes(s.id);   // 12-10 점검 정할 것 라: 뒤 차시만 하고 건너뛴 칸
    return el('td', { className: `lp-c${state.cls === k ? ' on' : ''}` },
        el('button', { type: 'button', className: `lp-d${at ? ' done' : ''}${next ? ' next' : ''}`,
            title: at ? `${k} ${s.no}차시 ${md(at)}에 함 — 누르면 여기까지 (이 칸만은 줄 끝 ⋯)` : `${k} ${s.no}차시까지 했어요 (이 칸만은 줄 끝 ⋯)`,
            'aria-label': `${k} ${s.no}차시 ${at ? '함' : '안 함'}`,
            onclick: () => mark(c, k, s.id, at ? 'upto' : 'done'),
            oncontextmenu: e => { e.preventDefault(); mark(c, k, s.id, 'toggle'); } },
            at ? [el('span.lp-ck', '✓'), el('small', md(at))] : next ? [skipped && el('small', '건너뜀'), el('small', '다음')] : skipped ? el('small', '건너뜀') : ''));
}

const mark = guarded(async (c, cls, step, mode) => {
    const r = await api.post('/api/lessons/mark', { course: c.id, cls, step, mode });
    const no = c.steps.find(x => x.id === step)?.no;
    await load();
    const on = !!(cur()?.done[cls] || {})[step];
    toast(`${cls} ${no}차시${on ? (mode === 'toggle' ? ' ✓' : '까지 ✓') : ' ✓ 뺌'}`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post('/api/lessons/undo', { course: c.id, cls, done: r.before });
        load();
    }) } });
});

const linkForm = (anchor, s) => linkPop(anchor, s, { done: load, drive: () => openPick(cur().id, s.id) });

// 차시 슬라이드 창(web/js/slides/)은 처음 열 때만 받음
const showSlides = guarded(async s => (await import('../slides/window.js')).openSlides(s, { onClose: load }));

const dropLink = guarded(async l => {
    const r = await api.del(`/api/lessons/links/${l.id}`);
    toast(`'${l.title}' 자료를 뺐어요`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post(`/api/lessons/steps/${r.saved.step}/links`, r.saved.kind === 'file'
            ? { path: r.saved.url, title: r.saved.title } : { url: r.saved.url, title: r.saved.title });
        load();
    }) } });
    load();
});

// 차시 복사 (12-16 '복사 기능이 필요한 곳'): 같은 단원·내용·자료로 바로 아래 한 줄 — 알림 [되돌리기]
const copyStep = guarded(async (c, s) => {
    const r = await api.post(`/api/lessons/courses/${c.id}/steps`, { unit: s.unit || '', title: s.title || '', after: s.id });
    const id = r.ids[0];
    if (s.goal || s.flow) await api.put(`/api/lessons/steps/${id}/card`, { goal: s.goal, flow: s.flow });
    for (const l of s.links) await api.post(`/api/lessons/steps/${id}/links`, l.kind === 'file' ? { path: l.url, title: l.title } : { url: l.url, title: l.title });
    toast(`${s.no}차시를 바로 아래에 복사했어요${s.slides ? ' (슬라이드는 빼고)' : ''}`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.del(`/api/lessons/steps/${id}`);
        load();
    }) } });
    load();
});

const dropStep = guarded(async s => {
    const r = await api.del(`/api/lessons/steps/${s.id}`);
    toast(`${s.no}차시 '${s.title || '(내용 없음)'}' 를 지웠어요`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        const back = await api.post('/api/lessons/steps/restore', { saved: r.saved });
        if (back.lost) toast(`붙여 둔 자료 ${back.lost}개는 되살리지 못했어요. 다시 붙여 주세요`, 'warn', 6000);
        load();
    }) } });
    load();
});

// ---------------------------------------------------------------- 차시 붙여 넣기 (차시가 없으면 화면 가운데, 있으면 [차시 넣기] 작은 창)
function addPop(anchor, c) {
    openPopover(anchor, { title: '차시 넣기', body: addBox(c), width: 520 }).box.querySelector('textarea').focus();
}

const addBox = c => pasteBox(c, { draft: state.draft, keep: v => { if (state) state.draft = v; }, load });

on('timetable-changed', () => { if (state) load(); });   // 시간표를 불러오면 과목·반이 저절로 생김

registerView({ id: 'lessons', icon: '수업', label: '수업', noSide: true, renderSide() {}, open: () => openLessons() });
