// 쪽지처럼 떠 있는 작은 창 (0.6.145, 선생님 2026-12-04 "팝업도 진짜 쪽지처럼 플로팅 되고 크지 않게 화면 덜 가리게")
// - 머리(handle)를 끌어 옮김. 놓은 자리는 이 브라우저에 기억. 화면 밖으로 나가지 않게, 높이는 내용만큼(화면 아래 끝까지만).
// - 크기 바꾸기 (선생님 2026-12-07 "창 크기도 더 키울 수 있게"): resize 를 켜면 왼쪽·오른쪽·아래 가장자리와 아래 모서리를
//   끌어 넓히고, 머리를 두 번 누르면(또는 toggleBig) 크게 펼침 ↔ 원래 크기·자리. 크기도 기억.
// - 휴대폰 화면(좁음)은 CSS 가 전체 화면으로
const NARROW = '(max-width: 760px)';
const FORM = 'button, input, textarea, select, a, label';
// 밀려나온 AI 채팅창(#dock)이 떠 있으면 그 왼쪽까지만 씀: 공문을 보면서 AI 에게 물을 수 있게 (12-28 점검 A18).
// 창이 너무 좁아지면 비키지 않음 (채팅창이 앞에 뜸, desk.css)
function rightEdge(minW, margin) {
    const app = document.getElementById('app');
    const dock = document.getElementById('dock');
    if (!dock || !app?.classList.contains('dock-float') || !app.classList.contains('dock-slid')) return window.innerWidth;
    const x = window.innerWidth - dock.offsetWidth;
    return x >= minW + 2 * margin ? x : window.innerWidth;
}
// 아래 상태 줄(#statusbar) 위까지만: 크게 펼치면 [보내기] 아랫부분이 가려졌음 (12-28 점검 M17)
const bottomEdge = () => window.innerHeight - (document.getElementById('statusbar')?.offsetHeight || 0);
const EDGE = 7;   // 가장자리에서 이만큼 안쪽까지 '크기 바꾸기' 자리
const EDGE_CLASSES = ['fn-rs-e', 'fn-rs-w', 'fn-rs-s', 'fn-rs-se', 'fn-rs-sw'];

// defaultPos(): 옮긴 적이 없을 때 처음 자리 {x, y?} (y 가 없으면 위쪽 메뉴 바로 아래). 없으면 CSS 가 정한 곳
// resize: {minW, minH, bigW, defaultSize?} 를 주면 크기 바꾸기를 켬. defaultSize(): 바꾼 적 없을 때 처음 크기 {w, h} (선생님 12-08 "더 커도"). onBig(big): 크게/원래로 바뀔 때
export function floatNote(box, { key, handle = '.mcol-head', margin = 8, defaultPos = null, resize = null, onBig = null } = {}) {
    let pos = load(key);
    let size = resize ? load(`${key}-size`, 'w') : null;
    let before = null;   // 크게 펼치기 전 {pos, size} (null 이면 지금 크게 아님)
    function load(k, field = 'x') {
        try {
            const v = JSON.parse(localStorage.getItem(k) || 'null');
            if (!v) return null;
            if (field === 'w') return Number.isFinite(v.w) ? { w: v.w, h: Number.isFinite(v.h) ? v.h : null } : null;
            return Number.isFinite(v.x) && Number.isFinite(v.y) ? v : null;
        } catch { return null; }
    }
    function store(k, v) {
        try { v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k); } catch { /* 저장 못 해도 이번엔 그 자리 */ }
    }
    function save() {
        if (before) return;   // 크게 펼친 동안은 기억하지 않음 (다음에 열면 원래 크기)
        store(key, pos);
        if (resize) store(`${key}-size`, size);
    }
    const curSize = () => size || resize?.defaultSize?.() || null;   // 기억한 크기, 없으면 처음 크기(기억은 안 함)
    const right = () => rightEdge(resize?.minW || 320, margin);
    const narrow = () => !!window.matchMedia?.(NARROW).matches;
    const topLimit = () => 0 /* 0.6.163 위쪽 막대 없음(메뉴는 왼쪽) */ + margin;
    function applySize(y) {
        const size = curSize();
        if (!size || narrow()) {
            box.style.width = box.style.height = '';
            box.classList.remove('sized');
            return;
        }
        const minW = resize?.minW || 320;
        const minH = resize?.minH || 220;
        box.style.width = `${Math.round(Math.min(Math.max(size.w, minW), right() - 2 * margin))}px`;
        box.style.height = size.h ? `${Math.round(Math.min(Math.max(size.h, minH), bottomEdge() - y - margin))}px` : '';
        box.classList.toggle('sized', !!size.h);
    }
    function place() {
        if (box.hidden) return;
        const at = pos || defaultPos?.();
        if (!at || narrow()) {
            box.style.left = box.style.top = box.style.maxHeight = '';
            applySize(box.getBoundingClientRect().top || topLimit());
            return;
        }
        const y = Math.min(Math.max(at.y ?? 0, topLimit()), Math.max(topLimit(), window.innerHeight - 140));
        applySize(y);
        const w = box.offsetWidth || 400;
        const x = Math.min(Math.max(at.x, margin), Math.max(margin, right() - w - margin));
        box.style.left = `${Math.round(x)}px`;
        box.style.top = `${Math.round(y)}px`;
        box.style.maxHeight = `${Math.round(bottomEdge() - y - margin)}px`;
    }

    // 가장자리 찾기 (오른쪽 e, 왼쪽 w, 아래 s, 아래 모서리 se·sw). 위쪽은 머리 끌어 옮기기 자리라 뺌
    function edgeAt(e) {
        if (!resize || narrow() || before) return '';
        const r = box.getBoundingClientRect();
        const s = e.clientY >= r.bottom - EDGE;
        const east = e.clientX >= r.right - EDGE;
        const west = e.clientX <= r.left + EDGE;
        if (s && east) return 'se';
        if (s && west) return 'sw';
        return s ? 's' : east ? 'e' : west ? 'w' : '';
    }
    let resizing = false;
    box.addEventListener('pointermove', e => {
        if (resizing || box.classList.contains('moving')) return;
        const edge = edgeAt(e);
        box.classList.remove(...EDGE_CLASSES);
        if (edge) box.classList.add(`fn-rs-${edge}`);
    });
    box.addEventListener('pointerleave', () => { if (!resizing) box.classList.remove(...EDGE_CLASSES); });

    box.addEventListener('pointerdown', e => {
        if (e.button !== 0 || narrow()) return;
        const edge = edgeAt(e);
        if (edge) return startResize(e, edge);
        const h = e.target.closest?.(handle);
        if (!h || !box.contains(h) || e.target.closest(FORM)) return;
        e.preventDefault();
        const r = box.getBoundingClientRect();
        const dx = e.clientX - r.left;
        const dy = e.clientY - r.top;
        box.classList.add('moving');
        const move = ev => { pos = { x: ev.clientX - dx, y: ev.clientY - dy }; place(); };
        drag(move, () => box.classList.remove('moving'));
    });
    function startResize(e, edge) {
        e.preventDefault();
        e.stopPropagation();
        const r = box.getBoundingClientRect();
        const minW = resize.minW || 320;
        const minH = resize.minH || 220;
        resizing = true;
        box.classList.add('resizing');
        const move = ev => {
            let { left: x, width: w, height: h } = r;
            if (edge.includes('e')) w = Math.max(minW, Math.min(ev.clientX - r.left, right() - r.left - margin));
            if (edge.includes('w')) {
                const nx = Math.min(Math.max(margin, ev.clientX), r.right - minW);
                w = r.right - nx;
                x = nx;
            }
            if (edge.includes('s')) h = Math.max(minH, Math.min(ev.clientY - r.top, bottomEdge() - r.top - margin));
            size = { w, h: edge.includes('s') || curSize()?.h ? h : null };
            pos = { x, y: r.top };
            place();
        };
        drag(move, () => { resizing = false; box.classList.remove('resizing', ...EDGE_CLASSES); });
    }
    function drag(move, done) {
        const up = () => {
            done();
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            save();
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    }

    // 크게 펼치기 ↔ 원래대로 (머리 두 번 누르기). 크기 바꾸기가 없는 창은 예전처럼 처음 자리로
    function toggleBig() {
        if (!resize) { pos = null; save(); place(); return; }
        if (before) {
            ({ pos, size } = before);
            before = null;
        } else {
            before = { pos, size };
            const r = box.getBoundingClientRect();
            const w = Math.min(resize.bigW || 980, window.innerWidth - 2 * margin);
            const x = Math.min(r.left, window.innerWidth - w - margin);
            pos = { x: Math.max(margin, x), y: topLimit() };
            size = { w, h: bottomEdge() - 2 * margin };
        }
        box.classList.toggle('big', !!before);
        place();
        onBig?.(!!before);
    }
    box.addEventListener('dblclick', e => {
        if (!e.target.closest?.(handle) || e.target.closest(FORM)) return;
        toggleBig();
    });
    window.addEventListener('resize', place);
    const app = document.getElementById('app');   // 채팅창이 밀려나오거나 들어가면 다시 자리 잡음 (기억한 자리는 그대로라 닫으면 제자리로)
    if (app && window.MutationObserver) {
        let open = app.classList.contains('dock-slid');
        new MutationObserver(() => {
            if (open === app.classList.contains('dock-slid')) return;
            open = !open;
            place();
            setTimeout(place, 300);   // 가운데 칸이 다 넓어진 뒤 한 번 더 (크기를 그 너비로 정함)
        }).observe(app, { attributes: true, attributeFilter: ['class'] });
    }
    return { place, toggleBig, isBig: () => !!before };
}
