// 자료가 바뀌어(새 쪽지가 옴 등) 목록을 새로 받을 때, 읽던 쪽지가 그대로면 그 칸은 다시 그리지 않음
// (전에는 긴 쪽지를 읽다가 위로 튀고 [자료] 탭이 [메시지] 탭으로 돌아갔음, 12-28 받은 자료·메신저 점검 M4)
import { api } from '../api.js';
import { el, guarded } from '../ui.js';
import { store } from '../store.js';
import { openSettings } from '../lazyviews.js';

const PAGE = 300;
export const memoLimit = state => ((state.max || PAGE) > PAGE ? { limit: String(state.max) } : {});
// 목록 끝의 [더 보기]: 전에는 300통에서 말없이 끊겼음 (12-28 점검 MN1)
export function moreMemos(state, reload) {
    const n = state.max || PAGE;
    if (state.memos.length < n || n >= 5000) return null;
    return el('button.btn.small.mm-more', { type: 'button', onclick: guarded(async () => { state.max = n + PAGE; await reload(); }) }, `최근 ${n}통까지 보여요 · 더 보기`);
}
// 더 남아 있으면 '300+' (잘린 수를 전체처럼 보이지 않게)
export const memoCount = state => `${state.memos.length}${state.memos.length >= (state.max || PAGE) ? '+' : ''}`;
// 쿨메신저를 아직 안 정한 앱 (12-28 점검 N1)
export const noCool = () => (store.settings.coolmessenger_name || store.settings.coolmessenger_path ? null : el('div', el('p', '쿨메신저를 아직 연결하지 않았어요.'),
    el('button.btn.small', { type: 'button', onclick: () => openSettings('cool') }, '설정에서 연결하기')));

const spot = box => box?.querySelector('.md-scroll:not([hidden])');

// 돌려줌: 그대로 둘 쪽지 칸 (바뀌었거나 다른 쪽지로 갔으면 null)
export async function reloadKeeping(state, loadMemos, detailEl) {
    const was = state.detail, box = detailEl();
    const look = it => JSON.stringify([it, state.memos.find(m => m.id === was.id)]);
    const before = was && box && !state.writing && state.pick === was.id ? look(was.it) : '';
    await loadMemos();
    if (!before || state.pick !== was.id) return null;
    const it = await api.get(`/api/items/${was.id}`);
    if (state.writing || state.pick !== was.id || detailEl() !== box) return null;
    state.detail = { id: was.id, it };
    if (look(it) === before) return box;
    const old = spot(box), at = old?.scrollTop;
    const end = !!old?.classList.contains('md-chat') && old.scrollHeight - at - old.clientHeight < 24;   // 대화 맨 아래를 보고 있었으면 새 쪽지까지
      // 이 쪽지가 바뀌어(날짜를 일정에 넣음 등) 새로 그려도 읽던 자리로
    const back = () => { const s = state.pick === was.id && spot(detailEl()); if (s && (at || end)) s.scrollTop = end ? s.scrollHeight : at; };
    for (const ms of [0, 300]) setTimeout(back, ms);   // 주고받은 쪽지를 받아 온 뒤 그 쪽지로 다시 맞추므로 한 번 더
    return null;
}
