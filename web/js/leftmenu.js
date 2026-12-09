// 왼쪽 세로 메뉴 (0.6.163, 선생님 2026-12-06 '정리하고 모두 왼쪽 아래로')
// - 접기: 창 폭이 1560 아래(15.6인치 노트북 125~150%)면 아이콘만, 넓으면 아이콘+글자. 아래 [«]/[»] 로 바꾸면 이 PC 에 기억(layout.menuFold)
// - 하위 메뉴: registerView 에 subs()·openSub(id) 를 준 메뉴만, 지금 메뉴 바로 아래로 펼침 (학급 3개 · 평가 3개)
//   하위 메뉴가 바뀌면 그 화면이 emit('subs') 로 알림
// - 접힌 칸: 메뉴에 마우스를 올리거나 Tab 으로 오면 오른쪽에 이름 + 하위 메뉴 작은 팝업
import { el, clear } from './ui.js';
import { icon } from './icons.js';
import { on, viewById, showView, getLayout, setLayout } from './shell.js';
import './splitters.js';
import { folderUse } from './store.js';

const root = document.documentElement;
const FOLD_BELOW = 1560;   // 이보다 좁은 창은 저절로 접음 (노트북 FHD 125%=1536, 150%=1280)
let currentId = null;
let fly = null, flyFor = null, hideTimer = 0;   // 접힌 칸의 이름·하위 메뉴 팝업

// ---------------------------------------------------------------- 접기
const foldBtn = document.getElementById('lm-fold');
function folded() {
    const pick = getLayout().menuFold;
    if (pick === 'fold') return true;
    if (pick === 'open') return false;
    return window.innerWidth < FOLD_BELOW;
}
function syncFold() {
    const f = folded();
    root.classList.toggle('lm-folded', f);
    clear(foldBtn, icon(f ? 'chev-right' : 'chev-left'));
    foldBtn.title = f ? '메뉴 펼치기 (글자 같이 보기)' : '메뉴 접기 (아이콘만)';
    foldBtn.setAttribute('aria-label', foldBtn.title);
    foldBtn.setAttribute('aria-expanded', String(!f));
    hideFly();
    window.dispatchEvent(new Event('lm-resize'));   // 책갈피·떠 있는 창이 자리를 다시 잼
}
foldBtn.addEventListener('click', () => {
    const next = folded() ? 'open' : 'fold';
    // 지금 창 크기의 저절로 모양과 같으면 '저절로'로 되돌림 (창을 키우고 줄일 때 다시 알아서)
    const auto = window.innerWidth < FOLD_BELOW ? 'fold' : 'open';
    setLayout({ menuFold: next === auto ? 'auto' : next });
});
window.addEventListener('resize', () => { if (root.classList.contains('lm-folded') !== folded()) syncFold(); });
on('layout', () => { if (root.classList.contains('lm-folded') !== folded()) syncFold(); });
syncFold();

// ---------------------------------------------------------------- 하위 메뉴
function subList(view) {
    try { return view?.subs?.() || []; } catch { return []; }
}
function subBox(view, after) {
    const list = subList(view);
    if (!list.length) return null;
    return el('div.lm-sub', { role: 'group', 'aria-label': `${view.label} 하위 메뉴` }, list.map(s => el('button', {
        type: 'button', className: s.on && view.id === currentId ? 'on' : '',
        'aria-current': s.on && view.id === currentId ? 'page' : null,
        onclick: () => {
            if (currentId !== view.id) showView(view.id);
            view.openSub?.(s.id);
            after?.();
        },
    }, s.label)));
}
function drawSubs() {
    document.querySelectorAll('#activity .lm-sub').forEach(x => x.remove());
    const view = viewById(currentId);
    if (!view?.button?.isConnected) return;
    const box = subBox(view);
    if (box) view.button.after(box);
}
on('view', id => { currentId = id; drawSubs(); });
on('subs', drawSubs);

// ---------------------------------------------------------------- 접힌 칸: 마우스를 올리면 이름·하위 메뉴 팝업
function hideFly() {
    clearTimeout(hideTimer);
    fly?.remove();
    fly = null;
    flyFor = null;
}
function laterHide() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideFly, 220);
}
function showFly(btn) {
    if (!root.classList.contains('lm-folded') || document.body.classList.contains('layout-edit')) return;
    clearTimeout(hideTimer);
    if (flyFor === btn && fly) return;
    hideFly();
    const view = viewById(btn.dataset.view);
    const label = (btn.querySelector('.lbl, .dock-rail-lbl')?.textContent || btn.getAttribute('aria-label') || '').trim();
    const box = view ? subBox(view, hideFly) : null;
    fly = el(box ? 'div.lm-fly' : 'div.lm-fly.plain', { role: box ? 'menu' : 'tooltip' }, el('h4', label), box);
    fly.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    fly.addEventListener('mouseleave', laterHide);
    document.body.append(fly);
    flyFor = btn;
    const r = btn.getBoundingClientRect();
    const top = Math.min(r.top - 4, window.innerHeight - fly.offsetHeight - 8);
    fly.style.left = `${Math.round(r.right + 8)}px`;
    fly.style.top = `${Math.max(8, Math.round(top))}px`;
}
// ---------------------------------------------------------------- 📂 업무 폴더 (12-07)
// 선생님 2026-12-07 "파일탐색기도 메뉴에 꼭 필요할까? 기능만 있으면 될 거 같은": 파일 탐색기 메뉴 화면 대신
// 💬 메신저 위 한 줄. 누르면 지금 화면은 그대로 두고 업무 폴더 창(떠 있는 창)만 뜸.
const folderBtn = el('button.act#lm-folder', {
    type: 'button', title: '업무 폴더 창 열기 (지금 화면은 그대로)', 'aria-label': '업무 폴더',
    // 12-09 흐름 검토: 숫자(정리 기다리는 파일)가 떠 있으면 업무 폴더 창과 🧹 정리 팝업을 함께 (숫자를 누른 뜻 그대로)
    onclick: async () => {
        if (!tidyBadge.hidden) return (await import('./views/tidypop.js')).openTidyPop();   // 폴더 창도 옆에 같이 뜸
        return (await import('./views/files.js')).openFolderWin();
    },
}, el('span.ico', icon('files')), el('span.lbl', '업무 폴더'), el('span.badge.lm-tidy', { hidden: true }));
document.getElementById('lm-msg')?.prepend(folderBtn);
// F3: 정리 기다리는 파일 N (새로 온 것만) 을 스마트폰 앱 숫자처럼. 숫자가 있을 때 누르면 업무 폴더 창 + 옆에 🧹 정리 팝업
const tidyBadge = folderBtn.querySelector('.badge');
setTimeout(async () => {   // 첫 화면이 다 그려진 뒤
    const m = await import('./views/tidypop.js');
    m.onTidyCount(n => {
        tidyBadge.hidden = !n; tidyBadge.textContent = n > 99 ? '99+' : String(n);
        folderBtn.title = n ? `업무 폴더 창과 🧹 정리 열기 · 정리 기다리는 파일 ${n}개` : '업무 폴더 창 열기 (지금 화면은 그대로)';
    }, folderBtn);
    m.refreshCount();
}, 3000);
// F4: ⚙ 설정 › 📂 업무 폴더 '업무 폴더 쓰기'를 끄면 이 줄을 숨김 (다시 켜면 바로 보임)
const showFolderBtn = () => { folderBtn.hidden = !folderUse(); };
on('settings', showFolderBtn);
on('state', showFolderBtn);

const menuButton = t => t?.closest?.('#topbar .act, #lm-msg .dock-rail-tab');
const topbar = document.getElementById('topbar');
topbar.addEventListener('mouseover', e => { const b = menuButton(e.target); if (b) showFly(b.closest('.act') || b); });
topbar.addEventListener('mouseout', e => { if (menuButton(e.target) && !menuButton(e.relatedTarget)) laterHide(); });
topbar.addEventListener('focusin', e => { const b = menuButton(e.target); if (b) showFly(b.closest('.act') || b); });
topbar.addEventListener('focusout', e => { if (!fly?.contains(e.relatedTarget)) laterHide(); });
topbar.addEventListener('click', e => { if (menuButton(e.target)) hideFly(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideFly(); });
