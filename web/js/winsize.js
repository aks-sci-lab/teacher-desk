// 팝업 크기 바꾸기 (선생님 2026-12-16 "팝업은 화면 가운데에 띄우고 이동 및 크기 변경 가능하게")
// makeResizable(box) → 오른쪽·왼쪽·아래 가장자리와 아래 두 모서리에 손잡이를 붙여 끌면 크기가 바뀜.
// - 가운데에 떠 있는 팝업(ui.js modal)은 처음 끌 때 지금 자리에 고정(position: fixed)해서, 넓혀도 반대쪽이 움직이지 않게 함.
//   끌어 옮기기(makeDraggable)의 translate 는 그대로 더해지므로 둘이 부딪히지 않음.
// - 화면 밖으로 넘지 않음, 가장 작은 크기 minW × minH. reset() = 처음 크기·가운데로.
// - 좁은 화면(휴대폰, 760px 아래)은 팝업이 전체 화면이라 손잡이를 CSS 로 숨김.

const DIRS = ['e', 'w', 's', 'se', 'sw'];
const MARGIN = 4;

export function makeResizable(box, { minW = 320, minH = 180 } = {}) {
    if (!box) return { reset() {}, destroy() {} };
    const grips = DIRS.map(d => {
        const g = document.createElement('div');
        g.className = `win-grip win-grip-${d}`;
        g.dataset.dir = d;
        g.setAttribute('aria-hidden', 'true');
        g.title = '끌어서 크기 바꾸기';
        return g;
    });
    box.append(...grips);
    box.classList.add('resizable');
    let pinned = false;
    let stopNow = null;

    // 처음 크기를 바꿀 때: 가운데 정렬에서 빼고 지금 자리(왼쪽 위)에 고정
    const pin = () => {
        if (pinned) return;
        const r = box.getBoundingClientRect();
        const tf = getComputedStyle(box).transform;
        const t = tf && tf !== 'none' ? new DOMMatrixReadOnly(tf) : { m41: 0, m42: 0 };
        box.style.position = 'fixed';
        box.style.margin = '0';
        box.style.left = `${Math.round(r.left - t.m41)}px`;
        box.style.top = `${Math.round(r.top - t.m42)}px`;
        box.style.width = `${Math.round(r.width)}px`;
        box.style.height = `${Math.round(r.height)}px`;
        box.style.maxHeight = 'none';
        box.style.maxWidth = 'none';
        box.classList.add('sized');
        pinned = true;
    };

    const onDown = e => {
        if (e.button !== 0) return;
        const dir = e.currentTarget.dataset.dir;
        e.preventDefault();
        e.stopPropagation();
        pin();
        const r = box.getBoundingClientRect();
        const left0 = parseFloat(box.style.left) || 0;
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const sx = e.clientX, sy = e.clientY;
        box.classList.add('resizing');
        const move = ev => {
            const dx = ev.clientX - sx, dy = ev.clientY - sy;
            if (dir.includes('e')) box.style.width = `${Math.round(Math.max(minW, Math.min(r.width + dx, vw - MARGIN - r.left)))}px`;
            if (dir.includes('w')) {
                const w = Math.max(minW, Math.min(r.width - dx, r.right - MARGIN));
                box.style.width = `${Math.round(w)}px`;
                box.style.left = `${Math.round(left0 + (r.width - w))}px`;
            }
            if (dir.includes('s')) box.style.height = `${Math.round(Math.max(minH, Math.min(r.height + dy, vh - MARGIN - r.top)))}px`;
        };
        const up = () => {
            box.classList.remove('resizing');
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
            stopNow = null;
        };
        stopNow = up;
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
    };
    for (const g of grips) g.addEventListener('pointerdown', onDown);

    return {
        reset() {
            if (!pinned) return;
            pinned = false;
            for (const k of ['position', 'margin', 'left', 'top', 'width', 'height', 'maxHeight', 'maxWidth']) box.style[k] = '';
            box.classList.remove('sized');
        },
        destroy() {
            stopNow?.();
            for (const g of grips) { g.removeEventListener('pointerdown', onDown); g.remove(); }
        },
    };
}
