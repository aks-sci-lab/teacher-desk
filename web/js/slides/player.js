// 차시 슬라이드 넘기기. 앱의 발표 화면과 교실용 파일이 같은 함수를 씀 — 저장할 때 이 함수의 글을 그대로 파일에 넣으므로
// 바깥 것을 하나도 부르지 않아야 함(import·다른 함수 금지). stage: .sheet 들이 든 칸.
export function player(stage, { quit = null, at = 0 } = {}) {
    const doc = stage.ownerDocument, win = doc.defaultView;
    const sheets = [...stage.querySelectorAll('.sheet')];
    const items = s => [...s.querySelectorAll('[data-s]')];
    const last = s => Math.max(0, ...items(s).map(n => +n.dataset.s));
    let page = 0, step = 0, tap = true, down = null;

    const show = (p, s) => {
        page = Math.min(Math.max(p, 0), sheets.length - 1);
        step = Math.min(s, last(sheets[page]));
        sheets.forEach((n, i) => n.classList.toggle('on', i === page));
        items(sheets[page]).forEach(n => n.classList.toggle('off', +n.dataset.s > step));
        no.textContent = `${page + 1} / ${sheets.length}`;
    };
    // [크게]: 그림 하나를 화면 가득. 아무 데나 누르거나 아무 넘기기 단추나 누르면 돌아오고, 누르는 차례는 그대로
    let large = null;
    const small = () => { const on = !!large; large?.remove(); large = null; return on; };
    const next = () => { if (small()) return; if (step < last(sheets[page])) show(page, step + 1); else if (page < sheets.length - 1) show(page + 1, 0); };
    const prev = () => { if (small()) return; if (step > 0) show(page, step - 1); else if (page > 0) show(page - 1, Infinity); };   // 앞 장은 다 펼친 모습으로
    const fit = () => {
        const w = stage.clientWidth, h = stage.clientHeight, k = Math.min(w / 1920, h / 1080);
        sheets.forEach(n => { n.style.transform = `translate(${(w - 1920 * k) / 2}px, ${(h - 1080 * k) / 2}px) scale(${k})`; });
    };

    const button = (text, title, run) => {
        const b = doc.createElement('button');
        Object.assign(b, { type: 'button', textContent: text, title, tabIndex: -1 });
        b.setAttribute('aria-label', title);
        b.addEventListener('pointerdown', e => e.preventDefault());   // 초점을 안 가져가 Space 가 늘 '다음'
        b.addEventListener('click', e => { e.stopPropagation(); run(b); });
        return b;
    };
    const no = doc.createElement('span');
    no.className = 'no';
    const nav = doc.createElement('div');
    nav.className = 'nav';
    nav.append(button('◀', '앞으로 (←)', prev), no, button('▶', '다음 (→)', next),
        button('눌러 넘기기 켬', '화면을 누르면 넘어가게 할지. 전자칠판에서 펜으로 쓸 때는 끄세요', b => { tap = !tap; b.textContent = `눌러 넘기기 ${tap ? '켬' : '끔'}`; }));
    if (quit) nav.append(button('끝', '발표 끝내기 (Esc)', quit));
    else if (doc.documentElement.requestFullscreen) {
        nav.append(button('전체 화면', '전체 화면 켜고 끄기 (F)', full));
    }
    function full() { if (doc.fullscreenElement) doc.exitFullscreen(); else doc.documentElement.requestFullscreen().catch(() => {}); }
    stage.append(nav);

    sheets.forEach(s => s.querySelectorAll('.pic:not(.hole)').forEach(pic => pic.append(Object.assign(button('크게', '그림을 화면 가득 보기', () => {
        small();
        large = doc.createElement('div');
        large.className = 'large';
        large.append(pic.firstElementChild.cloneNode(true));
        large.addEventListener('click', e => { e.stopPropagation(); small(); });
        stage.append(large);
    }), { className: 'zoom' }))));

    const onDown = e => { down = { x: e.clientX, y: e.clientY }; };
    const onClick = e => {   // 펜으로 줄을 그은 것(8px 넘게 움직임)은 넘기기가 아님
        if (tap && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) next();
        down = null;
    };
    const onKey = e => {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        const run = { ArrowRight: next, ArrowDown: next, ' ': next, PageDown: next, ArrowLeft: prev, ArrowUp: prev, PageUp: prev,
            Home: () => show(0, 0), End: () => show(sheets.length - 1, Infinity), Escape: quit, f: quit ? null : full, F: quit ? null : full }[e.key];
        if (!run) return;
        e.preventDefault();
        e.stopImmediatePropagation();   // 뒤에 있는 팝업이 같이 닫히지 않게
        if (!small()) run();
    };
    stage.addEventListener('pointerdown', onDown);
    stage.addEventListener('click', onClick);
    win.addEventListener('keydown', onKey, true);
    win.addEventListener('resize', fit);
    fit();
    show(at, 0);
    return { next, prev, at: () => page, stop() { win.removeEventListener('keydown', onKey, true); win.removeEventListener('resize', fit); } };
}
