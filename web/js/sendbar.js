// 위쪽 탭 막대의 '열린 창' 탭 + 끄는 동안 나타나는 놓을 곳 (0.6.136, 선생님 2026-12-04 "드래그해서 메신저에 갖다 두면 메시지 보내기 창"):
// - 2026-12-09 선생님이 고른 위쪽 탭 안 A: 쪽지·문서 창은 떠 있는 그대로, 위쪽 탭 막대에 창마다 탭 하나(누르면 그 창이 앞으로,
//   접은 창은 다시 펼침, ✕ = 닫기). 아래 가운데 '열린 창' 줄은 없앰. 탭을 끌어도 그 파일이 감.
//   체크한 파일이 있으면 '✓ 2개' 와 [✉ 쪽지로] [📎 AI 채팅에] [✕] — 끌기 어려우면 단추로.
// - 파일을 끌기 시작하면 아래 가운데에 [✉ 쪽지로] [📎 AI 채팅에] 놓을 곳이 뜨고, 왼쪽 끝 '💬 메신저' 띠도 받음(0.6.145).
import { el, clear } from './ui.js';
import { icon } from './icons.js';
import { fileIcon } from './fileicon.js';
import { bindDropZone, makeDeskFileDraggable } from './filedrag.js';
import { pickedFiles, pickCount, clearPicks, onPicks, setPicked, isPicked, filesToCarry } from './picks.js';
import { listWins, onWins, winMenu, sendFiles, attachFiles } from './docwin.js';

const strip = el('div#dw-strip', { hidden: true, role: 'toolbar', 'aria-label': '열린 창과 체크한 파일' });
const chipsBox = el('div.dws-wins');
const pickBox = el('div.dws-picks');
let listOpen = false;
strip.append(chipsBox, pickBox);
const tabsBar = document.getElementById('tabs');
(tabsBar || document.body).append(strip);

function drawStrip() {
    const ws = listWins();
    const n = pickCount();
    strip.hidden = !ws.length && !n;
    clear(chipsBox, ws.map(w => {
        const chip = el(`div.dws-chip${w.min ? '.min' : ''}${w.box.classList.contains('focus') ? '.on' : ''}${w.file && isPicked(w.file.path) ? '.picked' : ''}`, {
            role: 'tab', tabIndex: 0, 'aria-selected': String(w.box.classList.contains('focus')),
            title: `${w.title}${w.min ? ' (접어 둠 — 누르면 다시 보임)' : ''}`,
            onclick: () => { w.restore(); w.focus(); w.o.onFocus?.(); },
            onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.currentTarget.click(); } },
            oncontextmenu: e => winMenu(w, e),
        }, w.o.kind === 'folder' ? el('span.dws-folder', icon('folder')) : w.o.kind === 'tidy' ? null   // F3 정리 팝업: 제목의 🧹 하나로
            : fileIcon(w.file?.ext || w.file?.name || w.title), el('span.dws-name', w.title),
        el('button.dws-x', { type: 'button', title: '창 닫기', 'aria-label': `${w.title} 창 닫기`,
            onclick: e => { e.stopPropagation(); w.requestClose(); } }, '✕'));
        if (w.file) makeDeskFileDraggable(chip, { getFile: () => w.file, getFiles: () => filesToCarry(w.file) });
        return chip;
    }));
    chipsBox.hidden = !ws.length;
    if (!n) listOpen = false;
    clear(pickBox, n ? [
        el(`button.dws-count${listOpen ? '.on' : ''}`, { type: 'button', title: '체크한 파일 보기', 'aria-expanded': String(listOpen),
            onclick: () => { listOpen = !listOpen; drawStrip(); } }, `✓ ${n}개`),
        el('button.btn.small.primary', { type: 'button', title: '체크한 파일을 메신저 새 쪽지에 첨부', onclick: () => sendFiles(pickedFiles()) }, icon('send'), '쪽지로'),
        el('button.btn.small', { type: 'button', title: '체크한 파일을 오른쪽 AI 채팅창에 첨부', onclick: () => attachFiles(pickedFiles()) }, icon('clip'), 'AI 채팅에'),
        el('button.icon-btn.dws-clear', { type: 'button', title: '체크 모두 풀기', 'aria-label': '체크 모두 풀기', onclick: clearPicks }, '✕'),
        listOpen ? el('div.dws-list', pickedFiles().map(f => el('div.dws-item', { title: f.path },
            fileIcon(f.ext || f.name), el('span.dws-name', f.name),
            el('button.icon-btn', { type: 'button', title: '체크 풀기', 'aria-label': '체크 풀기', onclick: () => setPicked(f, false) }, '✕')))) : null,
    ] : null);
    pickBox.hidden = !n;
    tabsBar?.classList.toggle('has-wins', !strip.hidden);   // 창이 있으면 보이는 탭이 하나여도 막대를 보임
}
onWins(drawStrip);
onPicks(drawStrip);

// ---------------------------------------------------------------- 끄는 동안 놓을 곳
const zone = (cls, ico, label, sub) => el(`div.db-zone.${cls}`, el('span.db-ico', ico), el('span.db-text', el('b', label), el('span.db-sub', sub)));
const sendZone = zone('db-send', icon('send'), '쪽지로', '메신저 새 쪽지에 붙임');
const aiZone = zone('db-ai', icon('clip'), 'AI 채팅에', '오른쪽 채팅창에 붙임');
const dropBar = el('div#drop-bar', { hidden: true }, sendZone, aiZone);
document.body.append(dropBar);
bindDropZone(sendZone, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => sendFiles(files) });
bindDropZone(aiZone, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => attachFiles(files) });

// 왼쪽 끝 '💬 메신저' 띠에 놓아도 새 쪽지에 붙임 (끌어서 띠에 대면 칸이 밀려나와 사람 이름·쓰는 칸에도 놓을 수 있음)
let menuBound = false;
const messengerBtn = () => document.getElementById('mdock-rail');
function bindMenu() {
    const btn = messengerBtn();
    if (menuBound || !btn) return;
    menuBound = true;
    bindDropZone(btn, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => sendFiles(files) });
}

document.addEventListener('desk-file-drag', e => {
    const on = !!e.detail?.on;
    if (on) bindMenu();
    const n = e.detail?.files?.length || 0;
    sendZone.querySelector('.db-sub').textContent = n > 1 ? `파일 ${n}개 · 메신저 새 쪽지에 붙임` : '메신저 새 쪽지에 붙임';
    dropBar.hidden = !on;
    messengerBtn()?.classList.toggle('drop-hint', on);
});
