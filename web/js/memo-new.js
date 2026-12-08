// 새로 온 쪽지 고르기 (0.6.145 새 쪽지 알림, msgnotify.js) — 화면 없이 시험할 수 있게 따로 둠
// memos: /api/items?source=cool&memo=1 목록, seen: 지난번에 본 가장 큰 쪽지 번호 (처음이면 null → 기준만 잡고 알림 없음)
export function pickFresh(memos, seen) {
    const list = Array.isArray(memos) ? memos : [];
    const max = list.reduce((a, m) => Math.max(a, Number(m.id) || 0), seen ?? 0);
    const unread = list.filter(m => m.status === 'new').length;
    const fresh = seen == null ? [] : list.filter(m => m.id > seen && m.status === 'new').sort((a, b) => b.id - a.id);
    return { fresh, unread, max };
}

// 💬 띠의 책갈피 (선생님 2026-12-04 "보낸사람 정도만 책갈피처럼"): 안 읽은 받은 쪽지를 보낸 사람마다 하나로 묶어 새것부터
// [{id, who, title, n, m, ids}] — m·id·title 은 그 사람의 가장 새 쪽지(누르면 이것부터), n 은 그 사람이 보낸 안 읽은 쪽지 수,
// ids 는 그 사람 쪽지 번호 모두(새것부터). 새 쪽지 알림 카드도 이것으로 보낸 사람마다 한 줄로 묶음(12-08 사용성 점검 ③)
export function unreadMarks(memos) {
    const by = new Map();
    for (const m of (Array.isArray(memos) ? memos : []).filter(x => x.status === 'new').sort((a, b) => b.id - a.id)) {
        const who = (m.who?.name || '').trim() || '?';
        const had = by.get(who);
        if (had) { had.n += 1; had.ids.push(m.id); }
        else by.set(who, { id: m.id, who, title: m.title || '', n: 1, m, ids: [m.id] });
    }
    return [...by.values()];
}
