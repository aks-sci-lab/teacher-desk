// 브리핑: 오늘 수업이 모두 끝나면 '오늘 수업' 넓은 칸이 '오늘 남은 것'으로 바뀜 (12-25)
// 세 칸 = 체크 안 한 수업(그 자리에서 ✓) · 오늘까지 할 일 · 안 읽은 자료. 끝난 교시 카드는 머리의 [오늘 수업 보기]로 다시 봄.
// 같은 화면의 작은 '오늘 남은 것' 위젯은 그동안 '오늘 수업' 요약이 되어 같은 것이 두 번 나오지 않음
import { el, SOURCE_NAMES } from '../ui.js';
import { openItem } from './inbox.js';
import { hasPlan, uncheckedLessons, uncheckedList, whenSlots } from './today-lessons.js';
import { isOff } from './today-merge.js';
import { loadBoard } from './today-widgets.js';

let peek = false;   // 끝난 뒤에도 교시 카드를 보는 중
const live = r => r.timeline.filter(x => x.type === 'lesson' && !isOff(x.lesson));
export const dayOver = r => { const list = live(r); return list.length > 0 && list.every(x => x.past); };
export const showLeft = r => dayOver(r) && !peek;
export const leftIsWide = r => showLeft(r) && loadBoard().some(x => x.id === 'now' && x.w >= 3 && x.opts.lesson !== false);

export function peekButton(redraw) {
    return el('button.card-more', { type: 'button', onclick: () => { peek = !peek; redraw(); } }, peek ? '오늘 남은 것 보기 ›' : '오늘 수업 보기 ›');
}

// 작은 위젯 자리: 끝난 수업 요약
export function lessonsDone(r, redraw) {
    const list = live(r);
    return el('div.wg-left', el('p.lb-done', `수업 ${list.length}개 모두 끝`), el('p.lb-done.muted', list.map(x => x.lesson.p).join('·'), '교시'), peekButton(redraw));
}

// openMust(단추)·openInbox(): 모두 보는 창
export function leftBoard(r, redraw, { openMust, openInbox }) {
    const col = (label, n, body, all) => el('section.lb-col',
        el('h4', all ? el('button.lb-h', { type: 'button', title: '눌러서 모두 보기', onclick: e => { e.stopPropagation(); all(e.currentTarget); } }, label) : label, el('b.lb-n', { className: `lb-n${n ? '' : ' zero'}` }, n || '✓')), body);
    const line = (text, side, onclick) => el('li', onclick ? el('button.lb-row', { type: 'button', title: text, onclick }, text) : el('span.lb-row', { title: text }, text), side ? el('span.lb-at', side) : null);
    const none = text => el('p.lb-none', text);
    const must = r.must.map(m => (m.type === 'ev' ? [m.ev.text || m.ev.item_title, m.ev.item_id, m] : m.type === 'ai' ? [m.ai.text, m.ai.itemIds[0], m] : [m.todo.text, m.todo.item_id, m]));
    const u = r.unread?.unread ?? r.inbox.length + (r.inboxMore || 0);
    const lessons = el('div');
    whenSlots(() => { lessons.hidden = !hasPlan(r);   /* 진도표를 안 만들었으면 칸을 뺌: 체크한 적이 없는데 '모두 체크했어요' 였음 (12-28 점검 B24) */ const n = uncheckedLessons(r).length; lessons.replaceChildren(col('체크 안 한 수업', n, n ? uncheckedList(r, redraw, true) : none('모두 체크했어요'))); });
    return el('div.lb', lessons,
        loadBoard().some(x => x.id === 'must') ? null :   // 바로 옆에 '오늘까지 할 일' 위젯이 있으면 같은 목록을 또 두지 않음 (12-28 점검 B25)
            col('오늘까지 할 일', must.length, must.length ? el('ul', must.map(([text, id, m]) => line(text, m.over ? '지남' : m.time || '', id ? () => openItem(id) : e => openMust(e.currentTarget)))) : none('오늘까지 할 일이 없어요'), must.length ? openMust : null),
        col('안 읽은 자료', u, r.inbox.length ? el('ul', r.inbox.map(x => line(x.item.title, x.item.sender || SOURCE_NAMES[x.item.source] || '', () => openItem(x.item.id)))) : none('모두 읽었어요'), u ? () => openInbox() : null));
}
