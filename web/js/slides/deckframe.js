// 밖에서 만든 HTML 슬라이드(덱)를 보여 주는 틀 (전자칠판 슬라이드 '가', 12-30). 거르기는 desk/deckclean.py.
// 장은 늘 스크립트와 바깥 주소를 막은 빈 페이지(web/deck.html) 안에만 넣는다. 틀에는 allow-same-origin 만 주어 이 코드가 줄을 켜고,
// 스크립트 허용은 절대 주지 않는다(시험 tests/deckframe.test.mjs 가 지킴). 데스크 화면에 덱의 글을 바로 넣지 않는다.
export const SANDBOX = 'allow-same-origin';
const W = 1920, H = 1080;

// 눌러서 나오는 차례: 번호(data-fragment-index)가 없는 것은 하나씩 먼저, 번호가 같은 것은 함께. nums = 줄마다 번호(없으면 null) → [[줄 자리…]…]
export function stepsOf(nums) {
    const by = new Map(), one = [];
    nums.forEach((n, i) => {
        if (n === null || n === '' || Number.isNaN(Number(n))) return one.push([i]);
        by.set(Number(n), [...(by.get(Number(n)) || []), i]);
    });
    return [...one, ...[...by.keys()].sort((a, b) => a - b).map(k => by.get(k))];
}

// host 안에 틀을 만들고 덱을 띄움. onMove(장, 줄, 줄 수). 돌려주는 값 { show, next, prev, at, fit }
export async function deckFrame(host, deck, { onMove = null } = {}) {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', SANDBOX);
    frame.title = '슬라이드';
    frame.className = 'dk-frame';
    frame.tabIndex = -1;
    const ready = new Promise((ok, no) => { frame.onload = ok; frame.onerror = no; });
    frame.src = new URL('../../deck.html', import.meta.url).href;
    host.append(frame);
    await ready;
    const doc = frame.contentDocument;
    if (!doc?.querySelector('meta[http-equiv="Content-Security-Policy"]')) throw new Error('슬라이드 틀을 열지 못했어요. 앱을 새로 고쳐 주세요');
    const style = doc.createElement('style');
    style.textContent = deck.fonts.map(f => `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-style:${f.style};src:url(data:font/woff2;base64,${f.data}) format('woff2')}`).join('') + deck.css;
    doc.head.append(style);

    let page = -1, step = 0, steps = [];
    const lines = () => [...doc.body.querySelectorAll('.fragment')];
    function show(p, s = 0) {
        p = Math.min(Math.max(p, 0), deck.slides.length - 1);
        if (p !== page) {
            page = p;
            doc.body.innerHTML = deck.slides[p].html;
            doc.body.querySelectorAll('img[src^="img/"]').forEach(n => {
                const pic = deck.pics[n.getAttribute('src').slice(4)];
                if (pic) n.src = pic; else n.remove();
            });
            steps = stepsOf(lines().map(n => n.getAttribute('data-fragment-index')));
        }
        step = Math.min(Math.max(s, 0), steps.length);
        const all = lines();
        steps.forEach((ns, i) => ns.forEach(n => all[n].classList.toggle('visible', i < step)));
        onMove?.(page, step, steps.length);
    }
    const fit = () => {
        const k = Math.min(host.clientWidth / W, host.clientHeight / H);
        frame.style.transform = `translate(${(host.clientWidth - W * k) / 2}px, ${(host.clientHeight - H * k) / 2}px) scale(${k})`;
    };
    fit();
    return {
        show, fit, at: () => page,
        next: () => (step < steps.length ? show(page, step + 1) : page < deck.slides.length - 1 && show(page + 1)),
        prev: () => (step > 0 ? show(page, step - 1) : page > 0 && show(page - 1, Infinity)),   // 앞 장은 다 펼친 모습으로
    };
}
