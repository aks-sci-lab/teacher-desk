// 📋 브리핑 '오늘 수업' (12-09 선생님 "오늘 시간표만 브리핑으로 보내고 전체 시간표는 학사 팝업으로")
// - '지금' 위젯을 넓히면(가로 3칸 이상) 오늘 내 수업이 교시 카드 한 줄로: 교시·시각·반·과목·다음 차시
// - 카드를 누르면 그 자리 옆 작은 창(popover, 학사 학생 팝업과 같은 부품): 다음 차시·자료 · [N차시 했어요] · [진도표] · [시간표]
// - 진도 체크는 묻지 않고 하고 알림의 [되돌리기] (흐름 검토 공통 규칙). 학생 정보 없음
import { api } from '../api.js';
import { el, guarded, toast, nowHm } from '../ui.js';
import { showView } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';
import { openLessons, classKey, KIND_ICON } from './lessons.js';

let slots = null;          // /api/lessons/slots 결과 (브리핑을 다시 그릴 때마다 새로 읽음)
let slotsAt = 0;

async function loadSlots(force = false) {
    if (!force && slots && Date.now() - slotsAt < 30000) return slots;
    slots = (await api.get('/api/lessons/slots').catch(() => null))?.slots || {};
    slotsAt = Date.now();
    return slots;
}
const slotOf = l => slots?.[`${l.subj}|${classKey(l.cls)}`] || null;

function chipText(slot) {
    if (!slot || !slot.total) return '';
    return slot.no == null ? '진도 끝' : `다음 ${slot.no}차시`;
}

// 수업 작은 창
function lessonPop(anchor, l, x, redraw) {
    const slot = slotOf(l);
    const cls = classKey(l.cls);
    const time = l.start ? `${l.start}${l.end ? '~' + l.end : ''}` : '';
    const mark = guarded(async () => {
        const r = await api.post('/api/lessons/mark', { course: slot.course, cls, step: slot.step, mode: 'upto' });
        closePopover();
        await loadSlots(true);
        redraw();
        toast(`${cls} ${slot.no}차시까지 ✓`, 'info', 3500, { action: { label: '되돌리기', onClick: guarded(async () => {
            await api.post('/api/lessons/undo', { course: slot.course, cls, done: r.before });
            await loadSlots(true);
            redraw();
        }) } });
    });
    const body = el('div.tl-pop',
        el('dl.tl-pop-kv',
            time && [el('dt', '시각'), el('dd', time, x.cur ? el('span.tag.acc', '지금') : null, l.moved ? el('span.tag', '교체') : null)],
            l.note && [el('dt', '확인'), el('dd', l.note.text)],
            el('dt', '진도'), el('dd', !slot || !slot.total ? el('span.muted', '진도표가 아직 없어요')
                : slot.no == null ? '진도 끝' : [el('b', `${slot.no}차시`), ` ${slot.title || ''}`]),
            slot?.links?.length ? [el('dt', '자료'), el('dd', slot.links.map(k => el('a.lp-link', { href: k.url, target: '_blank', rel: 'noopener noreferrer', title: k.url },
                el('span.lp-k', KIND_ICON[k.kind] || '🔗'), k.title || k.url)))] : null),
        el('div.tl-pop-btns',
            slot?.step ? el('button.btn.small.primary', { type: 'button', onclick: mark }, `✓ ${slot.no}차시 했어요`) : null,
            el('button.btn.small', { type: 'button', onclick: () => { closePopover(); openLessons({ subj: l.subj, cls, onClose: () => { loadSlots(true).then(redraw); } }); } }, '진도표'),
            el('button.btn.small', { type: 'button', title: '바꿀 수업을 누르면 바꿀 수 있는 자리가 나와요', onclick: () => { closePopover(); showView('timetable'); } }, '시간표에서 바꾸기')));
    openPopover(anchor, { title: `${l.p}교시 · ${l.cls || ''} ${l.subj || ''}`.trim(), body, width: 340 });
}

// 교시 카드 한 줄. r = today-merge arrange() 결과(timeline 에 지난/지금/다음 표시), s = 브리핑 자료
export function lessonStrip(r, s) {
    const items = r.timeline.filter(x => x.type === 'lesson');
    const strip = el('div.tl-strip', { role: 'list', 'aria-label': '오늘 수업' });
    const draw = () => {
        strip.replaceChildren(...(items.length ? items.map(x => {
            const l = x.lesson;
            const slot = slotOf(l);
            const chip = chipText(slot);
            const card = el('button.tl-card', {
                type: 'button', role: 'listitem',
                className: ['tl-card', x.past && 'past', x.cur && 'cur', x.next && 'next', l.moved && 'moved'].filter(Boolean).join(' '),
                title: `${l.p}교시 ${l.cls || ''} ${l.subj || ''} — 눌러서 진도·자료`,
                onclick: e => { e.stopPropagation(); lessonPop(card, l, x, draw); } },
                el('span.tl-card-p', `${l.p}교시`, el('small', x.cur ? '지금' : l.start || '')),
                el('span.tl-card-c', el('b', l.cls || ''), ' ', l.subj || ''),
                slot?.no != null && slot.title ? el('span.tl-card-t', slot.title) : null,   // 다음 차시 이름 (화면이 높을 때만, CSS)
                chip ? el('span.tl-card-n', chip) : null,
                l.note ? el('span', { className: `tl-card-note ${l.note.level}`, title: l.note.text }, l.note.level === 'off' ? '수업 없음' : '확인') : null);
            return card;
        }) : [el('p.wg-now-l.muted', '오늘 수업 없음')]));
    };
    draw();
    loadSlots().then(draw, () => {});
    return strip;
}

// 카드 머리 오른쪽 한 줄: 시각 · 남은 수업
export function lessonSide(r) {
    const left = r.timeline.filter(x => x.type === 'lesson' && !x.past).length;
    return `${nowHm()}${r.timeline.some(x => x.type === 'lesson') ? ` · 남은 수업 ${left}` : ''}`;
}
