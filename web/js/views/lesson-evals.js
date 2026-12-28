// 진도표의 평가 줄과 평가계획서 잇기 (12-24 선생님 "평가 계획서도 연동되?") — desk/lessonevals.py
// - 평가 줄은 차시 번호가 없고, ⠿ 로 끌면 자리만 바뀜. 이름·비율·시기는 평가계획서 것이라 여기서는 읽기만
// - 반 칸이나 평가 이름을 누르면 작은 창 하나: 계획서 요약 · 반마다 예정일과 본 날 · [평가에서 열기]
// - 본 날은 선생님이 넣거나 [오늘 봤어요] 를 눌렀을 때만 바뀜
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, toast, guarded, todayIso } from '../ui.js';
import { showView } from '../shell.js';
import { openExamArea } from '../lazyviews.js';
import { openPopover, closePopover } from '../popover.js';
import { rowMenu, moreButton } from '../ctxmenu.js';
import { dayPicks } from './evaldaypick.js';

const md = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };
export const evalName = e => [e.name, e.title].filter(Boolean).join(' · ');
const term = p => `${p.year}학년도 ${p.term}학기`;

// 본 날을 오늘로 (다음 수업 줄·브리핑이 같이 씀). 알림의 [되돌리기] 는 비움
export async function markSeen(area, key, label, after) {
    const put = done => api.put('/api/evalrun', { area_id: area, cls: key, done });
    await put(todayIso());
    await after();
    toast(`${label} 본 날을 오늘로 적었어요`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => { await put(''); await after(); }) } });
}

// ---------------------------------------------------------------- 표의 한 줄. tr 에 끌어 놓기는 lessons.js 가 붙임
export function evalRow(c, e, { cls, load }) {
    const tr = el('tr.lp-ev',
        el('td.lp-h', el('span.lp-grip', { title: '끌어서 자리 옮기기', onmousedown: () => { tr.draggable = true; } }, '⠿')),
        el('td.lp-no', el('span.lp-evtag', '평가')),
        el('td.lp-unit', el('span.lp-evn', e.name), e.ratio ? el('span.muted', ` ${e.ratio}%`) : null),
        el('td', el('button.lp-evt', { type: 'button', title: '반마다 예정일·본 날과 계획서 요약 보기', onclick: ev => evalPop(ev.currentTarget, c, e, load) },
            e.title || (e.kind === 'written' ? '지필평가' : '수행평가'))),
        el('td.lp-res', e.when ? el('span', `시기 ${e.when}`) : null, e.placed ? null : el('span.muted', `${e.when ? ' · ' : ''}끌어서 수업 사이에 놓으세요`)),
        c.classes.map(k => {
            const x = e.cells[k];
            const due = c.due[k] === e.area_id;
            if (!x.mine) return el('td', { className: `lp-c${cls === k ? ' on' : ''}` }, el('span.lp-evoff', { title: `${k} 은 공동 교사 몫이에요` }, '–'));
            return el('td', { className: `lp-c${cls === k ? ' on' : ''}` },
                el('button', { type: 'button', className: `lp-d${x.done ? ' done' : ''}${due ? ' next' : ''}`,
                    title: `${k} ${evalName(e)} — ${x.done ? `${md(x.done)}에 봄` : x.planned ? `${md(x.planned)} 예정` : '날짜 넣기'}`,
                    'aria-label': `${k} ${e.name} ${x.done ? '봄' : '아직'}`,
                    onclick: ev => evalPop(ev.currentTarget, c, e, load, k) },
                    x.done ? [el('span.lp-ck', '✓'), el('small', md(x.done))]
                        : x.planned ? [el('small', md(x.planned)), el('small', '예정')] : el('small', due ? '다음' : '날짜')));
        }),
        el('td.lp-x', moreButton(() => items(), `${e.name}: 반별 날짜·평가에서 열기·빼기`)));
    const items = () => [
        { label: '반별 날짜·계획서 요약', onclick: () => evalPop(tr.querySelector('.lp-evt'), c, e, load) },
        { label: '평가에서 열기', onclick: () => openInExam(e.area_id) },
        '-',
        { label: '진도표에서 빼기', danger: true, onclick: () => hide(c, e, load) },
    ];
    rowMenu(tr, items);
    return tr;
}

const setHidden = (c, e, hidden) => api.put(`/api/lessons/courses/${c.id}/evals/${e.area_id}`, { hidden });
const hide = guarded(async (c, e, load) => {
    await setHidden(c, e, true);
    toast(`${e.name} 줄을 진도표에서 뺐어요`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => { await setHidden(c, e, false); load(); }) } });
    load();
});

const openInExam = area => { closePopover(); openExamArea(area); };

// ---------------------------------------------------------------- 반별 예정일·본 날 표 (평가 첫 화면 evaldash.js 도 같이 씀)
// rows: [{ head: '작은 제목' } | { area, key: 서버의 반 이름, label: 보이는 반, name: 평가 이름, x: { planned, done }, on }]
// 날짜가 없는 반에는 내 수업 날 후보가 붙음(evaldaypick.js)
// saved(): 날짜 칸을 고친 뒤, seen(): [오늘 봤어요] 를 누른 뒤(작은 창은 닫힘) — 넣지 않으면 saved 와 같음
export function dayTable(rows, saved, seen = saved) {
    const lines = new Map();   // 줄 → 지금 tr
    const picks = dayPicks(rows, { saved, later: seen, redraw: r => { const old = lines.get(r); old.replaceWith(row(r)); } });
    const row = r => {
        const { x } = r;
        const input = (field, label) => el('input', { type: 'date', value: x[field], 'aria-label': `${r.label} ${label}`, onchange: guarded(async ev => {
            const v = ev.target.value;
            if (v && Number(v.slice(0, 4)) < 2000) return;   // 연도를 치는 중
            await api.put('/api/evalrun', { area_id: r.area, cls: r.key, [field]: v });
            x[field] = v;
            if (field === 'planned' && v && v < todayIso() && !x.done) toast(`${r.label} 예정일이 지난 날이에요. 이미 봤으면 '본 날'에 넣어 주세요.`, 'info', 6000, { key: 'evday' });
            if (field === 'done') tr.replaceWith(row(r));   // 예정일은 뒤 단추가 그대로라 치던 칸을 바꾸지 않음
            else picks.typed(r);
            picks.drawBar();
            saved();
        }) });
        const tr = el('tr', { className: r.on ? 'on' : '' }, el('th', r.label), el('td', input('planned', '예정일')), picks.cell(r), el('td', input('done', '본 날')),
            el('td', x.done ? el('span.lp-evok', '✓ 봄') : el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                closePopover();
                await markSeen(r.area, r.key, `${r.label} ${r.name}`, seen);
            }) }, '오늘 봤어요')));
        lines.set(r, tr);
        return tr;
    };
    const table = el('table', el('thead', el('tr', el('th', '반'), el('th', '예정일'), el('th', '내 수업 날'), el('th', '본 날'), el('th'))),
        el('tbody', rows.map(r => (r.head ? el('tr.lp-evhead', el('th', { colSpan: 5 }, r.head)) : row(r)))));
    setTimeout(picks.start);   // 창에 붙은 뒤에 후보를 받아 채움
    return el('div.lp-days', picks.note, picks.bar, table);
}

// ---------------------------------------------------------------- 평가 줄 작은 창
function evalPop(anchor, c, e, load, focus = '') {
    const mine = c.classes.filter(k => e.cells[k].mine);
    const facts = [e.kind === 'written' ? '지필평가' : '수행평가', e.ratio ? `반영 ${e.ratio}%` : '', e.when ? `시기 ${e.when}` : '', e.method].filter(Boolean);
    openPopover(anchor, { title: evalName(e), width: 680, body: el('div.lp-evpop',
        el('p', facts.join(' · ')), el('p.muted', `${c.plan.name} 평가계획서 (${term(c.plan)})`),
        mine.length ? dayTable(mine.map(k => ({ area: e.area_id, key: e.cells[k].key, label: k, name: e.name, x: e.cells[k], on: k === focus })), load)
            : el('p.muted', '반이 없어요. 위 연필 단추에서 반을 적어 주세요.'),
        el('div.row', el('span.spacer'), el('button.btn.small', { type: 'button', onclick: () => openInExam(e.area_id) }, icon('exam'), '평가에서 열기'))) });
}

// ---------------------------------------------------------------- 머리 줄 [평가계획서]
export function planButton(c, plans, load) {
    if (!c.plan && c.subject?.made && !plans.some(p => p.subject_id === c.subject.id)) return el('button.btn.small', { type: 'button', title: `${c.subject.name} 평가계획서에 지필·수행평가를 적으면 진도표에 저절로 들어와요`,
        onclick: () => showView('exam') }, icon('exam'), '평가계획서 쓰기');   // 과목만 있고 평가 줄이 아직 없음
    return el('button.btn.small', { type: 'button', title: c.plan ? `${c.plan.name} ${term(c.plan)} 평가계획서와 이어져 있어요` : '평가계획서의 지필·수행평가를 진도표에 한 줄씩 넣기',
        onclick: e => planPop(e.currentTarget, c, plans, load) }, icon('exam'), c.plan ? `평가 ${c.evals.length}` : '평가계획서 잇기');
}

function planPop(anchor, c, plans, load) {
    const pick = plan => guarded(async () => {
        closePopover();
        await api.put(`/api/lessons/courses/${c.id}/plan`, { plan });
        await load();
        toast(plan ? '평가계획서를 이었어요. 평가 줄을 끌어서 수업 사이에 놓으세요' : '평가 줄을 진도표에서 뺐어요. 계획서와 날짜는 그대로 있어요');
    });
    const goExam = el('button.btn.small', { type: 'button', onclick: () => { closePopover(); showView('exam'); } }, icon('exam'), '평가 메뉴 열기');
    const body = !plans.length
        ? el('div.lp-form', el('p', '아직 평가계획서가 없어요.'), el('p.muted', '평가 메뉴에서 과목과 영역(지필·수행)을 적으면, 이름이 같은 과목은 진도표에 저절로 들어와요.'), el('div.row', el('span.spacer'), goExam))
        : el('div.lp-form', el('p.muted', '어느 과목 계획서의 평가를 이 진도표에 넣을까요?'),
            el('div.lp-pick', plans.map(p => el('button', { type: 'button', className: `lp-chip${p.id === c.plan?.id ? ' on' : ''}`, onclick: pick(p.id) },
                el('b', p.name), el('span', `${term(p)} · 평가 ${p.n}`)))),
            c.evals_off.length ? el('div.lp-pick', el('span.muted', '뺀 평가'), c.evals_off.map(e => el('button.btn.small', { type: 'button', title: '진도표에 다시 넣기', onclick: guarded(async () => {
                closePopover();
                await setHidden(c, e, false);
                load();
            }) }, icon('plus'), e.name))) : null,
            el('div.row', c.plan || (c.subject && !c.subject.made) ? el('button.btn.small', { type: 'button', title: c.subject && !c.subject.made ? `'${c.subject.name}' 과 다른 과목이면 눌러 주세요` : '평가 줄을 진도표에서 빼기', onclick: pick(null) }, '잇지 않기') : null, el('span.spacer'), goExam));
    openPopover(anchor, { title: `${c.title} 평가계획서`, body, width: 420 });
}
