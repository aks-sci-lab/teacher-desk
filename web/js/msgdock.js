// 💬 왼쪽 끝 메신저 칸 (0.6.138, 선생님 2026-12-04 "AI 창처럼 메신저 메뉴를 왼쪽 끝에 넣어 두고(접을 수 있게) 메세지가 오면
// 팝업으로 표시 … 메신저가 한 페이지를 다 차지할 필요가 있을까" → 결정 '왼쪽 칸+알림, 크게 보기도').
// - 왼쪽 끝 얇은 '💬 메신저' 띠: 마우스를 1초 올려 두거나 누르면 밀려나옴 (움직임은 slidepanel.js, 오른쪽 AI 채팅창과 같음)
// - 📌 고정하면 늘 붙어 있고 화면이 옆으로 비킴 (화면 배치 msgPinned 에 저장). 24인치는 펼치면 화면이 비키고, 노트북은 위에 겹침
// - 칸 안 내용은 views/messenger.js 가 그림: 위 [💬 쪽지 | 👥 조직도] 바꿔 보기, 쪽지를 누르면 칸 옆 팝업(쪽지·첨부·답장 칸)
//   (선생님 2026-12-04 "왼쪽 칸에 조직도와 메세지를 전환 … 메시지 클릭하면 팝업으로 해당 메세지 및 첨부파일")
// - 띠의 숫자 = 아직 열어 보지 않은 받은 쪽지 수
import { el } from './ui.js';
import { getLayout, setLayout, on } from './shell.js';
import { slidePanel } from './slidepanel.js';

const app = document.getElementById('app');
const panel = el('aside#mdock', { 'aria-label': '💬 메신저' });
const badge = el('span.mdock-badge', { hidden: true });
const rail = el('div#mdock-rail', { title: '💬 메신저 — 마우스를 올려 두거나 누르면 열림, 파일을 끌어 놓으면 새 쪽지에 붙음', onclick: () => open() },
    el('button.dock-rail-tab', { type: 'button', 'aria-label': '메신저 열기' },
        el('span.dock-rail-ico', '💬'), el('span.dock-rail-lbl', '메신저'), badge));
const head = el('header.mdock-head');
const body = el('div.mdock-body');
panel.append(head, body);
app.append(rail, panel);

let handlers = { onShow() {}, onHide() {}, newMemo() {}, big() {} };
const pinned = () => !!getLayout().msgPinned;
const slide = slidePanel({
    name: 'msg', app, panel, rail, slidClass: 'mdock-slid',
    floating: () => !pinned(),
    // 쓰는 중이면 저절로 닫지 않음 (쓰는 칸은 칸 옆 팝업 #mpop 에 있음)
    stayOpen: () => [...document.querySelectorAll('#mdock .mc-body, #mpop .mc-body')].some(t => t.value.trim())
        || !!document.querySelector('#mdock .mc-files .md-file, #mpop .mc-files .md-file'),
    ignore: '#mpop, .modal-back, .sr-pop, #find, #toasts, #mnotify, #dw-strip, #drop-bar, .ctx-menu',
    // 쪽지를 보다가(칸을 눌러 쓰는 중) 떠 있는 문서 창(첨부 등)을 눌러도 칸·팝업은 그대로
    keepOnClick: (t, engaged) => engaged && !!t.closest?.('#dw-layer'),
    onShown: v => { if (v) handlers.onShow(); else if (!pinned()) handlers.onHide(); },
});

function open({ hover = false } = {}) {
    if (pinned()) { handlers.onShow(); return; }
    slide.open({ hover });
    if (slide.isShown()) handlers.onShow();
}

const pinBtn = el('button.icon-btn.dock-pin', { type: 'button', onclick: () => {
    const on = !pinned();
    setLayout({ msgPinned: on });
    if (!on) slide.open({ hover: false });
} }, '📌');
const foldBtn = el('button.icon-btn', { type: 'button', title: '메신저 닫기 (Esc)', 'aria-label': '메신저 닫기', onclick: () => {
    if (pinned()) setLayout({ msgPinned: false });
    slide.close();
} }, '«');
head.append(
    el('h2', '💬 메신저'),
    el('div.dock-actions',
        el('button.btn.small.primary', { type: 'button', title: '새 쪽지 쓰기', onclick: () => handlers.newMemo() }, '✉ 새 쪽지'),
        el('button.icon-btn', { type: 'button', title: '크게 보기 (사람 | 쪽지 목록 | 쪽지 — 여러 쪽지를 한꺼번에 정리할 때)', 'aria-label': '크게 보기',
            onclick: () => { slide.close(); handlers.big(); } }, '⤢'),
        pinBtn, foldBtn));

// 고정 켜고 끌 때: 고정이면 늘 펼쳐 둠 (화면은 옆으로 비킴)
function syncPin() {
    const on = pinned();
    app.classList.toggle('mdock-pinned', on);
    panel.classList.toggle('slid', on || slide.isShown());
    pinBtn.classList.toggle('on', on);
    pinBtn.setAttribute('aria-pressed', String(on));
    pinBtn.title = on ? '고정 풀기: 왼쪽 끝에 마우스를 올리면 밀려나오는 칸으로' : '고정: 왼쪽에 늘 붙여 두기';
    if (on) handlers.onShow();
    else if (!slide.isShown()) handlers.onHide();
}
on('layout', syncPin);
syncPin();

export const msgDock = {
    panel, body, rail,
    open,
    close: () => slide.close(),
    isShown: () => pinned() || slide.isShown(),
    engage: () => slide.engage(),
    setHandlers(h) { handlers = { ...handlers, ...h }; if (pinned()) handlers.onShow(); },
    setBadge(n) {
        badge.hidden = !n;
        badge.textContent = n > 99 ? '99+' : String(n || '');
        rail.title = n ? `💬 메신저 — 안 읽은 쪽지 ${n}개` : '💬 메신저 — 마우스를 올려 두거나 누르면 열림, 파일을 끌어 놓으면 새 쪽지에 붙음';
    },
};
