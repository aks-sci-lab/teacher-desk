// 📁 파일 탐색기 작은 도우미 (0.6.124 files.js 에서 나눔): 크기·날짜 글, 정렬

export function sizeText(n) {
    if (n == null) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// 정렬 (목록 머리글 눌러 정렬, 고른 것은 기억)
export const SORT_COLS = [['name', '이름 · 한 줄 요약', false], ['mtime', '수정한 날짜', true]];
export const RECENT_COLS = [['name', '이름 · 한 줄 요약', false], ['opened_at', '열어본 때', true]];

export const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
export function sortList(list, by) {
    const k = by.key;
    const val = f => k === 'mtime' ? f.mtime || 0 : k === 'opened_at' ? f.opened_at || 0 : 0;
    const out = [...list].sort((a, b) => collator.compare(a.name, b.name));
    if (k === 'name') return by.desc ? out.reverse() : out;
    return out.sort((a, b) => { const c = val(a) - val(b); return by.desc ? -c : c; });
}

export function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 0.6.65 열어본 시각: 방금 · 5분 전 · 오늘 14:20 · 어제 16:10 · 12월 1일
export function openedText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    const diff = (now - d) / 1000;
    if (diff >= 0 && diff < 60) return '방금';
    if (diff >= 0 && diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const days = Math.round((startOfToday - startOfDay) / 86400000);
    if (days === 0) return `오늘 ${hm}`;
    if (days === 1) return `어제 ${hm}`;
    return dateText(ts);
}
