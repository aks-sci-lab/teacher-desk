// 💬 왼쪽 끝 메신저 칸 (0.6.145, 선생님 2026-12-04 "AI 창처럼 메신저 메뉴를 왼쪽 끝에 넣어 두고(접을 수 있게) 메세지가 오면
// 팝업으로 표시 … 메신저가 한 페이지를 다 차지할 필요가 있을까" → 결정 '왼쪽 칸+알림, 크게 보기도').
// - 왼쪽 끝 얇은 '💬 메신저' 띠: 마우스를 1초 올려 두거나 누르면 밀려나옴 (움직임은 slidepanel.js, 오른쪽 AI 채팅창과 같음)
// - 📌 고정하면 늘 붙어 있고 화면이 옆으로 비킴 (화면 배치 msgPinned 에 저장). 24인치는 펼치면 화면이 비키고, 노트북은 위에 겹침
// - 칸 안 내용은 views/messenger.js 가 그림: 위 [💬 쪽지 | 👥 조직도] 바꿔 보기, 쪽지를 누르면 칸 옆 팝업(쪽지·첨부·답장 칸)
//   (선생님 2026-12-04 "왼쪽 칸에 조직도와 메세지를 전환 … 메시지 클릭하면 팝업으로 해당 메세지 및 첨부파일")
// - 띠의 숫자 = 아직 열어 보지 않은 받은 쪽지 수. 그 아래 보낸 사람 이름 책갈피(선생님 "보낸사람 정도만 책갈피처럼", 한 사람에 하나),
//   누르면 칸을 펼치지 않고 그 쪽지만 작은 쪽지 창으로
import { el, clear } from './ui.js';
import { icon } from './icons.js';
import { unreadMarks, inboxMemoCount } from './memo-new.js';
import { getLayout, setLayout, on, emit } from './shell.js';
import { slidePanel } from './slidepanel.js';

const app = document.getElementById('app');
const panel = el('aside#mdock', { 'aria-label': '메신저' });
const badge = el('span.mdock-badge', { hidden: true });
const headCount = el('span.mdock-cnt', { hidden: true, title: '안 읽은 쪽지 + 할 일이 남은 쪽지 수' });
// 0.6.163 띠는 왼쪽 세로 메뉴 안 한 줄(#lm-msg)로: 메뉴 오른쪽 끝에서 칸이 밀려나옴
const rail = el('div#mdock-rail', { title: '메신저 — 마우스를 올려 두거나 누르면 열림, 파일을 끌어 놓으면 새 쪽지에 붙음', onclick: () => open() },
    el('button.dock-rail-tab', { type: 'button', 'aria-label': '메신저 열기' },
        el('span.dock-rail-ico', icon('messenger')), el('span.dock-rail-lbl', '메신저'), badge));
const head = el('header.mdock-head');
const body = el('div.mdock-body');
panel.append(head, body);
const slot = document.getElementById('lm-msg');
if (slot) slot.append(rail); else app.append(rail);
app.append(panel);

let handlers = { onShow() {}, onHide() {}, newMemo() {}, openMemo() {} };

// ---- 책갈피: 메신저 줄 아래 안 읽은 쪽지 보낸 사람 (띠 밖에 두어 마우스를 올려도 칸이 펼쳐지지 않음) ----
// 0.6.163 왼쪽 메뉴 안에 이름 앞 두 글자 동그라미 3개까지 + 나머지 '+N'
// 접힌 칸(아이콘만)에 낮은 창(노트북 150%)이면 2개까지: 메뉴가 굴리지 않고 다 보이게
const marksMax = () => (document.documentElement.classList.contains('lm-folded') && window.innerHeight < 720 ? 2 : 3);
const marks = el('div#mdock-marks');
(slot || document.body).append(marks);
let lastMarks = [];
function drawMarks() {
    const list = lastMarks;
    const more = el('button.mdock-mark.more', { type: 'button', title: '안 읽은 쪽지 더 보기 (메신저 펼치기)',
        onclick: () => open() });
    // 한 사람이 여러 개 보냈으면 이름 하나 + 개수, 누르면 그 사람의 가장 새 쪽지부터 (읽으면 다음 것)
    const items = list.map(x => {
        const tip = `${x.who} — ${x.title}${x.n > 1 ? ` 외 ${x.n - 1}개` : ''} (누르면 이 쪽지만 작은 창으로)`;
        return el('button.mdock-mark', { type: 'button', title: tip, 'aria-label': `안 읽은 쪽지: ${tip}`, onclick: () => handlers.openMemo(x.m) },
            shortWho(x.who), x.n > 1 ? el('span.mdock-mark-n', String(x.n)) : null);
    });
    // 메뉴가 굴러가 아래 이름('평가')이 잘리면 다 보일 때까지 동그라미를 하나씩 줄임 (12-25)
    const menu = document.getElementById('activity');
    for (let max = marksMax(); max >= 0; max--) {
        clear(marks, ...items.slice(0, max));
        if (items.length > max) {
            more.textContent = `+${items.length - max}`;
            marks.append(more);
        }
        if (!menu || menu.scrollHeight <= menu.clientHeight + 1) break;
    }
}
// '김가온 선생님' → '가온', '교무부' → '교무' (동그라미 안 두 글자)
// 창 크기를 끄는 동안 수십 번 오므로 멈춘 뒤 한 번. 메뉴가 늘거나(#activity-top) 찾기 칸을 여닫아 자리가 바뀌어도(#activity) 다시 맞춤
let resizeTimer = 0;
const redrawIfNeeded = () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(drawMarks, 150); };
const menuSize = new ResizeObserver(redrawIfNeeded);
for (const id of ['activity-top', 'activity']) { const n = document.getElementById(id); if (n) menuSize.observe(n); }
window.addEventListener('lm-resize', redrawIfNeeded);
window.addEventListener('resize', redrawIfNeeded);
export function shortWho(who) {
    const w = String(who || '').replace(/\s*(선생님|교사|님)$/, '').trim();
    return /^[가-힣]{3}$/.test(w) ? w.slice(1) : w.slice(0, 2);
}

const pinned = () => !!getLayout().msgPinned;
const slide = slidePanel({
    name: 'msg', app, panel, rail, slidClass: 'mdock-slid',
    floating: () => !pinned(),
    // 칸 안에서 쓰는 중이면 저절로 닫지 않음 (쪽지 창 #mpop 은 칸과 따로 떠 있어 칸이 접혀도 그대로)
    stayOpen: () => [...panel.querySelectorAll('.mc-body')].some(t => t.value.trim()) || !!panel.querySelector('.mc-files .md-file'),
    ignore: '#mpop, .modal-back, .sr-pop, #find, #toasts, #mnotify, #dw-strip, #drop-bar, .ctx-menu',
    // 쪽지를 보다가(칸을 눌러 쓰는 중) 떠 있는 문서 창(첨부 등)을 눌러도 칸·팝업은 그대로
    keepOnClick: (t, engaged) => engaged && !!t.closest?.('#dw-layer'),
    onShown: v => { if (v) handlers.onShow(); else { if (!pinned()) handlers.onHide(); drawMarks(); } },
});

function open({ hover = false } = {}) {
    if (pinned()) { handlers.onShow(); return; }
    slide.open({ hover });
    if (slide.isShown()) handlers.onShow();
}

const pinBtn = el('button.icon-btn.dock-pin', { type: 'button', 'data-lbl': '고정', onclick: () => {
    const on = !pinned();
    setLayout({ msgPinned: on });
    if (!on) slide.open({ hover: false });
} }, icon('pin'));
const foldBtn = el('button.icon-btn', { type: 'button', title: '메신저 닫기 (Esc)', 'aria-label': '메신저 닫기', 'data-lbl': '닫기', onclick: () => {
    if (pinned()) setLayout({ msgPinned: false });
    slide.close();
} }, '«');
head.append(
    el('div.mdock-head-title', el('h2', '메신저'), headCount),
    el('div.dock-actions.lbl-btns',
        el('button.btn.small.primary', { type: 'button', title: '새 쪽지 쓰기', onclick: () => handlers.newMemo() }, icon('mail'), '새 쪽지'),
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
    else if (!slide.isShown()) { handlers.onHide(); drawMarks(); }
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
    newMemo() { open(); handlers.newMemo(); },   // 찾기(Ctrl+K) '새 쪽지 쓰기' (12-08 사용성 점검 ①)
    // 받은 쪽지 목록 → 띠의 숫자 + 칸 머리 배지 + 보낸 사람 책갈피(안 읽은 것만)
    setUnread(memos) {
        lastMarks = unreadMarks(memos);
        const n = inboxMemoCount(memos);   // 12-09 규칙 11: 안 읽은 쪽지 + 할 일이 남은 쪽지 (서버 queries.inbox_counts 와 같은 셈)
        const text = n > 99 ? '99+' : String(n || '');
        badge.hidden = !n;
        badge.textContent = text;
        headCount.hidden = !n;
        headCount.textContent = text;
        rail.title = n ? `메신저 — 받은 쪽지 ${n}개 (안 읽은 것 + 할 일이 남은 것)` : '메신저 — 마우스를 올려 두거나 누르면 열림, 파일을 끌어 놓으면 새 쪽지에 붙음';
        drawMarks();
        emit('memo-unread', n);   // 아래 상태 줄 '안 읽은 쪽지 N' (main.js)
    },
};
