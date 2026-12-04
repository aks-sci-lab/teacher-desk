// 쪽지처럼 떠 있는 작은 창 (0.6.145, 선생님 2026-12-04 "팝업도 진짜 쪽지처럼 플로팅 되고 크지 않게 화면 덜 가리게")
// - 머리(handle)를 끌어 옮김. 놓은 자리는 이 브라우저에 기억, 머리를 두 번 누르면 처음 자리(CSS 가 정한 곳, 💬 칸 옆)로
// - 화면 밖으로 나가지 않게, 높이는 내용만큼(화면 아래 끝까지만). 휴대폰 화면(좁음)은 CSS 가 전체 화면으로
const NARROW = '(max-width: 760px)';
const FORM = 'button, input, textarea, select, a, label';

// defaultPos(): 옮긴 적이 없을 때 처음 자리 {x, y?} (y 가 없으면 위쪽 메뉴 바로 아래). 없으면 CSS 가 정한 곳
export function floatNote(box, { key, handle = '.mcol-head', margin = 8, defaultPos = null } = {}) {
    let pos = load();
    function load() {
        try {
            const v = JSON.parse(localStorage.getItem(key) || 'null');
            return v && Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null;
        } catch { return null; }
    }
    function save() {
        try { pos ? localStorage.setItem(key, JSON.stringify(pos)) : localStorage.removeItem(key); } catch { /* 저장 못 해도 이번엔 그 자리 */ }
    }
    const narrow = () => !!window.matchMedia?.(NARROW).matches;
    const topLimit = () => Math.round(document.getElementById('topbar')?.getBoundingClientRect().bottom || 0) + margin;
    function place() {
        if (box.hidden) return;
        const at = pos || defaultPos?.();
        if (!at || narrow()) { box.style.left = box.style.top = box.style.maxHeight = ''; return; }
        const w = box.offsetWidth || 400;
        const x = Math.min(Math.max(at.x, margin), Math.max(margin, window.innerWidth - w - margin));
        const y = Math.min(Math.max(at.y ?? 0, topLimit()), Math.max(topLimit(), window.innerHeight - 140));
        box.style.left = `${Math.round(x)}px`;
        box.style.top = `${Math.round(y)}px`;
        box.style.maxHeight = `${Math.round(window.innerHeight - y - margin)}px`;
    }
    box.addEventListener('pointerdown', e => {
        const h = e.target.closest?.(handle);
        if (!h || !box.contains(h) || e.button !== 0 || e.target.closest(FORM) || narrow()) return;
        e.preventDefault();
        const r = box.getBoundingClientRect();
        const dx = e.clientX - r.left;
        const dy = e.clientY - r.top;
        box.classList.add('moving');
        const move = ev => { pos = { x: ev.clientX - dx, y: ev.clientY - dy }; place(); };
        const up = () => {
            box.classList.remove('moving');
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            save();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    });
    box.addEventListener('dblclick', e => {
        if (!e.target.closest?.(handle) || e.target.closest(FORM)) return;
        pos = null;
        save();
        place();
    });
    window.addEventListener('resize', place);
    return { place };
}
