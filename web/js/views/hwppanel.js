// 한글 편집기 왼쪽 막대의 메뉴 탭 (0.6.139, 선생님 "왼쪽에 메뉴도 좀 더 한컴과 비슷하고 직관적이고 잘 보이게 해줘").
// 한글처럼 [파일·편집·서식·입력·표] 탭을 누르면 그 묶음만 보임 → 긴 스크롤 없이 한 화면.
// 표 칸을 누르면 [표] 탭이 저절로 열리고, 표 밖으로 나오면 앞에 보던 탭으로 돌아감 (한글의 표 탭처럼).
// ui.js 없이 요소를 만듦 → Node 에서 가짜 화면으로 시험 (tests/hwppanel.test.mjs)
function el(spec, attrs = {}, text = '') {
    const [tag, ...cls] = spec.split('.');
    const n = document.createElement(tag || 'div');
    for (const c of cls) n.classList.add(c);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'onclick') n.addEventListener('click', v);
        else if (k === 'dataset') Object.assign(n.dataset, v);
        else n.setAttribute(k, v);
    }
    if (text) n.textContent = text;
    return n;
}

const TAB_KEY = 'desk.hwp.tab';
const savedTab = () => { try { return localStorage.getItem(TAB_KEY) || ''; } catch { return ''; } };

// tabs: [[열쇠, 이름, 내용 요소], …] → { el, show(열쇠), current, inTable(참/거짓) }
export function menuTabs(tabs) {
    const keys = tabs.map(([k]) => k);
    const btns = new Map(), bodies = new Map();
    const strip = el('div.hwp-tabs', { role: 'tablist', 'aria-label': '메뉴' });
    const box = el('div.hwp-tabbox');
    box.append(strip);
    for (const [k, name, body] of tabs) {
        const b = el('button.hwp-tab', { type: 'button', role: 'tab', dataset: { tab: k }, onclick: () => api.show(k, true) }, name);
        body.setAttribute('role', 'tabpanel');
        btns.set(k, b); bodies.set(k, body);
        strip.append(b); box.append(body);
    }
    // ← → 로 탭 옮기기 (한글 메뉴처럼 글쇠로도)
    strip.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault(); e.stopPropagation();
        const i = keys.indexOf(api.current), n = keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length];
        api.show(n, true); btns.get(n).focus();
    });
    let before = null;   // 표 탭이 저절로 열리기 전에 보던 탭
    let wasIn = false;
    const api = {
        el: box,
        current: null,
        show(k, byUser = false) {
            if (!bodies.has(k)) k = keys[0];
            api.current = k;
            for (const [kk, b] of btns) { b.classList.toggle('on', kk === k); b.setAttribute('aria-selected', String(kk === k)); }
            for (const [kk, body] of bodies) body.hidden = kk !== k;
            if (byUser) { before = null; try { localStorage.setItem(TAB_KEY, k); } catch { /* 기억 못 해도 됨 */ } }
        },
        // 커서가 표 칸에 들어가면 [표] 탭, 나오면 앞 탭으로
        inTable(on) {
            btns.get('table')?.classList.toggle('ctx', !!on);
            if (on === wasIn) return;
            wasIn = !!on;
            if (on && api.current !== 'table') { before = api.current; api.show('table'); }
            else if (!on && api.current === 'table' && before) { const b = before; before = null; api.show(b); }
        },
    };
    const first = savedTab();
    api.show(keys.includes(first) && first !== 'table' ? first : 'format');
    return api;
}

// 0.6.2xx 선생님 "이것도 편집메뉴 펼치기" (엑셀 편집기처럼): 탭 없이 [파일·편집·서식·입력·표] 묶음을 위에서 아래로 모두 펼침.
// menuTabs 와 같은 모양({ el, show, current, inTable })이라 부르는 쪽은 그대로. 표 칸 안에 있으면 [표] 묶음 이름만 주황색.
export function flatMenu(tabs) {
    const box = el('div.hwp-tabbox.flat');
    const heads = new Map();
    for (const [k, name, body] of tabs) {
        body.removeAttribute('hidden');
        const sec = el('section.hwp-flat-sec', { dataset: { tab: k } });
        const h = el('h4.hwp-flat-h', {}, name);
        heads.set(k, h);
        sec.append(h, body);
        box.append(sec);
    }
    return {
        el: box,
        current: null,
        show() { /* 탭이 없으니 할 일 없음 */ },
        inTable(on) { heads.get('table')?.classList.toggle('ctx', !!on); },
    };
}
