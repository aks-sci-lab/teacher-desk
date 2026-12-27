// 찾기 결과를 키보드로 고르기: 찾기 칸에서 ↓↑ 로 줄을 고르고 Enter 로 엶 (12-28 받은 자료·메신저 점검 S6)
const ROWS = '.sr-results li, .sr-results .ev a';

export function moveSel(box, step) {
    const rows = [...box.querySelectorAll(ROWS)];
    if (!rows.length) return;
    const at = rows.findIndex(r => r.classList.contains('key-on'));
    rows[at]?.classList.remove('key-on');
    const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length];
    next.classList.add('key-on');
    next.scrollIntoView({ block: 'nearest' });
}

// 고른 줄이 있으면 엶 (없으면 false → 찾기)
export function openSel(box) {
    const row = box && !box.hidden && box.querySelector('.sr-results .key-on');
    row?.click();
    return !!row;
}
