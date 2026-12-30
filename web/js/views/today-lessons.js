// 📋 브리핑 '오늘 수업' (12-09 선생님 "오늘 시간표만 브리핑으로 보내고 전체 시간표는 학사 팝업으로")
// - '지금' 위젯을 넓히면(가로 3칸 이상) 오늘 내 수업이 교시 카드 한 줄로: 교시·시각·반·과목·다음 차시
// - 끝났는데 오늘 진도를 체크 안 한 수업은 그 카드에 [✓ N차시 했어요] 가 그날 끝까지 남음 (12-25: 10분 칩을 놓치면 두 번씩 누르던 것)
// - 카드를 누르면 그 자리 옆 작은 창(popover, 학사 학생 팝업과 같은 부품): 다음 차시·자료 · [N차시 했어요] · [진도표] · [시간표]
// - 진도 체크는 묻지 않고 하고 알림의 [되돌리기] (흐름 검토 공통 규칙). 학생 정보 없음
import { api } from '../api.js';
import { el, guarded, toast, nowHm, todayIso } from '../ui.js';
import { icon } from '../icons.js';
import { showView, on } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';
import { openLessons, classKey, linkChip } from './lessons.js';
import { isOff, nameWidths } from './today-merge.js';
import { evalName, markSeen } from './lesson-evals.js';
import { logBox } from './lessonlog.js';

let slots = null;          // /api/lessons/slots 결과 (브리핑을 다시 그릴 때마다 새로 읽음)
let slotsAt = 0;
on('lesson-log', () => { slotsAt = 0; });   // 수업 기록을 적으면 새로 읽음
on('view', () => { slotsAt = 0; });   // [수업] 화면에서 진도를 고치고 돌아오면 새로 읽음

async function loadSlots(force = false) {
    if (!force && slots && Date.now() - slotsAt < 30000) return slots;
    slots = (await api.get('/api/lessons/slots').catch(() => null))?.slots || {};
    slotsAt = Date.now();
    return slots;
}
const slotOf = l => slots?.[`${l.subj}|${classKey(l.cls)}`] || null;

// 학사일정 판정(timetable.day_note)을 풀어 쓴 말. maybe = 학년이 안 적힌 행사라 수업 시간이 바뀔 수도 있음
const noteWord = n => (n.level === 'off' ? `${n.text} — 수업 없음` : `${n.text} — 수업 시간이 바뀔 수 있어요`);

function chipText(slot) {
    if (!slot || !slot.total) return '';
    return slot.eval ? `다음 ${slot.eval.name}` : slot.no == null ? '진도 끝' : `다음 ${slot.no}차시`;
}

// 진도 체크 한 번: 묻지 않고 하고 알림의 [되돌리기] (작은 창·'오늘 남은 것'·'방금 끝난 수업 ✓' 이 같이 씀)
// 다음 수업이 수행평가면 [오늘 봤어요] = 그 반의 본 날
const doneParts = slot => (slot.eval ? [slot.eval.name, ' 봤어요'] : [`${slot.no}차시`, ' 했어요']);
const doneWord = slot => doneParts(slot).join('');
const markSlot = (slot, cls, redraw) => guarded(async () => {
    if (slot.eval) {
        closePopover();
        return markSeen(slot.eval.area, slot.eval.key, `${cls} ${slot.eval.name}`, async () => { await loadSlots(true); redraw(); });
    }
    const r = await api.post('/api/lessons/mark', { course: slot.course, cls, step: slot.step, mode: 'done' });
    closePopover();
    await loadSlots(true);
    redraw();
    toast(`${cls} ${slot.no}차시까지 ✓`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.post('/api/lessons/undo', { course: slot.course, cls, done: r.before });
        await loadSlots(true);
        redraw();
    }) } });
});

// 다음 차시 슬라이드 창(web/js/slides/)은 처음 열 때만 받음. play: 열자마자 발표
const showDeck = guarded(async (slot, play = false) =>
    (await import('../slides/window.js')).openSlides({ id: slot.step, no: slot.no, title: slot.title }, { play }));

// 수업 작은 창
function lessonPop(anchor, l, x, redraw) {
    const slot = slotOf(l);
    const cls = classKey(l.cls);
    const time = l.start ? `${l.start}${l.end ? '~' + l.end : ''}` : '';
    const mark = markSlot(slot, cls, redraw);
    const body = el('div.tl-pop',
        el('dl.tl-pop-kv',
            time && [el('dt', '시각'), el('dd', time, x.cur ? el('span.tag.acc', '지금') : null, l.moved ? el('span.tag', '교체') : null)],
            l.note && [el('dt', '확인'), el('dd', noteWord(l.note))],
            el('dt', '진도'), el('dd', !slot || !slot.total ? el('span.muted', '진도표가 아직 없어요')
                : slot.eval ? [el('b', '평가'), ` ${evalName(slot.eval)}`] : slot.no == null ? '진도 끝' : [el('b', `${slot.no}차시`), ` ${slot.title || ''}`]),
            slot?.links?.length && !slot.eval ? [el('dt', '자료'), el('dd', slot.links.map(k => linkChip({ ...k, title: k.title || k.url })))] : null,
            slot?.slides && !slot.eval ? [el('dt.dev-only', '슬라이드'), el('dd.dev-only', `${slot.slides}장`,   // 개발 중 기능이라 개발자 모드에서만
                el('button.btn.small', { type: 'button', title: '전체 화면으로 (Esc 로 끝)', onclick: () => { closePopover(); showDeck(slot, true); } }, icon('play'), '발표'),
                el('button.btn.small', { type: 'button', onclick: () => { closePopover(); showDeck(slot); } }, '열기'))] : null),
        logBox({ day: todayIso(), p: l.p, subj: l.subj.trim(), cls }, !(slot?.step || slot?.eval)),
        el('div.tl-pop-btns',
            slot?.step || slot?.eval ? el('button.btn.small.primary', { type: 'button', onclick: mark }, `✓ ${doneWord(slot)}`) : null,
            el('button.btn.small', { type: 'button', onclick: () => { closePopover(); openLessons({ subj: l.subj, cls }); } }, '진도표'),
            el('button.btn.small', { type: 'button', title: '시간표에서 수업을 누르고 [바꿀 자리 찾기]', onclick: () => { closePopover(); showView('timetable'); } }, '시간표에서 바꾸기')));
    openPopover(anchor, { title: `${l.p}교시 · ${l.cls || ''} ${l.subj || ''}`.trim(), body, width: 380 });
}

// 교시 카드 한 줄. r = today-merge arrange() 결과(timeline 에 지난/지금/다음 표시), s = 브리핑 자료
// redraw: 진도를 체크하면 머리 줄 칩·'오늘 남은 것' 숫자도 같이 바뀌게 브리핑을 다시 그림
export function lessonStrip(r, s, redraw) {
    const items = r.timeline.filter(x => x.type === 'lesson');
    const strip = el('div.tl-strip', { role: 'list', 'aria-label': '오늘 수업' });
    // 글자 크기는 CSS 가 카드 크기에 맞춰 정함(widgets.css '오늘 수업'). 가장 긴 이름이 들어가는 크기로 카드 모두 같게
    const [one, two] = nameWidths(items.map(x => `${x.lesson.cls || ''} ${x.lesson.subj || ''}`));
    strip.style.setProperty('--one', one);
    strip.style.setProperty('--two', two);
    strip.classList.toggle('has-note', items.some(x => x.lesson.note));
    const draw = () => {
        const todo = new Map(uncheckedLessons(r).map(u => [u.l, u.slot]));
        strip.replaceChildren(...(items.length ? items.map(x => {
            const l = x.lesson;
            const slot = slotOf(l);
            const chip = chipText(slot);
            const left = todo.get(l);
            const card = el('button.tl-card', {
                type: 'button',
                className: ['tl-card', left && 'todo', x.past && 'past', x.cur && 'cur', x.next && 'next', l.moved && 'moved'].filter(Boolean).join(' '),
                title: `${l.p}교시 ${l.cls || ''} ${l.subj || ''} — 눌러서 진도·자료`,
                onclick: e => { e.stopPropagation(); lessonPop(card, l, x, redraw); } },
                el('span.tl-card-p', el('span', l.p, el('span.tl-card-u', '교시')), el('small', x.cur ? '지금' : l.start || '', x.next ? el('span.tl-card-nw', ' 다음') : null)),
                el('span.tl-card-c', el('b', l.cls || ''), el('span.tl-card-s', ` ${l.subj || ''}`)),
                slot?.eval || (slot?.no != null && slot.title) ? el('span.tl-card-t', slot.eval ? slot.eval.title : slot.title) : null,   // 다음 차시 이름 (화면이 높을 때만, CSS)
                chip && !left ? el('span.tl-card-n', chip.startsWith('다음 ') ? [el('span.tl-card-nx', '다음 '), chip.slice(3)] : chip) : null,
                l.note ? el('span', { className: `tl-card-note ${l.note.level}`, title: noteWord(l.note) },   // 카드가 넓으면 무슨 행사 때문인지까지
                    l.note.level === 'off' ? '수업 없음' : [el('span.tl-note-x', '시간 '), '확인'], el('span.tl-note-x', ` · ${l.note.text}`)) : null);
            return el('div.tl-cell', { role: 'listitem' }, card, left ? el('button.tl-done', { type: 'button', title: `${doneWord(left)} — 진도 체크 (되돌리기 있음)`,
                onclick: markSlot(left, classKey(l.cls), redraw) }, '✓ ', doneParts(left)[0], el('span.tl-done-w', doneParts(left)[1])) : null);
        }) : [el('p.wg-now-l.muted', '오늘 수업 없음')]));
    };
    draw();
    loadSlots().then(draw, () => {});
    return strip;
}

// 카드 머리 오른쪽 한 줄: 시각 · 남은 수업
export function lessonSide(r) {
    const live = r.timeline.filter(x => x.type === 'lesson' && !isOff(x.lesson));
    const left = live.filter(x => !x.past).length;
    return `${nowHm()}${live.length ? ` · 남은 수업 ${left}` : ''}`;
}

// ---------------------------------------------------------------- 체크 안 한 수업 (12-21 B5 '오늘 남은 것'·'방금 끝난 수업 ✓')
// 오늘 끝난 수업 가운데, 진도표가 있고 남은 차시가 있는데 오늘 그 반 진도를 아직 체크 안 한 것. 같은 반·과목이 하루 두 번이면 끝난 수만큼 체크했는지 봄(줄은 하나)
export const hasPlan = r => r.timeline.some(x => x.type === 'lesson' && slotOf(x.lesson)?.total);   // 오늘 수업에 차시를 적은 진도표가 하나라도 있는지 ([수업]을 열면 생기는 빈 진도표는 아님)
export function uncheckedLessons(r) {
    const ended = new Map();   // '과목|반' → 오늘 끝난 수업들
    for (const { lesson: l } of r.timeline.filter(x => x.type === 'lesson' && x.past && !isOff(x.lesson))) {
        const key = `${l.subj}|${classKey(l.cls)}`;
        ended.set(key, [...(ended.get(key) || []), l]);
    }
    return [...ended.values()].flatMap(all => {
        const slot = slotOf(all[0]), list = all.filter(l => !slot?.logged?.includes(l.p));   // 어디까지 했는지 직접 적은 수업은 뺌
        const n = slot?.done_today || 0;
        return (slot?.step || slot?.eval) && n < list.length ? [{ l: list[n], last: list.at(-1), slot }] : [];
    });
}
// 슬롯(진도표)을 읽은 뒤 할 일: 브리핑은 처음 그릴 때 아직 슬롯이 없을 수 있음
export const whenSlots = fn => loadSlots().then(fn, () => {});

const hm = t => { const [h, m] = String(t || '').split(':').map(Number); return h * 60 + m; };
// 방금(끝나고 10분 안) 끝난 수업 하나 → 머리 줄 칩 '✓ 3교시 2-3 3차시 했어요'. 없으면 null
export function endedChip(r, redraw) {
    const now = hm(nowHm());
    const u = uncheckedLessons(r).find(({ last: l }) => l.end && now >= hm(l.end) && now - hm(l.end) <= 10);
    if (!u) return null;
    const cls = classKey(u.l.cls);
    return el('button.btn.small.ended-chip', { type: 'button', title: `방금 끝난 ${u.last.p}교시 수업 진도를 체크해요 (되돌리기 있음)`,
        onclick: markSlot(u.slot, cls, redraw) }, `✓ ${u.last.p}교시 ${cls} ${doneWord(u.slot)}`);
}

// '체크 안 한 수업 N' 을 누르면 뜨는 작은 창 안: 그 수업들 한 줄씩 + [✓ N차시 했어요]
export function uncheckedList(r, redraw, soft = false) {
    const list = uncheckedLessons(r);
    return el('ul.left-pop', list.length ? list.map(({ l, slot }) => {
        const cls = classKey(l.cls);
        return el('li', el('span.left-pop-t', el('b', `${l.p}교시 ${cls}`), ` ${l.subj || ''} · ${slot.eval ? evalName(slot.eval) : `${slot.no}차시 ${slot.title || ''}`}`),
            el('button', { type: 'button', className: `btn small ${soft ? 'soft' : 'primary'}`, onclick: markSlot(slot, cls, redraw) }, `✓ ${doneWord(slot)}`));
    }) : [el('li.muted', '체크할 수업이 없어요')]);
}
