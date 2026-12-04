// 새로 온 쪽지 고르기 (0.6.138 새 쪽지 알림, msgnotify.js) — 화면 없이 시험할 수 있게 따로 둠
// memos: /api/items?source=cool&memo=1 목록, seen: 지난번에 본 가장 큰 쪽지 번호 (처음이면 null → 기준만 잡고 알림 없음)
export function pickFresh(memos, seen) {
    const list = Array.isArray(memos) ? memos : [];
    const max = list.reduce((a, m) => Math.max(a, Number(m.id) || 0), seen ?? 0);
    const unread = list.filter(m => m.status === 'new').length;
    const fresh = seen == null ? [] : list.filter(m => m.id > seen && m.status === 'new').sort((a, b) => b.id - a.id);
    return { fresh, unread, max };
}
