// ✍ 쓰던 쪽지(초안)와 못 보낸 쪽지 (12-24 고장: 첫 쪽지가 뒤에서 실패하면 쓰던 다음 쪽지의 받는 사람·제목·첨부가 첫 쪽지 것으로
// 바뀌어, 화면에 보이는 분이 아닌 다른 분께 갔음). 지키는 것 셋:
// 1. 못 보낸 쪽지는 초안이 비어 있을 때만 되돌리고, 무엇이든 쓰는 중이면 건드리지 않고 따로 남겨 [다시 쓰기]로 엶.
// 2. 초안이 화면 밖에서 바뀌면(되돌림·파일 붙이기) 지금 보이는 쓰는 칸을 바로 다시 그림 (sync).
// 3. 파일을 붙이는 동안(holding)에는 보내기·바꿔 열기를 막음 (늦게 온 파일이 다음 쪽지에 붙지 않게).
// 4. 받는 사람만 고르고 그만둔 초안은 버림 (idle — 12-25 고장: 그 사람들이 다음 쪽지에 남아 파일을 함께 받았음).
// 5. 말로 부탁한 받는 사람 가운데 못 정한 분(ask)이 남아 있으면 보내지 않음 (msgwho.js).
// 초안: {to, ask, title, body, files, fail, joined} — fail 은 되돌린 쪽지의 {msg, status, people}(왜 못 보냈는지, 쓰는 칸 아래에 보임), joined — 쓰던 쪽지에 받는 사람이 더해졌는지 (받는 분 모두를 [보내기] 위에 적음)
export function newDraft() {
    return { to: [], ask: [], title: '', body: '', files: [], fail: null, joined: false };
}

const FIELDS = ['to', 'ask', 'title', 'body', 'files', 'fail', 'joined'];
const waiting = new WeakMap();   // 초안 → 따로 남긴 쪽지들 [{to, title, body, files, fail, kind}]
const held = new WeakMap();      // 초안 → 지금 붙이는 중인 파일 일의 수
const views = new WeakMap();     // 초안 → 지금 보이는 쓰는 칸의 다시 그리기

export const waitingOf = draft => waiting.get(draft) || [];
export const isHeld = draft => (held.get(draft) || 0) > 0;
export const isBlank = d => !d.to.length && !d.ask?.length && !d.title.trim() && !d.body.trim() && !d.files.length;
// 받는 사람만 있고 쓴 것이 없음 (파일을 붙이는 중이면 쓰던 것)
export const idle = d => !isHeld(d) && isBlank({ ...d, to: [], ask: [] });
export const dropIdle = d => { if (idle(d)) { d.to = []; d.ask = []; } };
export const setView = (draft, fn) => { views.set(draft, fn); };
export const sync = draft => !!views.get(draft)?.();   // 쓰는 칸이 화면에 있으면 true

// 지금 내용을 떼어 내고 초안을 비움 ([보내기]: 보내는 것은 떼어 낸 사본, 그 뒤에 쓰는 것과 섞이지 않음)
export function takeDraft(draft) {
    const copy = { ...draft, to: [...draft.to], files: [...draft.files], fail: null };
    Object.assign(draft, newDraft());
    return copy;
}

// 못 보낸 쪽지 돌려놓기. 초안이 비어 있으면 그 자리에(kept null), 쓰는 중이면 따로 남김(kept).
// seen: 쓰는 칸이 화면에 있어 되돌린 것·남긴 줄이 보이는지 (안 보이면 부르는 쪽이 알림을 띄움)
export function giveBack(draft, memo) {
    const kept = isBlank(draft) && !isHeld(draft) ? null : { ...memo, kind: 'failed' };
    if (kept) waiting.set(draft, [...waitingOf(draft), kept]);
    else put(draft, memo);
    return { kept, seen: sync(draft) };
}

// [다시 쓰기]: 남긴 쪽지를 쓰는 칸으로. 쓰던 것이 있으면 버리지 않고 그 자리에 '쓰던 쪽지'로 남김
export function reopen(draft, memo) {
    if (!waitingOf(draft).includes(memo)) return true;   // 이미 열었음
    if (isHeld(draft)) return false;
    dropWaiting(draft, memo);
    if (!isBlank(draft)) waiting.set(draft, [...waitingOf(draft), { ...takeDraft(draft), kind: 'writing' }]);
    put(draft, memo);
    sync(draft);
    return true;
}

// 채운 쪽지로 엶 (AI 채팅에서 부탁한 쪽지). 쓰던 것이 있으면 버리지 않고 '쓰던 쪽지'로 남김. 파일을 붙이는 중이면 false
export function fillDraft(draft, memo) {
    if (isHeld(draft)) return false;
    dropIdle(draft);
    if (!isBlank(draft)) waiting.set(draft, [...waitingOf(draft), { ...takeDraft(draft), kind: 'writing' }]);
    put(draft, { ...newDraft(), ...memo });
    sync(draft);
    return true;
}

export function dropWaiting(draft, memo) {
    waiting.set(draft, waitingOf(draft).filter(x => x !== memo));
    sync(draft);
}

// 파일을 붙이는 일(올리기·복사·저장)을 하는 동안 이 초안을 잡아 둠
export async function holding(draft, work) {
    held.set(draft, (held.get(draft) || 0) + 1);
    try {
        return await work();
    } finally {
        held.set(draft, held.get(draft) - 1);
        sync(draft);
    }
}

// 저장해 둔 쪽지 되살리기 (msgkeep.js)
export function addWaiting(draft, memo) { waiting.set(draft, [...waitingOf(draft), { ...newDraft(), ...memo }]); }
export function refill(draft, memo) { put(draft, { ...newDraft(), ...memo }); }

function put(draft, memo) {
    for (const k of FIELDS) draft[k] = memo[k];
}
