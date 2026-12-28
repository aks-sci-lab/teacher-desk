// 공문(·직접 넣은 자료) 창: 쪽지처럼 옆에 떠 있는 창 하나 (2026-12-25 규칙 검토, docs/UI-RULES.md '업무 흐름 규칙' 1)
// - 뒤 화면이 그대로 눌러져서, 닫지 않고 목록의 다음 공문을 누르면 이 창의 내용만 바뀜(놓아둔 자리·크기 그대로).
// - 머리를 끌어 옮기고 가장자리를 끌어 넓힘, 머리 두 번(또는 [⤢])이면 크게 (floatnote.js, 자리·크기 기억).
// - 옮긴 적이 없으면 방금 누른 목록을 가리지 않는 쪽에 뜸.
// 돌려주는 것은 openPopup 의 tab 과 같은 모양(pane·rerender·setTitle·close)이라 자료 화면 코드(inbox.js)를 그대로 씀.
import { el, clear } from '../ui.js';
import { floatNote } from '../floatnote.js';
import { joinStack } from '../floatstack.js';

let cur = null;
const kindEl = el('strong.ip-kind', '공문');
const bigBtn = el('button.icon-btn', { type: 'button', 'aria-label': '창 크기', onclick: () => note.toggleBig() });
const body = el('div.ip-body');
const box = el('aside#ipop', { role: 'dialog', tabIndex: -1, hidden: true, onpointerdown: () => stack.front() },
    el('div.ip-head', kindEl, bigBtn,
        el('button.icon-btn', { type: 'button', title: '닫기 (Esc)', 'aria-label': '공문 창 닫기', onclick: () => cur?.close() }, '✕')),
    body);
document.body.append(box);
const stack = joinStack(box, () => cur?.close());

let clicked = null;   // 방금 누른 곳 (목록 칸)
document.addEventListener('pointerdown', e => {
    const card = e.target.closest?.('.card') || e.target.closest?.('li');
    clicked = card && !box.contains(card) ? { rect: card.getBoundingClientRect(), x: e.clientX } : null;
}, true);

// 일하는 칸(#main) 안: 왼쪽 메뉴와 붙여 둔 AI 채팅창은 가리지 않게
function area() {
    const r = document.getElementById('main')?.getBoundingClientRect();
    return r?.width > 300 ? { left: r.left + 8, right: r.right - 8 } : { left: 8, right: window.innerWidth - 8 };
}
function firstSize() {
    const a = area(), h = window.innerHeight;
    return { w: Math.max(420, Math.min(720, Math.round((a.right - a.left) * 0.6))), h: Math.round(h * (h < 800 ? 0.92 : 0.84)) };
}
// 누른 칸의 오른쪽 → 왼쪽 → 둘 다 좁으면 누른 자리의 반대쪽 끝
export function besideX({ left, right }, w, click) {
    if (!click) return right - w;
    if (click.rect.right + 10 + w <= right) return click.rect.right + 10;
    if (click.rect.left - 10 - w >= left) return click.rect.left - 10 - w;
    return click.x < (left + right) / 2 ? Math.max(left, right - w) : left;
}
let first = null;
const note = floatNote(box, { key: 'desk.ipop.pos', handle: '.ip-head', defaultPos: () => first,
    resize: { minW: 420, minH: 280, bigW: 1180, defaultSize: firstSize }, onBig: syncBig });
function syncBig(big) {
    bigBtn.textContent = big ? '⤡' : '⤢';
    bigBtn.title = big ? '원래 크기로 (머리 두 번 누르기)' : '크게 펼치기 (머리 두 번 누르기) — 가장자리를 끌어 넓혀도 됩니다';
}
syncBig(false);

// openItemWin({ id, itemId, render(pane, tab) → 그리기가 끝나는 Promise })
export function openItemWin(spec) {
    const pane = el('div.pane.on.ip-pane');
    const tab = {
        id: spec.id, itemId: spec.itemId, pane, popup: true,
        setKind(k) { if (cur === tab) kindEl.textContent = k; },
        setTitle(t) { if (cur === tab) box.setAttribute('aria-label', t); },
        close() {
            if (cur !== tab) return;
            cur = null;
            if (note.isBig()) note.toggleBig();   // 다음에 열면 원래 크기
            box.hidden = true;
            clear(body);
            stack.closed();
        },
        behind: () => stack.behind(),
        async rerender() {   // 끝냄·넣기 뒤 다시 그려도 읽던 자리 그대로
            if (cur !== tab) return;
            const at = body.scrollTop;
            await spec.render(pane, tab);
            if (cur === tab) body.scrollTop = at;
        },
    };
    box.dataset.item = spec.itemId ?? '';   // AI 채팅이 '이 공문' 을 알아듣게 (aidock-screen.js frontItemId)
    if (box.hidden) first = { x: Math.round(besideX(area(), firstSize().w, clicked)) };
    cur = tab;
    clear(body, pane);
    body.scrollTop = 0;
    box.hidden = false;
    stack.front();
    note.place();
    box.focus({ preventScroll: true });
    spec.render(pane, tab);
    return tab;
}
