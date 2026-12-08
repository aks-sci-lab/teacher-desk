// 📁 파일 탐색기 (0.6.136 단순하게, 선생님 2026-12-04 "최근 열어본 파일과 요약 및 관련 파일만 있으면 될 거 같고 폴더 누르면 탐색기처럼 팝업"):
// - 위: [📂 폴더에서 찾기] + 모든 파일에서 찾기 칸 + 색인 상태 한 줄
// - 왼쪽: 최근 열어본 파일 (찾는 말을 쓰면 그 자리에 '찾은 파일') · 오른쪽: 고른 파일 카드 (요약 · 관련 파일, 본문 앞부분은 접어 둠)
// - [📂 폴더에서 찾기] 창: 윈도우 탐색기처럼 왼쪽 폴더 나무 + 오른쪽 파일 목록(정렬·찾기). 떠 있는 창(docwin.js)이라 뒤 화면도 눌러짐.
//   기본은 화면 왼쪽 반 → 파일을 누르면 오른쪽 반에 요약 카드
// - [열기]: 떠 있는 문서 창으로 (0.6.136 선생님 "문서가 팝업"). 한글은 한글 편집기, 그 밖은 앱 안 보기. 두 번 누르기 = 원래 프로그램
// - 파일 아이콘을 누르면 체크 ✓ (picks.js, 문서 창 위 아이콘과 같은 모음). 끌어서 💬 메신저에 놓으면 쪽지 보내기
import { api } from '../api.js';
import { el, clear, guarded, toast, askConfirm } from '../ui.js';
import { showMenu } from '../ctxmenu.js';
import { registerView, openTab, on, findTab, closeTab } from '../shell.js';
import { renderTidy } from './tidy.js';
import { openDocument, openOriginal } from './fileview.js';
import { workFolderLine } from './workfolder.js';
import { ARCHIVE_KEY, groupFolders, isArchivedFolder, createNameTip, createPreviewPane, openFolderOnce } from './files-preview.js';
import { fileActions, indexStatus } from './files-actions.js';
import { SORT_COLS, RECENT_COLS, sizeText, dateText, openedText, collator, sortList } from './files-util.js';
import { attachDeskFile } from '../aidock.js';
import { fileIcon } from '../fileicon.js';
import { folderDropZone } from '../attachdrag.js';
import { makeDeskFileDraggable } from '../filedrag.js';
import { openWin, sendFiles } from '../docwin.js';
import { sendToPopup } from '../sendto.js';
import { setFolderWin, folderOff, tidyOn } from './folderwin.js';   // 메뉴를 바꾸면 저절로 접기·Esc 로 접기, F4 스위치
import { isPicked, togglePick, addPicks, onPicks, filesToCarry } from '../picks.js';

let poll = null;
let gen = 0;   // 탭을 닫거나 다시 그리면 늘어남: 늦게 온 답이 다른 화면을 덮지 않게
let hideTip = () => {};
// 0.6.59 가볍게: 마지막으로 받은 폴더 나무·파일 목록을 기억해 두었다가 다시 열면 바로 그리고, 새 답이 다르면 그때만 다시 그림
const memo = { folders: null, files: new Map() };
let onOpenedHook = null;   // 0.6.65 열어본 파일이 바뀌면 탐색기가 열려 있을 때 바로 갱신
let offPicks = null;      // 체크 표시 듣기 (탭을 닫거나 다시 그리면 풂)
let closeExplorer = null; // 다른 메뉴로 가면 폴더 찾기 창을 닫음 (문서 창은 그대로)
on('file-opened', () => { memo.folders = null; onOpenedHook?.(); });
const CHUNK = 40;   // 긴 목록은 이만큼씩 그림 (아래로 내리면 이어서)
document.addEventListener('scroll', () => hideTip(), true);

// 앱 안에서 고칠 수 있는 파일 (한글·엑셀 편집기)
export const isEditable = p => /\.(hwpx?|xlsx)$/i.test(p || '');
const isSplit = mode => mode === 'left' || mode === 'right';

const SORT_KEY = 'desk.files.sort';
const ICON_KEY = 'desk.files.icons';   // 폴더 팝업 보기: 목록 / 아이콘
let iconView = false;
try { iconView = localStorage.getItem(ICON_KEY) === '1'; } catch (e) { /* 목록 */ }
let sortBy = { key: 'mtime', desc: true };
try { const v = JSON.parse(localStorage.getItem(SORT_KEY) || 'null'); if (v && (v.key === 'name' || v.key === 'mtime')) sortBy = { key: v.key, desc: !!v.desc }; } catch (e) { /* 기본 정렬 */ }
const saveSort = () => { try { localStorage.setItem(SORT_KEY, JSON.stringify(sortBy)); } catch (e) { /* 무시 */ } };

const cleanup = () => { clearInterval(poll); poll = null; gen++; hideTip(); onOpenedHook = null; offPicks?.(); offPicks = null; closeExplorer?.(); closeExplorer = null; };
let winMode = false;   // 업무 폴더 창 '📂 업무 폴더' 창만 떠 있고 화면(탭)은 없음

export function openFiles(opts = {}) {
    if (folderOff()) return null;   // F4 업무 폴더 쓰기 끔: 설정을 엶
    if (winMode) { winMode = false; cleanup(); }   // 창만 띄운 것을 닫고 예전 화면으로 (정리 도우미 등)
    return openTab(filesSpec(opts));
}

// 📂 업무 폴더 창 (선생님 2026-12-07 "파일탐색기도 메뉴에 꼭 필요할까? 기능만 있으면 될 거 같은"):
// 지금 화면 위에 폴더 창(떠 있는 창)만 띄움, 파일은 떠 있는 문서 창으로. 읽기 전이면(처음 한 번) 예전 화면으로 [업무 폴더 읽기 시작].
export function openFolderWin(opts = {}) {
    if (folderOff()) return;   // F4
    if (winMode && closeExplorer) { winOpen?.(); return; }
    const screen = findTab('files');
    if (screen) closeTab(screen.id);   // 정리 도우미 화면이 열려 있으면 닫고 창으로
    cleanup();
    winMode = true;
    filesSpec({ ...opts, asWindow: true }).render(el('div'));   // 화면에 붙지 않는 자리에 그림 → 폴더 창만 보임
}
let winOpen = null;

function filesSpec(opts = {}) {
    return { id: 'files', title: '파일 탐색기', menu: true, wide: true,
        onClose: cleanup,
        render(pane) {
            const myGen = ++gen;
            const alive = () => myGen === gen;
            let seq = 0;   // 목록 요청 번호 (마지막 요청의 답만 씀)
            let filesCtrl = null;   // 0.6.99 진행 중인 폴더 목록 요청 (새 요청이면 취소)
            clearInterval(poll); poll = null;
            let state = null;            // /api/filetags (색인 상태)
            let tree = null;             // /api/filetags/folders
            let folder = opts.folder || '';   // 폴더 팝업에서 고른 폴더 (팝업을 닫았다 열어도 그대로)
            let selectedPath = null;     // 오른쪽 카드에 띄운 파일
            let selectedFile = null;
            let recentSort = { key: 'opened_at', desc: true };
            let wrap = null;             // 만든 화면
            let exp = null;              // 열려 있는 폴더 찾기 창 (docwin)
            let shown = [];              // 폴더 창에 지금 보이는 파일 차례 (Shift+클릭 범위)
            let anchor = null;
            let wantExplorer = (!!opts.folder || !!opts.asWindow) && !opts.tidy;
            const asWindow = !!opts.asWindow;   // 다른 화면에서 폴더를 정해 부르면 팝업부터
            const built = () => !!wrap && pane.contains(wrap) && inner.contains(wrap);
            // 위쪽 두 탭: 📁 파일 | 🧹 정리 도우미
            let view = opts.tidy ? 'tidy' : 'browse';
            let tidyFolder = opts.tidyFolder || '';
            let tidySection = opts.tidySection || '';
            const inner = el('div.fx-inner');
            const segBar = el('div.fx-seg');
            const drawSeg = () => clear(segBar, el('div.seg.fx-tabs', { role: 'tablist' },
                el(`button${view === 'browse' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'browse'), onclick: () => openFolderWin() }, '📂 업무 폴더'),
                (tidyOn() || view === 'tidy') && el(`button${view === 'tidy' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'tidy'), onclick: () => switchView('tidy', '') }, '🧹 정리 도우미')),
                el('span.muted.small', view === 'tidy' ? '지우는 대신 격리 폴더로 옮김 · 영구 삭제는 격리 폴더 안에서만' : ''));
            const switchView = (v, f = tidyFolder) => {
                view = v; tidyFolder = f;
                hideTip();
                exp?.destroy();
                drawSeg();
                if (v === 'tidy') {
                    clearInterval(poll); poll = null; wrap = null;
                    const tb = el('div');
                    clear(inner, tb);
                    renderTidy(tb, { folder: tidyFolder, section: tidySection, canOpen: state ? state.can_open : false });
                    tidySection = '';
                } else {
                    guarded(refresh)();
                }
            };
            clear(pane, el('div.fx-outer', segBar, inner));
            drawSeg();
            const expanded = new Set();
            const cache = new Map();
            const nameTip = createNameTip();
            hideTip = nameTip.hide;

            // 첫 화면 (최근 파일 + 고른 파일 카드)
            const homeSearch = el('input', { type: 'search', placeholder: '모든 파일에서 찾기 (이름·내용)', 'aria-label': '모든 파일에서 찾기' });
            const homeList = el('div.fx-list');
            const miniStatus = el('span.fx-mini.small.muted');
            const folderBtn = el('button.btn.primary.fx-folder-btn', { type: 'button', title: '업무 폴더를 탐색기처럼 열어 파일 찾기', onclick: () => openExplorer() }, '📂 폴더에서 찾기');
            let homeTimer = null;
            homeSearch.addEventListener('input', () => { clearTimeout(homeTimer); homeTimer = setTimeout(guarded(loadHome), 200); });

            // 폴더 팝업 안
            const treeBox = el('div.fx-tree');
            const crumb = el('div.fx-crumb');
            const search = el('input', { type: 'search', placeholder: '이 폴더에서 찾기 (이름·내용)', 'aria-label': '이 폴더에서 찾기' });
            const listBox = el('div.fx-list');
            const tidyBtn = el('button.btn.small', { type: 'button', hidden: true, title: '이 폴더 안의 여러 판·들어갈 곳을 미리보기로',
                onclick: () => (asWindow ? openFiles({ tidy: true, tidyFolder: folder }) : switchView('tidy', folder)) }, '🧹 이 폴더 정리'), makeBtn = el('button.btn.small', { type: 'button', hidden: true, title: '이 폴더의 최근 문서를 AI 가 읽고 새 한글 문서로 (12-08)', onclick: guarded(async () => (await import('../docmake.js')).makeDocFromFolder(folder)) }, '📝 이 폴더 자료로 문서 만들기');
            // 창만 있을 때 정리 도우미는 이 창 위 단추로 (12-07)
            const tidyAll = asWindow && tidyOn() ? el('button.btn.small', { type: 'button', title: '중복·여러 판·들어갈 곳을 한눈에 정리 (정리 도우미 화면)',
                onclick: () => openFiles({ tidy: true }) }, '🧹 정리 도우미') : null;
            const viewSeg = el('div.seg.fx-viewseg');
            const drawViewSeg = () => clear(viewSeg,
                el(`button${iconView ? '' : '.on'}`, { type: 'button', title: '목록으로 보기', onclick: () => setIconView(false) }, '☰ 목록'),
                el(`button${iconView ? '.on' : ''}`, { type: 'button', title: '큰 아이콘으로 보기', onclick: () => setIconView(true) }, '▦ 아이콘'));
            const setIconView = v => {
                iconView = v;
                try { localStorage.setItem(ICON_KEY, v ? '1' : '0'); } catch (e) { /* 무시 */ }
                drawViewSeg();
                const old = memo.files.get(lastQs);
                if (old) draw(old.r);
            };
            let lastQs = '';
            // 체크 표시 (picks.js 가 바뀌면 보이는 줄·아이콘에 ✓)
            const markPicked = () => {
                for (const box of [homeList, listBox]) box.querySelectorAll('.fl2-row, .fx-tile').forEach(r => r.classList.toggle('picked', isPicked(r.dataset.path)));
            };
            offPicks?.();
            offPicks = onPicks(markPicked);
            // 아이콘 누르기·Ctrl(맥 ⌘)+클릭: 하나씩 체크/풀기 · Shift+클릭: 앞에 누른 것부터 여기까지 체크
            const pickClick = (f, e) => {
                if (e.shiftKey && anchor) {
                    const list = shown.length ? shown : [];
                    const a = list.findIndex(x => x.path === anchor), b = list.findIndex(x => x.path === f.path);
                    if (a >= 0 && b >= 0) addPicks(list.slice(Math.min(a, b), Math.max(a, b) + 1));
                    else togglePick(f);
                } else togglePick(f);
                anchor = f.path;
                window.getSelection()?.removeAllRanges();
            };
            let timer = null;
            // 팝업 안 찾기 칸은 '입력한 내용이 있습니다' 확인을 띄우지 않게 (조회용)
            search.addEventListener('input', e => { e.stopPropagation(); clearTimeout(timer); timer = setTimeout(guarded(loadFiles), 200); });
            search.addEventListener('change', e => e.stopPropagation());

            const openFile = (path, select) => guarded(async e => {
                e?.stopPropagation?.();
                await api.post('/api/filetags/open', { path, select });
            });
            // [열기]: 떠 있는 문서 창으로 (한글은 한글 편집기, 그 밖은 앱 안 보기). 폴더 찾기 창은 그대로 두고,
            // 그 창이 화면 반쪽이면 문서는 남은 반쪽에 (왼쪽 폴더 · 오른쪽 문서 = 화면 분할)
            const openInApp = f => e => {
                e?.stopPropagation?.();
                hideTip();
                const beside = exp && !exp.min && isSplit(exp.mode) ? (exp.mode === 'left' ? 'right' : 'left') : undefined;
                openDocument(f, { canOpen: !!state?.can_open, winMode: beside });
            };
            // 두 번 누르기: 원래 프로그램 (한글·엑셀 등 이 PC 에 깔린 것)
            const openNative = f => guarded(async e => {
                e?.stopPropagation?.();
                window.getSelection()?.removeAllRanges();
                hideTip();
                if (!state?.can_open) { toast('원래 프로그램으로 열기는 윈도우에서만 됩니다. [열기]로 앱 안에서 보세요.'); return; }
                await openOriginal(f.path);
            });

            // ---------- 오른쪽 고른 파일 카드 ----------
            const preview = createPreviewPane({
                getCanOpen: () => state?.can_open,
                isEditable, dateText, sizeText, openInApp, openFile, openNative, cache,
                onJump: r => selectFile(r, { keepBack: true }),
                onLocate: r => { folder = r.dir || ''; selectFile(r); openExplorer(); },
            });

            const markSelected = () => {
                for (const box of [homeList, listBox]) {
                    box.querySelectorAll('.fl2-row.selected').forEach(n => n.classList.remove('selected'));
                    if (!selectedPath) continue;
                    [...box.querySelectorAll('.fl2-row')].find(n => n.dataset.path === selectedPath)?.classList.add('selected');
                }
            };
            const selectFile = (f, { keepBack = false } = {}) => {
                selectedPath = f ? f.path : null;
                selectedFile = f || null;
                markSelected();
                preview.show(f, { keepBack });
            };

            // ---------- 폴더 팝업: 왼쪽 폴더 나무 (최근 2개 연도만 바로 보이고 이전 연도는 '📦 오래된 폴더' 로 묶음) ----------
            const pick = f => {
                folder = f;
                const parts = f ? f.split('/') : [];
                parts.forEach((_, i) => expanded.add(parts.slice(0, i + 1).join('/')));
                if (tree && isArchivedFolder(tree.folders, f)) expanded.add(ARCHIVE_KEY);
                renderTree();
                guarded(loadFiles)();
            };
            const renderTree = () => {
                if (!tree) return;
                // 0.6.145 쪽지 첨부를 폴더 줄에 끌어 놓으면 그 폴더에 저장 (attachdrag.js)
                const saved = () => guarded(loadFiles)();
                const rows = [
                    folderDropZone(el(`button.fx-node${folder === '' ? '.on' : ''}`, { type: 'button', onclick: () => pick(''), title: '업무 폴더 전체 (쪽지 첨부를 놓으면 맨 위 폴더에 저장)' },
                        el('span.fx-name', '📚 전체'), el('span.fx-n', tree.total.toLocaleString())), '', saved),
                ];
                const { top } = groupFolders(tree.folders);
                const walk = (nodes, depth) => {
                    for (const n of nodes) {
                        const open = expanded.has(n.path);
                        const has = n.children && n.children.length > 0;
                        const toggle = () => { if (open) expanded.delete(n.path); else expanded.add(n.path); renderTree(); };
                        const ico = n.virtual ? '📦' : (open && has ? '📂' : '📁');
                        const row = el(`div.fx-row${!n.virtual && folder === n.path ? '.on' : ''}`, { style: `padding-left: ${6 + depth * 14}px` },
                            has ? el('button.fx-tw', { type: 'button', 'aria-label': open ? '접기' : '펴기', onclick: toggle }, open ? '▾' : '▸') : el('span.fx-tw'),
                            el('button.fx-node', { type: 'button', onclick: n.virtual ? toggle : () => pick(n.path), title: n.virtual ? '오래된 연도 폴더 묶음 (실제 파일 위치는 그대로)' : n.path },
                                el('span.fx-name', `${ico} ${n.name}`), el('span.fx-n', (n.n || 0).toLocaleString())));
                        rows.push(n.virtual ? row : folderDropZone(row, n.path, saved));
                        if (open && has) walk(n.children, depth + 1);
                    }
                };
                walk(top, 0);
                clear(treeBox, rows);
            };

            // ---------- 열어본 목록에서 빼기·비우기 (0.6.65) ----------
            const dropRecent = path => guarded(async e => {
                e?.stopPropagation?.();
                hideTip();
                if (!path && !(await askConfirm('최근 열어본 파일 목록을 모두 비울까요?\n(실제 파일은 지워지지 않습니다)', { title: '최근 파일 목록 비우기', ok: '비우기' }))) return;
                await api.del(path ? `/api/filetags/recent?path=${encodeURIComponent(path)}` : '/api/filetags/recent');
                memo.folders = null;
                await loadHome();
            });

            // ---------- 오른쪽 클릭 메뉴 (0.6.94): 열기·이름 바꾸기·옮기기·격리 폴더로(0.6.107)·복사 ----------
            const afterChange = async () => { memo.files.clear(); memo.folders = null; cache.clear(); selectedPath = null; selectedFile = null; preview.empty(); await reload(); };
            const { askRename, askMove, askTrash, copyText } = fileActions({ getTree: () => tree, afterChange });
            const fileMenu = (f, isRecent) => e => {
                e.preventDefault();
                hideTip();
                const winOk = !!state?.can_open;
                showMenu(e.clientX, e.clientY, [
                    { label: isEditable(f.path) ? '열기 (편집기 창)' : '열기 (앱 안 창)', onclick: () => openInApp(f)() },
                    { label: '원래 프로그램으로 열기', disabled: !winOk, title: winOk ? '' : '윈도우에서만 됩니다', onclick: () => openNative(f)() },
                    { label: '탐색기에서 위치 보기', disabled: !winOk, title: winOk ? '' : '윈도우에서만 됩니다', onclick: () => openFile(f.path, true)() },
                    { label: isPicked(f.path) ? '✓ 체크 풀기' : '✓ 체크하기', onclick: () => togglePick(f) },
                    { label: filesToCarry(f).length > 1 ? `✉ 쪽지로 보내기 (체크한 ${filesToCarry(f).length}개)…` : '✉ 쪽지로 보내기…',
                        onclick: () => sendFiles(filesToCarry(f)) },
                    { label: '📎 AI 채팅에 첨부', onclick: () => filesToCarry(f).forEach(x => attachDeskFile({ path: x.path, name: x.name })) }, ...(/\.(hwpx?|docx|pdf|txt|md)$/i.test(f.path) ? [{ label: '📝 이 파일처럼 새로 만들기', onclick: guarded(async () => (await import('../docmake.js')).makeDocLikeFile(f)) }] : []),
                    '-',
                    { label: '이름 바꾸기', onclick: () => askRename(f) },
                    { label: '다른 폴더로 옮기기…', onclick: () => askMove(f) },
                    { label: '격리 폴더로 보내기…', danger: true, onclick: () => askTrash(f) },
                    '-',
                    { label: '파일 이름 복사', onclick: () => copyText(f.name, '파일 이름') },
                    { label: '폴더 안 경로 복사', onclick: () => copyText(f.path, '경로') },
                    ...(isRecent ? ['-', { label: '열어본 목록에서 빼기', onclick: () => dropRecent(f.path)() }] : []),
                ]);
            };

            // ---------- 파일 줄 (이름 + 아래 1줄 요약 + 날짜, 오래 대면 전체 이름 말풍선) ----------
            // optsRow.recent: 열어본 때 표시 · optsRow.inPopup: 누르면 팝업을 닫고 오른쪽 카드에
            const fileRow = (f, past, optsRow = {}) => {
                const isRecent = !!optsRow.recent;
                const here = optsRow.inPopup && (!!folder || !f.dir);   // 폴더 칩은 '전체'에서만 (왼쪽에서 폴더를 골랐으면 자리 아낌, 어-1)
                const when = isRecent ? openedText(f.opened_at) : dateText(f.mtime);
                const whenTitle = isRecent && f.opened_at
                    ? `열어본 때: ${new Date(f.opened_at * 1000).toLocaleString('ko-KR')}${f.open_count > 1 ? ` (${f.open_count}번)` : ''}`
                    : [dateText(f.mtime), sizeText(f.size)].filter(Boolean).join(' · ');
                const sum = (f.summary || f.snippet || '').trim();
                const fallback = f.error ? '내용을 읽지 못한 파일' : '아직 요약이 없습니다';
                const dirLabel = !here && f.dir
                    ? `📁 ${(optsRow.inPopup && folder && f.dir.startsWith(folder + '/') ? f.dir.slice(folder.length + 1) : f.dir).replace(/\//g, ' › ')}`
                    : '';
                const row = el(`div.fl2-row${selectedPath === f.path ? '.selected' : ''}${isPicked(f.path) ? '.picked' : ''}`, {
                    onclick: e => {
                        hideTip();
                        if (e.ctrlKey || e.metaKey || e.shiftKey) { pickClick(f, e); return; }
                        anchor = f.path;
                        if (asWindow) { selectedPath = f.path; markSelected(); openInApp(f)(); return; }   // 창만 있을 때: 바로 문서 창
                        if (optsRow.inPopup && !isSplit(exp?.mode)) exp?.minimize();   // 반쪽이면 창은 두고 옆 첫 화면에 요약
                        selectFile(f);
                    },
                    ondblclick: openNative(f),
                    oncontextmenu: fileMenu(f, isRecent),
                    onmouseenter: e => nameTip.show(f, e.currentTarget),
                    onmouseleave: hideTip,
                },
                    el('div.fl2-top',
                        pickIcon(f),
                        el('span.fl-text', f.name),
                        f.error ? el('span.fl-warn', { title: '내용을 못 읽어 찾기·요약에서 빠질 수 있음' }, '⚠') : null,
                        dirLabel ? el('button.fl-dir', {
                            type: 'button',
                            title: `클릭하면 윈도우 탐색기에서 '${f.dir}' 폴더 열기`,
                            ondblclick: e => e.stopPropagation(),
                            onclick: guarded(async e => {
                                e.stopPropagation();
                                await openFolderOnce(f.dir);
                            }),
                        }, dirLabel) : null,
                        past ? el('span.fx-past', '작년') : null,
                        el('span.fl2-date', { title: whenTitle }, when),
                        el('div.fl2-quick',
                            el('button.btn.small.primary', { type: 'button', title: isEditable(f.path) ? '편집기 창으로 열기' : '앱 안에서 보기',
                                ondblclick: e => e.stopPropagation(), onclick: openInApp(f) }, isEditable(f.path) ? '✎ 열기' : '열기'),
                            // 0.6.181 선생님 "좀 더 간소화시켜": 끌어 놓지 않아도 단추 한 번으로 쪽지에 붙이기
                            el('button.btn.small', { type: 'button', title: '이 파일을 붙여 💬 메신저 새 쪽지 쓰기',
                                ondblclick: e => e.stopPropagation(),
                                onclick: e => { e.stopPropagation(); sendToPopup(e.currentTarget, [{ path: f.path, name: f.name, ext: f.ext }]); } }, '✉ 쪽지로'),
                            isRecent && el('button.icon-btn.fl-drop', { type: 'button', title: '열어본 목록에서 빼기 (파일은 그대로)', 'aria-label': '목록에서 빼기',
                                ondblclick: e => e.stopPropagation(), onclick: dropRecent(f.path) }, '✕'))),
                    sum ? el('div.fl2-sum', sum) : el('div.fl2-sum.muted', fallback));
                row.dataset.path = f.path;
                makeDeskFileDraggable(row, { path: f.path, name: f.name, ext: f.ext, getFiles: () => filesToCarry(f), onStart: hideTip });
                if (optsRow.inPopup && iconView) return tileOf(f, row);
                return row;
            };

            const rowsOf = (files, past, optsRow = {}) => {
                const box = el('div.fx-rows');
                let i = 0;
                const upto = Math.max(CHUNK, selectedPath ? files.findIndex(f => f.path === selectedPath) + 1 : 0);
                const more = el('div.fx-more', { 'aria-hidden': 'true' });
                const add = n => {
                    const end = Math.min(files.length, i + n);
                    const frag = document.createDocumentFragment();
                    for (; i < end; i++) frag.append(fileRow(files[i], past, optsRow));
                    box.insertBefore(frag, more.isConnected ? more : null);
                    if (i >= files.length) { more.remove(); io?.disconnect(); }
                };
                const io = files.length > upto && 'IntersectionObserver' in window
                    ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) add(CHUNK); }, { rootMargin: '600px' }) : null;
                add(io ? upto : files.length);
                if (io && i < files.length) { box.append(more); io.observe(more); }
                return box;
            };

            const sortHead = (forRecent = false) => {
                const cols = forRecent ? RECENT_COLS : SORT_COLS;
                const cur = forRecent ? recentSort : sortBy;
                return el('div.fl2-head', { role: 'toolbar', 'aria-label': '정렬 (머리글을 누르면 그 순서로)' },
                    cols.map(([key, label, firstDesc]) => {
                        const onNow = cur.key === key;
                        const right = key === 'mtime' || key === 'opened_at';
                        return el(`button.fl-hbtn${onNow ? '.on' : ''}${right ? '.fl-r' : ''}`, { type: 'button', 'aria-pressed': String(onNow),
                            title: onNow ? '한 번 더 누르면 반대 순서로' : `${label} 순으로`,
                            onclick: () => {
                                if (forRecent) recentSort = onNow ? { key, desc: !recentSort.desc } : { key, desc: firstDesc };
                                else { sortBy = onNow ? { key, desc: !sortBy.desc } : { key, desc: firstDesc }; saveSort(); }
                                guarded(forRecent ? loadHome : loadFiles)();
                            } }, label, onNow ? el('span.fx-arrow', cur.desc ? ' ▼' : ' ▲') : null);
                    }));
            };

            // ---------- 첫 화면 왼쪽: 최근 열어본 파일 (찾는 말이 있으면 모든 파일에서 찾은 결과) ----------
            const loadHome = async () => {
                const mine = ++seq;
                const q = homeSearch.value.trim();
                if (q) {
                    const r = await api.get(`/api/filetags/files?${new URLSearchParams({ folder: '', tags: '', q, include: '', sort: 'mtime', desc: '1' })}`);
                    if (!alive() || mine !== seq) return;
                    clear(homeList, el('div.card.fx-card',
                        el('div.fx-recent-head', el('h4', `🔎 찾은 파일 · ${r.total.toLocaleString()}개`),
                            el('button.fx-link.small', { type: 'button', onclick: () => { homeSearch.value = ''; guarded(loadHome)(); } }, '최근 파일로 ›')),
                        r.files.length ? rowsOf(r.files, false) : el('div.empty', '찾는 말이 든 파일이 없습니다'),
                        r.total > r.files.length && el('p.small.muted.fx-more-note', `최근 ${r.files.length}개만 보입니다. 찾는 말을 더 넣거나 [📂 폴더에서 찾기]로 좁혀 보세요.`)));
                    if (!selectedFile && r.files[0]) selectFile(r.files[0]);
                    markSelected();
                    return;
                }
                const r = await api.get('/api/filetags/recent?limit=50');
                if (!alive() || mine !== seq) return;
                const sorted = sortList(r.files, recentSort);
                clear(homeList, el('div.card.fx-card',
                    el('div.fx-recent-head',
                        el('h4', '🕒 최근 열어본 파일', r.total ? el('span.muted', ` · ${r.total.toLocaleString()}`) : null),
                        r.total > 0 ? el('button.fx-link.small', { type: 'button', title: '목록만 비움 (파일은 그대로)', onclick: dropRecent(null) }, '기록 비우기') : null),
                    sorted.length > 0 && sortHead(true),
                    sorted.length ? rowsOf(sorted, false, { recent: true })
                        : el('div.empty.fx-home-empty',
                            el('p', '아직 열어본 파일이 없습니다.'),
                            el('p.small.muted', '[📂 폴더에서 찾기]로 파일을 찾아 열면 여기에 남습니다.'),
                            el('button.btn.primary', { type: 'button', onclick: () => openExplorer() }, '📂 폴더에서 찾기'))));
                if (!selectedFile) { if (sorted[0]) selectFile(sorted[0]); else preview.empty(); }
                markSelected();
            };

            // ---------- 폴더 팝업 오른쪽: 폴더 파일 목록 ----------
            const renderCrumb = r => {
                tidyBtn.hidden = !folder || !tidyOn(); makeBtn.hidden = !folder;   // F4 자료 정리 끔: 정리 단추 숨김
                const parts = folder ? folder.split('/') : [];
                const items = [el('button.fx-link', { type: 'button', onclick: () => pick('') }, '전체')];
                parts.forEach((p, i) => {
                    const path = parts.slice(0, i + 1).join('/');
                    items.push(el('span.muted', ' › '), i === parts.length - 1 ? el('b', p) : el('button.fx-link', { type: 'button', onclick: () => pick(path) }, p));
                });
                items.push(el('span.muted', ` · 파일 ${r.total.toLocaleString()}개`));
                clear(crumb, items);
            };

            const loadFiles = async () => {
                if (!exp || !state?.index?.files) return;
                const qs = lastQs = new URLSearchParams({ folder, tags: '', q: search.value.trim(), include: selectedPath || '', sort: sortBy.key, desc: sortBy.desc ? '1' : '0' }).toString();
                const old = memo.files.get(qs);
                if (old) draw(old.r);
                // 0.6.99 조건이 바뀌면 앞 요청은 취소 (늦게 온 옛 답이 새 목록을 덮지 않게, 서버 일도 덜게)
                if (filesCtrl) filesCtrl.abort();
                const ctrl = filesCtrl = new AbortController();
                let r;
                try {
                    r = await api.get(`/api/filetags/files?${qs}`, { signal: ctrl.signal });
                } catch (e) {
                    if (e && e.name === 'AbortError') return;
                    throw e;
                } finally {
                    if (filesCtrl === ctrl) filesCtrl = null;
                }
                if (!alive() || ctrl.signal.aborted) return;
                const sig = JSON.stringify(r);
                memo.files.delete(qs);
                memo.files.set(qs, { r, sig });
                if (memo.files.size > 30) memo.files.delete(memo.files.keys().next().value);
                if (old && old.sig === sig) return;
                draw(r);
            };
            // 파일 종류 아이콘 = 체크 단추 (문서 창 위 가운데 아이콘처럼 한 번 누르면 ✓)
            const pickIcon = (f, size = 'sm') => el('span.fx-pick', {
                role: 'checkbox', tabIndex: 0, title: '누르면 체크 ✓ (여러 개 골라 쪽지·AI 로)',
                'aria-checked': String(isPicked(f.path)), 'aria-label': `${f.name} 체크`,
                onclick: e => { e.stopPropagation(); hideTip(); pickClick(f, e); },
                ondblclick: e => e.stopPropagation(),
                onkeydown: e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pickClick(f, e); } },
            }, fileIcon(f.ext || f.name, size), el('span.pk', { 'aria-hidden': 'true' }, '✓'));

            const draw = r => {
                renderCrumb(r);
                shown = [...(r.files || []), ...((r.past && r.past.files) || [])];
                const inPopup = { inPopup: true };
                clear(listBox,
                    el('div.card.fx-card', r.files.length > 0 && sortHead(), r.files.length ? rowsOf(r.files, false, inPopup) : el('div.empty', search.value.trim() ? '찾는 말이 든 파일이 없습니다' : '이 폴더에 파일이 없습니다'),
                        r.total > r.files.length && el('p.small.muted.fx-more-note', `${sortBy.key === 'mtime' && sortBy.desc ? '최근' : '앞'} ${r.files.length}개만 보입니다. 폴더를 골라 좁혀 보세요.`)),
                    r.past && el('div.card.fx-card.fx-pastcard',
                        el('h4', `📅 작년 같은 업무 · ${r.past.folder.replace(/\//g, ' › ')}`),
                        r.past.files.length ? r.past.files.map(f => fileRow(f, true, inPopup)) : el('p.small.muted', '작년 같은 폴더에 맞는 파일이 없습니다')));
                markSelected();
                markPicked();
            };

            // 아이콘 보기 한 칸 (누르기·Ctrl+클릭·두 번 누르기·오른쪽 클릭·끌기는 목록 줄과 같음)
            const tileOf = (f, row) => {
                const tile = el(`div.fx-tile${selectedPath === f.path ? '.selected' : ''}${isPicked(f.path) ? '.picked' : ''}`, { title: `${f.name}${f.dir ? `\n📁 ${f.dir.replace(/\//g, ' › ')}` : ''}` },
                    pickIcon(f, 'xl'), el('span.fx-tile-name', f.name));
                for (const ev of ['click', 'dblclick', 'contextmenu']) tile.addEventListener(ev, e => { if (ev === 'contextmenu') e.preventDefault(); row.dispatchEvent(new MouseEvent(e.type, e)); });
                makeDeskFileDraggable(tile, { path: f.path, name: f.name, ext: f.ext, getFiles: () => filesToCarry(f), onStart: hideTip });
                tile.dataset.path = f.path;
                return tile;
            };

            // [📂 폴더에서 찾기] 창 (윈도우 탐색기처럼): 폴더 나무 · 파일 목록 · 색인 상태. 떠 있는 창이라 문서 창·메신저로 끌어 놓기가 됨
            const splitHome = mode => {   // 창이 화면 반쪽이면 첫 화면은 남은 반쪽에 요약 카드만
                document.body.classList.toggle('fx-split-left', mode === 'left');
                document.body.classList.toggle('fx-split-right', mode === 'right');
            };
            const openExplorer = () => {
                hideTip();
                if (exp) { exp.restore(); exp.focus(); return; }
                const body = el('div.fx-exp',
                    el('aside.fx-exp-side', treeBox, statusBox),
                    folderDropZone(el('section.fx-exp-main',   // 지금 보는 폴더에 쪽지 첨부 놓기 (0.6.145)
                        el('div.fx-top', crumb, tidyBtn, makeBtn, tidyAll, viewSeg, search),
                        el('p.small.muted.fx-exp-hint', asWindow
                            ? '누르면 문서 창으로 열기 · [✉ 쪽지로]는 그 파일을 붙여 새 쪽지 · 아이콘을 누르면 체크 ✓ · 두 번 누르면 원래 프로그램'
                            : '누르면 옆에 요약 · [열기]는 떠 있는 문서 창 · [✉ 쪽지로]는 그 파일을 붙여 새 쪽지 · 아이콘을 누르면 체크 ✓ · 두 번 누르면 원래 프로그램'),
                        listBox), () => folder, () => guarded(loadFiles)()));
                closeExplorer = () => exp?.destroy();
                exp = openWin({
                    id: 'files-explorer', kind: 'folder', title: asWindow ? '업무 폴더' : '업무 폴더에서 찾기', body,   // 창만: 가운데 넓게(어-1)
                    mode: asWindow ? 'normal' : 'left', wide: asWindow, modeKey: asWindow ? 'desk.files.win2' : 'desk.files.win',
                    onMode: asWindow ? undefined : splitHome,   // 창만 있을 때는 뒤 화면을 반으로 줄이지 않음
                    onDestroy: () => {
                        splitHome(null); exp = null; hideTip(); if (filesCtrl) filesCtrl.abort(); if (asWindow) setFolderWin(null);
                        if (asWindow && winMode) { winMode = false; closeExplorer = null; cleanup(); }
                    },
                });
                if (asWindow) { winOpen = () => { exp?.restore(); exp?.focus(); }; setFolderWin(exp); }
                drawViewSeg();
                const parts = folder ? folder.split('/') : [];
                parts.forEach((_, i) => expanded.add(parts.slice(0, i + 1).join('/')));
                if (tree && isArchivedFolder(tree.folders, folder)) expanded.add(ARCHIVE_KEY);
                renderTree();
                guarded(async () => {
                    if (!tree) { tree = await api.get('/api/filetags/folders'); setTree(tree); }
                    await loadFiles();
                    setTimeout(() => search.focus(), 0);
                })();
            };

            const { statusBox, renderStatus, renderMini } = indexStatus({ getState: () => state, refresh: () => refresh(), miniStatus });

            const refresh = async () => {
                const st = await api.get('/api/filetags');
                if (!alive()) return;
                state = st;
                if (view === 'tidy') { if (!inner.firstChild) switchView('tidy'); return; }
                if (!state.folder || !state.index.files) {
                    clearInterval(poll); poll = null;
                    if (asWindow) { exp?.destroy(); openFiles({ fromWin: true }); return; }   // 처음 한 번 읽기는 화면에서
                    exp?.destroy();
                    const running = state.job.running === 'index';
                    clear(inner, el('div.fx-empty.card',
                        el('h2', '업무 폴더 파일 찾기'),
                        el('p', '업무 폴더의 파일을 학년도·폴더별로 보고 이름·내용으로 찾고, 작년 같은 업무 파일도 함께 봅니다.'),
                        !state.folder
                            ? [el('p.muted', '먼저 업무 폴더를 고르세요.'), workFolderLine({ open: true, onSaved: refresh })]
                            : [workFolderLine({ folder: state.folder, onSaved: refresh }), el('p.muted', '처음 한 번만 파일 내용을 읽어 요약·태그를 만듭니다. 다 읽으면 이 화면 대신 📂 업무 폴더 창이 떠요.'),
                                running ? el('p', `읽는 중… ${state.job.progress?.total ? `${state.job.progress.done}/${state.job.progress.total}` : ''}`)
                                    : el('button.btn.primary', { onclick: guarded(async () => { await api.post('/api/folderdoc/index', {}); await refresh(); }) }, '업무 폴더 읽기 시작')]));
                    if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                    wrap = null;
                    return;
                }
                if (opts.fromWin && !asWindow) { openFolderWin(); return; }   // 다 읽었으면 화면 대신 폴더 창으로
                const fresh = !built();
                if (fresh) build();
                renderStatus();
                if (wantExplorer) { wantExplorer = false; openExplorer(); }
                renderMini();
                const running = !!state.job.running || !!state.tagging;
                if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                if (!running && poll) { clearInterval(poll); poll = null; await reload(); } else if (fresh) await reload();
            };

            const setTree = t => {
                tree = t;
                const { top } = groupFolders(tree.folders);
                if (!top.some(n => !n.virtual && expanded.has(n.path)) && top[0] && !top[0].virtual) expanded.add(top[0].path);
                renderTree();
            };
            const reload = async () => {
                if (memo.folders && !tree) setTree(memo.folders.t);
                const [t] = await Promise.all([api.get('/api/filetags/folders'), loadHome(), loadFiles()]);
                if (!alive()) return;
                const sig = JSON.stringify(t);
                if (memo.folders?.sig === sig && tree) return;
                memo.folders = { t, sig };
                setTree(t);
            };

            const build = () => {
                wrap = el('div.fx-home',
                    el('div.fx-top.fx-home-top', folderBtn, homeSearch, miniStatus),
                    el('div.fx-split', el('div.fx-list-col', homeList), preview.el));
                clear(inner, wrap);
            };

            onOpenedHook = () => {
                if (!alive() || !built() || view !== 'browse') return;
                if (!homeSearch.value.trim()) guarded(loadHome)();
            };

            guarded(refresh)();
        } };
}

// 업무 폴더 창 왼쪽 메뉴에는 단추 없음 (noMenu) — 왼쪽 아래 '📂 업무 폴더' 가 폴더 창을 띄움 (leftmenu.js)
registerView({ id: 'files', icon: '📁', label: '파일 탐색기', noSide: true, noMenu: true, renderSide() {}, open: openFiles });
