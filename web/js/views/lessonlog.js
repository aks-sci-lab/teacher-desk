// 수업 기록 (선생님 12-30 "수업 한 마지막 내용이 표시되도록 / 시간표랑 연동해서"): 시간표 칸과 칸을 누르면 뜨는 작은 창
// - 지난 칸 = 그날 한 데까지, 앞으로 칸 = '지난 12/29 …'. 셈은 lesson-cells.js, 저장은 /api/lessons/log
// - 적기는 묻지 않고 하고 알림의 [되돌리기]. 다른 반이 최근에 한 데는 한 번 눌러 그대로 적음
import { api } from '../api.js';
import { el, guarded, toast, dayLabel, todayIso } from '../ui.js';
import { emit } from '../shell.js';
import { openPopover, closePopover, replacePopover } from '../popover.js';
import { cellNote, logKey } from '../lesson-cells.js';
import { classKey, openLessons } from './lessons.js';

const md = iso => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const nameOf = x => `${x.cls || ''} ${x.subj || ''}`.trim();

const save = guarded(async (at, text) => {
    const { before } = await api.put('/api/lessons/log', { ...at, text });
    closePopover();
    changed();
    if (before === text) return;
    toast(text ? `${nameOf(at)} 기록했어요` : `${nameOf(at)} 기록을 지웠어요`, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.put('/api/lessons/log', { ...at, text: before });
        changed();
    }) } });
});
function changed() {
    emit('lesson-log');          // 브리핑이 새로 읽게
    emit('timetable-changed');   // 시간표·브리핑 다시 그림
}

// 지난 수업 · 한 줄 적기 · 다른 반 최근 내용. at = { day, p, subj, cls }. 아직 안 온 날이면 지난 수업만
// main: 이 창의 주 단추가 [저장]인지 (진도표 [✓ 했어요] 가 있으면 그쪽)
export function logBox(at, main = true) {
    const box = el('div.ll-box', el('p.muted.small', '불러오는 중…'));
    guarded(async () => {
        const r = await api.get(`/api/lessons/log?${new URLSearchParams({ ...at, p: String(at.p) })}`);
        const future = at.day > todayIso();
        const line = el('input', { type: 'text', maxLength: 80, value: r.text, placeholder: '예: 53쪽 예제 3까지', 'aria-label': '어디까지 했나요' });
        const go = () => (line.value.trim() || r.text ? save(at, line.value.trim()) : toast('어디까지 했는지 적어 주세요'));
        line.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); });
        const last = r.last;
        box.replaceChildren(...[
            el('div.ll-last', last ? [el('span.muted.small', `지난 수업 ${dayLabel(last.day, false)}${last.p ? ` ${last.p}교시` : ' · 진도표 ✓'}`), el('b', last.text)]
                : el('span.muted.small', '지난 수업 기록이 아직 없어요')),
            !future && el('div.field', el('span', '이 수업은 어디까지 했나요'), el('div.row.ll-line', line,
                el('button', { type: 'button', className: `btn small${main ? ' primary' : ''}`, onclick: go }, '저장'))),
            !future && r.others.length > 0 && el('div.field', el('span', '다른 반과 같은 데까지면 눌러 주세요'), el('div.ll-others', r.others.map(o =>
                el('button.chip', { type: 'button', title: `${o.cls} ${md(o.day)} — 눌러서 그대로 적기`, onclick: () => save(at, o.text) }, el('b', o.cls), ` ${o.text}`)))),
        ].filter(Boolean));
        replacePopover();
        if (!future && main) line.focus();
    })();
    return box;
}

// 시간표에 없는 수업(겨울 수업·보강): 과목·반을 고르거나 적고 한 줄. known = ['과목|반'] 최근 것부터
function otherBox(day, p, known, cur = null) {
    const subj = el('input', { type: 'text', maxLength: 40, value: cur?.subj || '', placeholder: '과목', 'aria-label': '과목' });
    const cls = el('input', { type: 'text', maxLength: 20, value: cur?.cls || '', placeholder: '반 (없으면 비움)', 'aria-label': '반' });
    const line = el('input', { type: 'text', maxLength: 80, value: cur?.text || '', placeholder: '예: 53쪽 예제 3까지', 'aria-label': '어디까지 했나요' });
    const go = guarded(async () => {
        if (!subj.value.trim() || !(line.value.trim() || cur)) return toast('과목과 어디까지 했는지를 적어 주세요');
        const at = { day, p, subj: subj.value.trim(), cls: classKey(cls.value) };
        await save(at, line.value.trim());
    });
    line.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) go(); });
    if (cur) subj.disabled = cls.disabled = true;   // 적은 것 고치기: 과목·반은 그대로
    return el('div.ll-box',
        !cur && known.length > 0 && el('div.ll-others', known.slice(0, 8).map(k => {
            const at = k.lastIndexOf('|'), s = k.slice(0, at), c = k.slice(at + 1);
            return el('button.chip', { type: 'button', onclick: () => { subj.value = s; cls.value = c; line.focus(); } }, nameOf({ subj: s, cls: c }));
        })),
        el('div.row.ll-line', subj, cls),
        el('div.field', el('span', '이 수업은 어디까지 했나요'), el('div.row.ll-line', line, el('button.btn.small.primary', { type: 'button', onclick: go }, '저장'))));
}

const knownOf = wk => Object.entries(wk?.last || {}).sort((a, b) => b[1].day.localeCompare(a[1].day)).map(([k]) => k);

function openOther(anchor, wk, day, p, cur = null) {
    openPopover(anchor, { title: `${dayLabel(day, false)} ${p}교시 · ${cur ? nameOf(cur) : '시간표에 없는 수업'}`, width: 380, body: otherBox(day, p, knownOf(wk), cur) });
}

// 수업 칸을 눌렀을 때. findSeat: [바꿀 자리 찾기] (바꿀 수 없는 칸이면 null)
export function openCell(anchor, { wk, day, p, l, extra = [], findSeat = null }) {
    const at = { day, p, subj: l.subj.trim(), cls: classKey(l.cls) };
    const btn = (label, onclick) => el('button.btn.small', { type: 'button', onclick }, label);
    openPopover(anchor, { title: `${dayLabel(day, false)} ${p}교시 · ${nameOf(l)}`, width: 380, body: el('div.ll-pop',
        logBox(at),
        el('div.tl-pop-btns',
            findSeat && btn('바꿀 자리 찾기', () => { closePopover(); findSeat(); }),
            btn('진도표', () => { closePopover(); openLessons({ subj: l.subj, cls: l.cls }); }),
            day <= todayIso() && btn(extra.length ? `${nameOf(extra[0])} 기록 고치기` : '다른 수업을 했어요', () => openOther(anchor, wk, day, p, extra[0] || null)))) });
}

// 시간표 칸 안의 글. 돌려주는 값을 칸에 그대로 넣음
export function noteEls(n) {
    return [
        n.text ? el('span.ll-t', { title: n.text }, n.text)
            : n.last ? el('span.ll-t', { title: `지난 수업 ${md(n.last.day)} ${n.last.text}` }, el('small', `지난 ${md(n.last.day)} `), n.last.text) : null,
        ...n.extra.map(x => el('span.ll-t', { title: `${nameOf(x)} ${x.text}` }, el('b', nameOf(x)), ` ${x.text}`)),
    ];
}

// 수업이 없는 칸: 시간표에 없는 수업의 기록을 보이고, 지난 날·오늘이면 눌러서 적음
export function emptyCell(wk, day, p, blocked) {
    const n = cellNote(wk, { day, p, l: null });
    const cls = `cell${blocked ? ' dblk' : ''}`;
    if (day > todayIso()) return el('td', { className: cls });
    const cur = n.extra[0] || null;
    const label = cur ? '눌러서 기록 고치기' : '시간표에 없는 수업을 했으면 눌러서 적기';
    const td = el('td', { className: `${cls} ll-free${cur ? ' les was' : ''}`, title: label, onclick: () => openOther(td, wk, day, p, cur) }, noteEls(n));
    return td;
}
export { cellNote, logKey };
