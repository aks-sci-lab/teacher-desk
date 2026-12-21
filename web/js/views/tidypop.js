// 🧹 정리 팝업 (F3, 2026-12-09 파일 정리 한 곳 안 A — 선생님 12-08 '안 A 추천대로'): 예전 '정리 도우미' 화면(위쪽 탭 + 카드 8개)
// 대신 📂 업무 폴더 창 옆(오른쪽 반) 떠 있는 창 하나. 칸은 넷:
// - 정리 기다리는 파일 (tidywait-ui.js): 묻는 파일·새로 들어온 파일, 추천 폴더 칩, 왼쪽 폴더 나무로 끌어 놓기
// - 겹친 파일: 같은 문서 여러 판('이전 판' 으로) · 똑같은 파일(격리 폴더로)
// - 되돌리기: 되돌리기 기록 하나(F5) · 격리 폴더(되돌리기·영구 삭제는 여기서만)
// - 더 보기: 이 폴더 정리 · 자동으로 옮기기(하위 폴더·먼저 묻기) · 한꺼번에 나누기 · 정리 규칙 키우기
// [🧹 정리 N] 의 N = 정리 기다리는 파일 중 새로 온 것 (예전 파일은 세지 않음, AI·업무 폴더 전체 훑기 없이 /api/tidy/waiting?count=1)
import { api } from '../api.js';
import { el, clear } from '../ui.js';
import { icon } from '../icons.js';
import { on } from '../shell.js';
import { openWin, listWins } from '../docwin.js';
import { tidyOn } from '../store.js';
import { folderOff } from './folderwin.js';

const TABS = [['wait', '정리 기다리는 파일'], ['dups', '겹친 파일'], ['undo', '되돌리기'], ['more', '더 보기']];
const POLL = 120000;   // 숫자 다시 세기 (2분, 업무 폴더 몇 곳의 이름만 봄)

let count = 0;
let win = null;
let folderWas = '';   // 팝업을 여느라 왼쪽 반으로 비킨 업무 폴더 창의 원래 모양 (팝업을 닫으면 되돌림)
const folderWin = () => listWins().find(x => x.id === 'files-explorer');

// 업무 폴더 창과 나란히 (스마트폰 화면 분할처럼): 팝업이 오른쪽 반이면 폴더 창을 왼쪽 반으로 비켜 폴더 나무가 가려지지 않게
function sideBySide() {
    const fw = folderWin();
    if (!fw || fw.min || win?.mode !== 'right' || !['normal', 'max'].includes(fw.mode)) return;
    folderWas = fw.mode;
    fw.setMode('left', false);
}
function putBack() {
    const fw = folderWin();
    if (fw && folderWas && fw.mode === 'left') fw.setMode(folderWas, false);
    folderWas = '';
}
const shows = new Map();   // 숫자를 보여 주는 곳 fn → 그 요소 (업무 폴더 창 단추·왼쪽 메뉴 📂 업무 폴더)

function setCount(n) {
    count = n;
    for (const [fn, node] of shows) {
        // 창을 다시 그려 없어진 단추는 그만 부름. 화면에 붙은 적이 있어야 '없어진 것' (12-09: 숫자를 눌러 폴더 창과 정리 창이
        // 같이 뜰 때 폴더 창 단추가 화면에 붙기 전에 숫자가 와서 빠져 버리던 것)
        if (node && !node.isConnected && node.dataset.drawn) { shows.delete(fn); continue; }
        if (node?.isConnected) node.dataset.drawn = '1';
        fn(n);
    }
}

export async function refreshCount() {
    if (!tidyOn()) { setCount(0); return 0; }
    try {
        const r = await api.get('/api/tidy/waiting?count=1');
        setCount(r.n || 0);
    } catch (e) { /* 다음에 다시 */ }
    return count;
}

// fn(n) 을 지금 숫자로 한 번, 바뀔 때마다 부름. node 가 화면에서 없어지면 그만 부름
export function onTidyCount(fn, node = null) { shows.set(fn, node); fn(count); }

// 업무 폴더 창 위 [🧹 정리 N] 단추 (files.js) — 누르면 팝업
// opts 는 함수여도 됨: 누를 때 지금 숫자로 (예: 기다리는 파일이 없고 폴더를 골랐으면 '이 폴더 정리', 12-09 🧹 단추 하나)
export function tidyButton(opts = {}) {
    const n = el('span.td-btn-n');
    const btn = el('button.btn.small.td-open', { type: 'button', title: '정리 기다리는 파일·겹친 파일·되돌리기·이 폴더 정리 (업무 폴더 창 옆 팝업)',
        onclick: () => openTidyPop(typeof opts === 'function' ? opts(count) : opts) }, icon('tidy'), '정리', n);
    onTidyCount(k => { n.textContent = k ? ` ${k}` : ''; btn.classList.toggle('has', k > 0); }, btn);
    refreshCount();
    return btn;
}

on('tidy-changed', () => refreshCount());
on('attach-saved', () => refreshCount());
on('settings', () => refreshCount());
setInterval(() => { if (!document.hidden && shows.size) refreshCount(); }, POLL);

// opts: { tab: 'wait'|'dups'|'undo'|'more', folder: 이 폴더 정리할 폴더, section: 칸 안 고르기(tidy.js GROUPS) }
export async function openTidyPop(opts = {}) {
    if (folderOff()) return;   // F4 업무 폴더 쓰기 꺼짐: 설정을 엶
    // 정리 칸 코드(tidy.js·tidywait-ui.js)는 팝업을 처음 열 때 받음 — 왼쪽 메뉴 숫자만 셀 때는 받지 않음 (12-11)
    const [{ renderTidy }, { waitPanel }] = await Promise.all([import('./tidy.js'), import('./tidywait-ui.js')]);
    (await import('./files.js')).openFolderWin();   // 끌어 놓을 폴더 나무가 옆에 보이게 (이미 떠 있으면 그대로)
    const tab = opts.tab || (opts.folder ? 'more' : opts.section && ['hist', 'quar'].includes(opts.section) ? 'undo' : 'wait');
    if (win && win.box.isConnected) {
        win.show(tab, opts);
        win.restore?.(); win.focus();
        sideBySide();
        return win;
    }
    const tabsBar = el('div.seg.tp-tabs', { role: 'tablist' });
    const content = el('div.tp-body');
    const wait = waitPanel({ onCount: k => { setCount(k); drawTabs(); } });
    let cur = 'wait';
    const drawTabs = () => clear(tabsBar, TABS.map(([k, label]) => el(`button${cur === k ? '.on' : ''}`, {
        type: 'button', role: 'tab', 'aria-selected': String(cur === k), onclick: () => show(k, {}),
    }, label, k === 'wait' && count ? el('span.td-segnum', String(count)) : null)));
    const show = (k, o) => {
        cur = TABS.some(([t]) => t === k) ? k : 'wait';
        drawTabs();
        if (cur === 'wait') { clear(content, wait); wait.reload(); return; }
        const box = el('div');
        clear(content, box);
        renderTidy(box, { group: cur, folder: o.folder || '', section: o.section || '' });
    };
    const body = el('div.tp', tabsBar, content);
    win = openWin({ id: 'tidy', title: '🧹 정리', body, kind: 'tidy', mode: 'right', modeKey: 'desk.tidypop.mode',
        onDestroy: () => { win = null; wait.dispose?.(); putBack(); },
        onMode: m => { if (m === 'right') sideBySide(); else if (m !== 'min') putBack(); } });
    win.show = show;
    show(tab, opts);
    for (const ms of [0, 500, 1500]) setTimeout(sideBySide, ms);   // 폴더 창은 목록을 읽은 뒤에 뜰 수 있음
    return win;
}
