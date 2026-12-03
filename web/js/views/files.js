// 📁 파일 탐색기 (0.6.75 개편):
// - 왼쪽: 업무 폴더 나무(최근 2년 연도 폴더만 바로 표시, 이전 연도는 '📦 오래된 폴더' 로 접어 묶음) + 태그로 좁히기 + 색인 상태.
// - 가운데: 2줄 촘촘한 파일 목록(파일명 + 아래 1줄 요약 + 날짜). 마우스를 계속 대고 있으면 말풍선으로 전체 파일 이름 표시.
// - 오른쪽: 고정 미리 보기 칸(요약 · 본문 앞부분 · 비슷한 파일 · 태그 편집, 좁은 화면에서는 접기/펴기 가능).
// - '비슷한 파일 → 모두 보기' 는 화면 이동 없이 팝업으로 표시.
import { api } from '../api.js';
import { el, clear, guarded, toast, modal } from '../ui.js';
import { showMenu } from '../ctxmenu.js';
import { registerView, openTab, on } from '../shell.js';
import { renderTidy } from './tidy.js';
import { openHwpEditor } from './hwpedit.js';
import { openFileView, openOriginal } from './fileview.js';
import { workFolderLine } from './workfolder.js';
import { ARCHIVE_KEY, groupFolders, isArchivedFolder, createNameTip, createPreviewPane, openFolderOnce } from './files-preview.js';
import { makeDeskFileDraggable } from '../filedrag.js';

const SHOW_TAGS = 8;
let poll = null;
let gen = 0;   // 탭을 닫거나 다시 그리면 늘어남: 늦게 온 답이 다른 화면을 덮지 않게
let hideTip = () => {};
// 0.6.59 가볍게: 마지막으로 받은 폴더 나무·파일 목록을 기억해 두었다가 탐색기를 다시 열면 바로 그리고, 새 답이 다르면 그때만 다시 그림
const memo = { folders: null, files: new Map() };
let onOpenedHook = null;   // 0.6.65 열어본 파일이 바뀌면 탐색기가 열려 있을 때 바로 갱신
on('file-opened', () => { memo.folders = null; onOpenedHook?.(); });
const CHUNK = 40;   // 긴 목록은 이만큼씩 그림 (아래로 내리면 이어서)
document.addEventListener('scroll', () => hideTip(), true);

function fileIcon(ext) {
    const m = { '.hwp': ['한글', 'h'], '.hwpx': ['한글', 'h'], '.pdf': ['PDF', 'p'], '.xlsx': ['엑셀', 'x'], '.docx': ['워드', 'w'] }[ext]
        || ['글', 't'];
    return el(`span.fx-ico.${m[1]}`, m[0]);
}

function sizeText(n) {
    if (n == null) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// 정렬 (목록 머리글 눌러 정렬, 고른 것은 기억)
const SORT_COLS = [['name', '이름 · 한 줄 요약', false], ['mtime', '수정한 날짜', true]];
const RECENT_COLS = [['name', '이름 · 한 줄 요약', false], ['opened_at', '열어본 때', true]];
const SORT_KEY = 'desk.files.sort';
const PREVIEW_KEY = 'desk.files.preview';
let sortBy = { key: 'mtime', desc: true };
try { const v = JSON.parse(localStorage.getItem(SORT_KEY) || 'null'); if (v && (v.key === 'name' || v.key === 'mtime')) sortBy = { key: v.key, desc: !!v.desc }; } catch (e) { /* 기본 정렬 */ }
const saveSort = () => { try { localStorage.setItem(SORT_KEY, JSON.stringify(sortBy)); } catch (e) { /* 무시 */ } };
const previewOn = () => { try { return localStorage.getItem(PREVIEW_KEY) !== 'off'; } catch (e) { return true; } };
const savePreview = onNow => { try { localStorage.setItem(PREVIEW_KEY, onNow ? 'on' : 'off'); } catch (e) { /* 무시 */ } };

const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
function sortList(list, by = sortBy) {
    const k = by.key;
    const val = f => k === 'mtime' ? f.mtime || 0 : k === 'opened_at' ? f.opened_at || 0 : 0;
    const out = [...list].sort((a, b) => collator.compare(a.name, b.name));
    if (k === 'name') return by.desc ? out.reverse() : out;
    return out.sort((a, b) => { const c = val(a) - val(b); return by.desc ? -c : c; });
}

function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

// 0.6.65 열어본 시각: 방금 · 5분 전 · 오늘 14:20 · 어제 16:10 · 12월 1일
function openedText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    const diff = (now - d) / 1000;
    if (diff >= 0 && diff < 60) return '방금';
    if (diff >= 0 && diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const days = Math.round((startOfToday - startOfDay) / 86400000);
    if (days === 0) return `오늘 ${hm}`;
    if (days === 1) return `어제 ${hm}`;
    return dateText(ts);
}

export function openFiles(opts = {}) {
    return openTab({ id: 'files', title: '파일 탐색기', menu: true, wide: true,
        onClose: () => { clearInterval(poll); poll = null; gen++; hideTip(); onOpenedHook = null; },
        render(pane) {
            const myGen = ++gen;
            const alive = () => myGen === gen;
            let seq = 0;   // 파일 목록 요청 번호 (마지막 요청의 답만 씀)
            let filesCtrl = null;   // 0.6.99 진행 중인 파일 목록 요청 (새 요청이면 취소)
            clearInterval(poll); poll = null;
            let state = null;            // /api/filetags (색인 상태)
            let tree = null;             // /api/filetags/folders
            let folder = opts.folder || '';
            let tags = opts.tag ? [opts.tag] : [];
            let selectedPath = null;     // 오른쪽 미리 보기에 띄운 파일
            let selectedFile = null;
            let showPreview = previewOn();
            let moreTags = false;
            let recentMode = !!opts.recent;   // 0.6.65 왼쪽 '🕒 최근 열어본 파일' 선택 여부
            let recentSort = { key: 'opened_at', desc: true };
            let recentTop = null;        // '📚 전체' 첫 화면 맨 위에 작게 보여 줄 최근 5건
            let wrap = null;             // 만든 화면
            const built = () => !!wrap && pane.contains(wrap) && inner.contains(wrap);
            // 0.6.43 위쪽 두 탭: 📁 폴더와 태그 | 🧹 정리 도우미
            let view = opts.tidy ? 'tidy' : 'browse';
            let tidyFolder = opts.tidyFolder || '';
            let tidySection = opts.tidySection || '';
            const inner = el('div.fx-inner');
            const segBar = el('div.fx-seg');
            const drawSeg = () => clear(segBar, el('div.seg.fx-tabs', { role: 'tablist' },
                el(`button${view === 'browse' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'browse'), onclick: () => switchView('browse') }, '📁 폴더와 태그'),
                el(`button${view === 'tidy' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'tidy'), onclick: () => switchView('tidy', '') }, '🧹 정리 도우미')),
                el('span.muted.small', view === 'tidy' ? '지우는 대신 격리 폴더로 옮김 · 영구 삭제는 격리 폴더 안에서만' : ''));
            const switchView = (v, f = tidyFolder) => {
                view = v; tidyFolder = f;
                hideTip();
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

            const treeBox = el('div.fx-tree');
            const tagBox = el('div.fx-tagbox');
            const statusBox = el('div.fx-status');
            const crumb = el('div.fx-crumb');
            const search = el('input', { type: 'search', placeholder: '이 폴더에서 찾기 (이름·내용)', 'aria-label': '이 폴더에서 찾기' });
            const listBox = el('div.fx-list');
            const splitBox = el('div.fx-split');
            const tidyBtn = el('button.btn.small', { type: 'button', hidden: true, title: '이 폴더 안의 여러 판·들어갈 곳을 미리보기로',
                onclick: () => switchView('tidy', folder) }, '🧹 이 폴더 정리');
            const pvOpenBtn = el('button.btn.small', { type: 'button', hidden: showPreview, title: '오른쪽 미리 보기 칸 열기',
                onclick: () => setPreview(true) }, '미리 보기 펴기');
            let timer = null;
            search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(guarded(loadFiles), 200); });

            const openFile = (path, select) => guarded(async e => {
                e.stopPropagation();
                await api.post('/api/filetags/open', { path, select });
            });
            // [열기]: 앱 안에서. 한글은 한글 편집기, 그 밖은 앱 안 보기
            const openInApp = f => e => {
                e.stopPropagation();
                hideTip();
                if (/\.hwpx?$/i.test(f.path)) openHwpEditor({ path: f.path, name: f.name });
                else openFileView(f, { canOpen: !!state?.can_open });
            };
            // 두 번 누르기: 원래 프로그램 (한글·엑셀 등 이 PC 에 깔린 것)
            const openNative = f => guarded(async e => {
                e.stopPropagation();
                window.getSelection()?.removeAllRanges();
                hideTip();
                if (!state?.can_open) { toast('원래 프로그램으로 열기는 윈도우에서만 됩니다. [열기]로 앱 안에서 보세요.'); return; }
                await openOriginal(f.path);
            });

            // ---------- 오른쪽 고정 미리 보기 칸 ----------
            const setPreview = onNow => {
                showPreview = !!onNow;
                savePreview(showPreview);
                splitBox.classList.toggle('no-preview', !showPreview);
                preview.el.hidden = !showPreview;
                pvOpenBtn.hidden = showPreview;
                if (showPreview && selectedFile) preview.show(selectedFile);
            };
            const preview = createPreviewPane({
                getCanOpen: () => state?.can_open,
                fileIcon, dateText, sizeText, openInApp, openFile, openNative, cache,
                onJump: r => { tags = []; search.value = ''; pick(r.dir || '', r.path); },
                onTagChanged: () => { memo.files.clear(); guarded(loadFiles)(); },
                onFold: () => setPreview(false),
            });

            const markSelected = () => {
                listBox.querySelectorAll('.fl2-row.selected').forEach(n => n.classList.remove('selected'));
                if (!selectedPath) return;
                const hit = [...listBox.querySelectorAll('.fl2-row')].find(n => n.dataset.path === selectedPath);
                hit?.classList.add('selected');
            };
            const selectFile = f => {
                selectedPath = f ? f.path : null;
                selectedFile = f || null;
                markSelected();
                if (showPreview) preview.show(f);
            };

            // ---------- 왼쪽: 폴더 나무 (최근 2개 연도만 바로 보이고 이전 연도는 '📦 오래된 폴더' 로 묶음) ----------
            const pick = (f, selectPath = null) => {
                recentMode = false; folder = f; selectedPath = selectPath; selectedFile = null;
                search.placeholder = '이 폴더에서 찾기 (이름·내용)';
                const parts = f ? f.split('/') : [];
                parts.forEach((_, i) => expanded.add(parts.slice(0, i + 1).join('/')));
                if (tree && isArchivedFolder(tree.folders, f)) expanded.add(ARCHIVE_KEY);
                renderTree();
                guarded(loadFiles)();
            };
            const pickRecent = () => {
                recentMode = true; folder = ''; tags = []; selectedPath = null; selectedFile = null;
                search.placeholder = '열어본 파일에서 찾기 (이름·내용)';
                renderTree();
                guarded(loadFiles)();
            };
            const renderTree = () => {
                if (!tree) return;
                const rows = [
                    el(`button.fx-node${!recentMode && folder === '' ? '.on' : ''}`, { type: 'button', onclick: () => pick('') },
                        el('span.fx-name', '📚 전체'), el('span.fx-n', tree.total.toLocaleString())),
                    el(`button.fx-node${recentMode ? '.on' : ''}`, { type: 'button', title: '최근 열어본 업무 폴더 파일', onclick: pickRecent },
                        el('span.fx-name', '🕒 최근 열어본 파일'),
                        tree.recent_count > 0 ? el('span.fx-n', tree.recent_count.toLocaleString()) : null),
                ];
                const { top } = groupFolders(tree.folders);
                const walk = (nodes, depth) => {
                    for (const n of nodes) {
                        const open = expanded.has(n.path);
                        const has = n.children && n.children.length > 0;
                        const toggle = () => { if (open) expanded.delete(n.path); else expanded.add(n.path); renderTree(); };
                        const ico = n.virtual ? '📦' : (open && has ? '📂' : '📁');
                        rows.push(el(`div.fx-row${!n.virtual && !recentMode && folder === n.path ? '.on' : ''}`, { style: `padding-left: ${6 + depth * 14}px` },
                            has ? el('button.fx-tw', { type: 'button', 'aria-label': open ? '접기' : '펴기', onclick: toggle }, open ? '▾' : '▸') : el('span.fx-tw'),
                            el('button.fx-node', { type: 'button', onclick: n.virtual ? toggle : () => pick(n.path), title: n.virtual ? '오래된 연도 폴더 묶음 (실제 파일 위치는 그대로)' : n.path },
                                el('span.fx-name', `${ico} ${n.name}`), el('span.fx-n', (n.n || 0).toLocaleString()))));
                        if (open && has) walk(n.children, depth + 1);
                    }
                };
                walk(top, 0);
                clear(treeBox, rows);
            };

            // ---------- 왼쪽: 태그로 좁히기 ----------
            const toggleTag = t => {
                recentMode = false;
                tags = tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t].slice(-6);
                renderTree();
                guarded(loadFiles)();
            };
            const renderTags = top => {
                const shown = moreTags ? top : top.slice(0, SHOW_TAGS);
                clear(tagBox,
                    el('h4', '🏷 태그로 좁히기'),
                    tags.length > 0 && el('div.fx-chips', tags.map(t => el('button.fx-chip.on', { type: 'button', title: '이 태그 빼기', onclick: () => toggleTag(t) }, `${t} ✕`))),
                    el('div.fx-chips', shown.map(t => el('button.fx-chip', { type: 'button', onclick: () => toggleTag(t.tag) }, t.tag)),
                        top.length > SHOW_TAGS && el('button.fx-chip.more', { type: 'button', onclick: () => { moreTags = !moreTags; renderTags(top); } },
                            moreTags ? '접기' : `+ ${top.length - SHOW_TAGS}개 더`)),
                    !top.length && !tags.length && el('p.small.muted', '이 폴더 파일에는 아직 태그가 없습니다'));
            };

            // ---------- 열어본 목록에서 빼기·비우기 (0.6.65) ----------
            const dropRecent = path => guarded(async e => {
                e.stopPropagation();
                hideTip();
                if (!path && !window.confirm('최근 열어본 파일 목록을 모두 비울까요?\n(실제 파일은 지워지지 않습니다)')) return;
                await api.del(path ? `/api/filetags/recent?path=${encodeURIComponent(path)}` : '/api/filetags/recent');
                memo.folders = null;
                if (tree) { tree.recent_count = path ? Math.max(0, (tree.recent_count || 1) - 1) : 0; renderTree(); }
                recentTop = null;
                await loadFiles();
            });

            // ---------- 오른쪽 클릭 메뉴 (0.6.94): 열기·이름 바꾸기·옮기기·격리 폴더로(0.6.107)·복사 ----------
            const afterChange = async () => { memo.files.clear(); memo.folders = null; selectedPath = null; selectedFile = null; await reload(); };
            const askRename = f => {
                const input = el('input.rn-input', { type: 'text', value: f.name, maxlength: 150, 'aria-label': '새 파일 이름' });
                const m = modal({ title: '파일 이름 바꾸기', body: el('div',
                    el('p.small.muted', '같은 폴더 안에서 이름만 바뀝니다. 같은 이름 파일이 있으면 바꾸지 않아요. 정리 도우미 기록에서 되돌릴 수 있습니다.'), input),
                    actions: [el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                        const name = input.value.trim();
                        if (!name || name === f.name) { m.close(); return; }
                        const r = await api.post('/api/tidy/rename', { path: f.path, name });
                        m.close(); toast('이름을 바꿨습니다'); await afterChange();
                        if (r.suggest) askAfterRename(r);
                    }) }, '바꾸기')] });
                input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); m.box.querySelector('.btn.primary').click(); } });
                const dot = f.name.lastIndexOf('.');
                setTimeout(() => { input.focus(); input.setSelectionRange(0, dot > 0 ? dot : f.name.length); }, 0);
            };
            // 이름을 바꾼 뒤 정리 규칙이 다른 폴더를 가리키면, 그대로 둘지 옮길지 선생님이 고름
            const askAfterRename = r => {
                const where = r.suggest.replace(/\//g, ' › ');
                const m = modal({ title: '이 파일을 옮길까요?', backdropClose: false, body: el('div',
                    el('p', `'${r.name}' 은(는) 정리 규칙으로는 '${where}' 폴더에 들어갈 파일입니다.`),
                    el('p.small.muted', '[그대로 두기] 를 누르면 지금 자리에 두고 자동 정리도 이 파일은 건드리지 않습니다.')),
                    actions: [] });
                m.box.querySelector('.modal-body').append(el('div.tr-btns',
                    el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                        await api.post('/api/tidy/move-file', { path: r.path, dir: r.suggest });
                        m.close(); toast('옮겼습니다'); await afterChange();
                    }) }, `'${where}' 로 옮기기`),
                    el('button.btn', { type: 'button', onclick: () => m.close() }, '그대로 두기')));
            };
            const askMove = f => {
                const dirs = [''];
                const walk = ns => { for (const n of ns || []) { dirs.push(n.path); walk(n.children); } };
                walk(tree?.folders);
                const sel = el('select', { 'aria-label': '옮길 폴더', size: 10, style: 'width:100%' },
                    dirs.map(d => el('option', { value: d, disabled: d === (f.dir || ''), selected: false }, d ? d.replace(/\//g, ' › ') : '(업무 폴더 맨 위)')));
                const m = modal({ title: `'${f.name}' 옮기기`, body: el('div',
                    el('p.small.muted', '업무 폴더 안의 있는 폴더로만 옮깁니다. 같은 이름 파일이 있으면 옮기지 않고, 정리 도우미 기록에서 되돌릴 수 있어요. 옮긴 것은 다음 정리 규칙 제안에 참고됩니다.'), sel),
                    actions: [el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
                        if (sel.selectedIndex < 0) { toast('옮길 폴더를 고르세요'); return; }
                        await api.post('/api/tidy/move-file', { path: f.path, dir: sel.value });
                        m.close(); toast('옮겼습니다'); await afterChange();
                    }) }, '여기로 옮기기')] });
            };
            // 0.6.107 선생님 2026-12-03 "격리된 폴더 내부에서만 삭제": 여기서는 격리 폴더로 옮기기만 (영구 삭제는 정리 도우미 › 격리 폴더에서만)
            const askTrash = f => {
                const m = modal({ title: '격리 폴더로 보내기', body: el('div',
                    el('p', `'${f.name}' 을(를) 업무 폴더 안 격리 폴더('_중복격리')로 옮깁니다.`),
                    el('p.small.muted', '진짜로 지우지 않아요. 격리 폴더는 검색·색인에서 빠지고, 정리 도우미 › 격리 폴더에서 되돌리거나 그곳에서만 영구 삭제할 수 있습니다.')),
                    actions: [el('button.btn.danger', { type: 'button', onclick: guarded(async () => {
                        await api.post('/api/tidy/trash', { paths: [f.path] });
                        m.close(); toast('격리 폴더로 옮겼습니다'); await afterChange();
                    }) }, '격리 폴더로')] });
            };
            const copyText = async (t, what) => {
                try { await navigator.clipboard.writeText(t); toast(`${what}을(를) 복사했습니다`); }
                catch (e) { toast('복사하지 못했습니다. 브라우저가 막았을 수 있어요.'); }
            };
            const fileMenu = (f, isRecent) => e => {
                e.preventDefault();
                hideTip();
                selectFile(f);
                const win = !!state?.can_open;
                showMenu(e.clientX, e.clientY, [
                    { label: '열기 (앱 안에서)', onclick: () => openInApp(f)({ stopPropagation() {} }) },
                    { label: '원래 프로그램으로 열기', disabled: !win, title: win ? '' : '윈도우에서만 됩니다', onclick: () => openNative(f)({ stopPropagation() {} }) },
                    { label: '탐색기에서 위치 보기', disabled: !win, title: win ? '' : '윈도우에서만 됩니다', onclick: () => openFile(f.path, true)({ stopPropagation() {} }) },
                    '-',
                    { label: '이름 바꾸기', onclick: () => askRename(f) },
                    { label: '다른 폴더로 옮기기…', onclick: () => askMove(f) },
                    { label: '격리 폴더로 보내기…', danger: true, onclick: () => askTrash(f) },
                    '-',
                    { label: '파일 이름 복사', onclick: () => copyText(f.name, '파일 이름') },
                    { label: '폴더 안 경로 복사', onclick: () => copyText(f.path, '경로') },
                    ...(isRecent ? ['-', { label: '열어본 목록에서 빼기', onclick: () => dropRecent(f.path)({ stopPropagation() {} }) }] : []),
                ]);
            };

            // ---------- 가운데: 2줄 파일 목록 (이름 + 아래 1줄 요약 + 날짜, 호버 시 전체 파일 이름 말풍선) ----------
            const fileRow = (f, past, optsRow = {}) => {
                const isRecent = !!optsRow.recent;
                const here = !isRecent && (folder || '') === (f.dir || '');
                const when = isRecent ? openedText(f.opened_at) : dateText(f.mtime);
                const whenTitle = isRecent && f.opened_at
                    ? `열어본 때: ${new Date(f.opened_at * 1000).toLocaleString('ko-KR')}${f.open_count > 1 ? ` (${f.open_count}번)` : ''}`
                    : [dateText(f.mtime), sizeText(f.size)].filter(Boolean).join(' · ');
                const sum = (f.summary || f.snippet || '').trim();
                const fallback = f.error ? '내용을 읽지 못한 파일' : '아직 요약이 없습니다';
                const dirLabel = !here && f.dir
                    ? `📁 ${(folder && !isRecent && f.dir.startsWith(folder + '/') ? f.dir.slice(folder.length + 1) : f.dir).replace(/\//g, ' › ')}`
                    : '';
                const row = el(`div.fl2-row${selectedPath === f.path ? '.selected' : ''}`, {
                    onclick: () => { hideTip(); selectFile(f); },
                    ondblclick: openNative(f),
                    oncontextmenu: fileMenu(f, isRecent),
                    onmouseenter: e => nameTip.show(f, e.currentTarget),
                    onmouseleave: hideTip,
                },
                    el('div.fl2-top',
                        fileIcon(f.ext),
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
                            el('button.btn.small.primary', { type: 'button', ondblclick: e => e.stopPropagation(), onclick: openInApp(f) }, '열기'),
                            isRecent && el('button.icon-btn.fl-drop', { type: 'button', title: '열어본 목록에서 빼기 (파일은 그대로)', 'aria-label': '목록에서 빼기',
                                ondblclick: e => e.stopPropagation(), onclick: dropRecent(f.path) }, '✕'))),
                    sum ? el('div.fl2-sum', sum) : el('div.fl2-sum.muted', fallback));
                row.dataset.path = f.path;
                makeDeskFileDraggable(row, { path: f.path, name: f.name, ext: f.ext, onStart: hideTip });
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

            const renderCrumb = r => {
                tidyBtn.hidden = !folder;
                const parts = folder ? folder.split('/') : [];
                const items = [el('button.fx-link', { type: 'button', onclick: () => pick('') }, '전체')];
                parts.forEach((p, i) => {
                    const path = parts.slice(0, i + 1).join('/');
                    items.push(el('span.muted', ' › '), i === parts.length - 1 ? el('b', p) : el('button.fx-link', { type: 'button', onclick: () => pick(path) }, p));
                });
                if (tags.length) items.push(el('span.muted', ` · ${tags.map(t => '#' + t).join(' ')}`));
                items.push(el('span.muted', ` · 파일 ${r.total.toLocaleString()}개`));
                clear(crumb, items);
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
                                guarded(loadFiles)();
                            } }, label, onNow ? el('span.fx-arrow', cur.desc ? ' ▼' : ' ▲') : null);
                    }));
            };

            const syncInitialSelection = list => {
                if (!list || !list.length) {
                    selectedPath = null; selectedFile = null;
                    preview.empty();
                    return;
                }
                const hit = (selectedPath && list.find(f => f.path === selectedPath)) || list[0];
                selectFile(hit);
            };

            // 0.6.65 최근 열어본 파일 전체 보기
            const loadRecent = async () => {
                const mine = ++seq;
                const q = search.value.trim();
                const r = await api.get(`/api/filetags/recent?${new URLSearchParams({ q, limit: '50' })}`);
                if (!alive() || mine !== seq || !recentMode) return;
                tidyBtn.hidden = true;
                if (!q && tree && tree.recent_count !== r.total) { tree.recent_count = r.total; renderTree(); }
                clear(crumb,
                    el('b', '🕒 최근 열어본 파일'),
                    el('span.muted', ` · ${r.total.toLocaleString()}개`),
                    r.total > 0 && !q ? el('button.btn.small.fx-recent-clear', { type: 'button', onclick: dropRecent(null) }, '기록 비우기') : null);
                const sorted = sortList(r.files, recentSort);
                clear(listBox, el('div.card.fx-card',
                    sorted.length > 0 && sortHead(true),
                    sorted.length ? rowsOf(sorted, false, { recent: true })
                        : el('div.empty', q ? '찾는 말이 든 열어본 파일이 없습니다' : '아직 열어본 파일이 없습니다. 파일에서 [열기]를 누르거나 두 번 눌러 열면 여기에 남습니다.')));
                syncInitialSelection(sorted);
            };

            const recentPreviewCard = () => {
                if (folder || tags.length || search.value.trim() || !recentTop?.files?.length) return null;
                return el('div.card.fx-card.fx-recentcard',
                    el('div.fx-recent-head',
                        el('h4', '🕒 최근 열어본 파일'),
                        el('button.fx-link.small', { type: 'button', onclick: pickRecent },
                            recentTop.total > recentTop.files.length ? `모두 보기 (${recentTop.total}) ›` : '전체 목록 ›')),
                    recentTop.files.map(f => fileRow(f, false, { recent: true })));
            };

            const loadFiles = async () => {
                if (!state?.index?.files) return;
                if (recentMode) return loadRecent();
                const qs = new URLSearchParams({ folder, tags: tags.join('\n'), q: search.value.trim(), include: selectedPath || '', sort: sortBy.key, desc: sortBy.desc ? '1' : '0' }).toString();
                const mine = ++seq;
                const old = memo.files.get(qs);
                if (old) draw(old.r);
                const wantTop = !folder && !tags.length && !search.value.trim();
                // 0.6.99 조건이 바뀌면 앞 요청은 취소 (늦게 온 옛 답이 새 목록을 덮지 않게, 서버 일도 덜게)
                if (filesCtrl) filesCtrl.abort();
                const ctrl = filesCtrl = new AbortController();
                let r, rec;
                try {
                    [r, rec] = await Promise.all([
                        api.get(`/api/filetags/files?${qs}`, { signal: ctrl.signal }),
                        wantTop ? api.get('/api/filetags/recent?limit=5').catch(() => null) : Promise.resolve(null),
                    ]);
                } catch (e) {
                    if (e && e.name === 'AbortError') return;
                    throw e;
                } finally {
                    if (filesCtrl === ctrl) filesCtrl = null;
                }
                if (!alive() || mine !== seq) return;
                const recChanged = wantTop && rec && JSON.stringify(rec) !== JSON.stringify(recentTop);
                if (wantTop && rec) recentTop = rec;
                const sig = JSON.stringify(r);
                memo.files.delete(qs);
                memo.files.set(qs, { r, sig });
                if (memo.files.size > 30) memo.files.delete(memo.files.keys().next().value);
                if (old && old.sig === sig && !recChanged) return;
                draw(r);
            };
            const draw = r => {
                renderCrumb(r);
                renderTags(r.top_tags || []);
                clear(listBox,
                    recentPreviewCard(),
                    el('div.card.fx-card', r.files.length > 0 && sortHead(), r.files.length ? rowsOf(r.files, false) : el('div.empty', search.value.trim() ? '찾는 말이 든 파일이 없습니다' : '이 폴더에 파일이 없습니다'),
                        r.total > r.files.length && el('p.small.muted', `${sortBy.key === 'mtime' && sortBy.desc ? '최근' : '앞'} ${r.files.length}개만 보입니다. 폴더나 태그를 골라 좁혀 보세요.`)),
                    r.past && el('div.card.fx-card.fx-pastcard',
                        el('h4', `📅 작년 같은 업무 · ${r.past.folder.replace(/\//g, ' › ')}`),
                        r.past.files.length ? r.past.files.map(f => fileRow(f, true)) : el('p.small.muted', '작년 같은 폴더에 맞는 파일이 없습니다')));
                const all = [...(r.files || []), ...((r.past && r.past.files) || []), ...((!folder && !tags.length && !search.value.trim() && recentTop?.files) || [])];
                syncInitialSelection(all);
            };

            // ---------- 색인 상태 (왼쪽 아래, 작게) ----------
            const withAI = el('input', { type: 'checkbox' });
            const readBtn = el('button.btn.small', { onclick: guarded(async () => {
                const ai = withAI.checked;
                let r = await api.post('/api/folderdoc/index', { ai });
                if (r && r.need_confirm) {
                    // 0.6.99 유료 API 로 30개 넘게 요약할 때만 한 번 물어봄 (계속 → confirm: true 로 다시)
                    if (!window.confirm(r.message || `AI 로 ${r.count}개 파일을 요약합니다. 유료 API 크레딧이 쓰입니다. 계속할까요?`)) return;
                    r = await api.post('/api/folderdoc/index', { ai, confirm: true });
                }
                toast('업무 폴더를 읽기 시작했습니다. 바뀐 파일만 읽습니다.');
                await refresh();
            }) }, '다시 읽기');
            const stopBtn = el('button.btn.small.danger', { hidden: true, onclick: guarded(async () => {
                await api.post('/api/folderdoc/stop');
                toast('지금 읽는 파일까지 마치고 멈춥니다.');
            }) }, '멈추기');

            const renderStatus = () => {
                const ix = state.index;
                const j = state.job;
                const p = j.progress;
                readBtn.disabled = !!j.running;
                stopBtn.hidden = j.running !== 'index';
                withAI.disabled = !state.ai_enabled;
                const r = j.result && j.result.kind === 'index' ? j.result : null;
                clear(statusBox,
                    workFolderLine({ folder: state.folder, onSaved: refresh }),
                    el('div.small', j.running === 'index' ? `읽는 중… ${p && p.total ? `${p.done}/${p.total}` : ''}`
                        : state.tagging ? '태그 맞추는 중… (끝나면 저절로 바뀜)'
                        : `파일 ${ix.files.toLocaleString()}개${ix.last ? ` · ${ix.last.slice(5)} 읽음` : ''}`),
                    j.running === 'index' && p && p.total
                        ? el('div.small.muted', `이미 읽은 파일은 건너뛰고 바뀐 파일만 새로 읽습니다 (새로 읽음 ${p.fresh || 0}개)`) : null,
                    r && r.stopped && !j.running ? el('div.small.muted', '중간에 멈췄습니다. [다시 읽기]를 누르면 이어서 읽습니다.') : null,
                    r && r.cloud_later ? el('div.small.muted', `드라이브 파일 ${r.cloud_later}개는 다음에 (한 번에 100개씩, 다시 누르면 이어서)`) : null,
                    r && r.error_files && r.error_files.length ? el('details.small',
                        el('summary', `읽지 못한 파일 ${r.errors}개 (건너뜀)`),
                        el('ul', r.error_files.map(f => el('li', { title: f.path }, `${f.path.split('/').pop()} · ${f.error}`))),
                        r.errors > r.error_files.length ? el('div.muted', `외 ${r.errors - r.error_files.length}개`) : null) : null,
                    j.error ? el('div.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`) : null,
                    state.folder_changed ? el('div.small', '⚠ 업무 폴더를 바꾸셨으면 [다시 읽기]를 눌러 주세요') : null,
                    el('div.row', readBtn, stopBtn),
                    el('label.fx-ai', withAI, el('span', 'AI 요약도 (파일 요약·찾기 정확도 향상, 파일이 많으면 오래 걸림)')));
            };

            const refresh = async () => {
                const st = await api.get('/api/filetags');
                if (!alive()) return;
                state = st;
                if (view === 'tidy') { if (!inner.firstChild) switchView('tidy'); return; }
                if (!state.folder || !state.index.files) {
                    clearInterval(poll); poll = null;
                    const running = state.job.running === 'index';
                    clear(inner, el('div.fx-empty.card',
                        el('h2', '업무 폴더 파일 찾기'),
                        el('p', '업무 폴더의 파일을 학년도·폴더·태그로 찾고, 작년 같은 업무 파일도 함께 봅니다.'),
                        !state.folder
                            ? [el('p.muted', '먼저 업무 폴더를 고르세요. 구글 드라이브(데스크톱용 Drive) 폴더도 됩니다.'), workFolderLine({ open: true, onSaved: refresh })]
                            : [workFolderLine({ folder: state.folder, onSaved: refresh }), el('p.muted', '처음 한 번 파일 내용을 읽어 요약·태그를 만듭니다. 구글 드라이브 폴더는 PC 가 느려지지 않게 한 번에 100개씩 읽습니다.'),
                                running ? el('p', `읽는 중… ${state.job.progress?.total ? `${state.job.progress.done}/${state.job.progress.total}` : ''}`)
                                    : el('button.btn.primary', { onclick: guarded(async () => { await api.post('/api/folderdoc/index', {}); await refresh(); }) }, '업무 폴더 읽기 시작')]));
                    if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                    wrap = null;
                    return;
                }
                const fresh = !built();
                if (fresh) build();
                renderStatus();
                const running = !!state.job.running || !!state.tagging;
                if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                if (!running && poll) { clearInterval(poll); poll = null; await reload(); } else if (fresh) await reload();
            };

            const reload = async () => {
                const setTree = t => {
                    tree = t;
                    const { top } = groupFolders(tree.folders);
                    if (!top.some(n => !n.virtual && expanded.has(n.path)) && top[0] && !top[0].virtual) expanded.add(top[0].path);
                    renderTree();
                };
                if (memo.folders && !tree) setTree(memo.folders.t);
                const [t] = await Promise.all([api.get('/api/filetags/folders'), loadFiles()]);
                if (!alive()) return;
                const sig = JSON.stringify(t);
                if (memo.folders?.sig === sig && tree) return;
                memo.folders = { t, sig };
                setTree(t);
            };

            const build = () => {
                splitBox.classList.toggle('no-preview', !showPreview);
                preview.el.hidden = !showPreview;
                pvOpenBtn.hidden = showPreview;
                clear(splitBox, el('div.fx-list-col', listBox), preview.el);
                wrap = el('div.fx-wrap',
                    el('aside.card.fx-side', el('h3', '업무 폴더'), treeBox, tagBox, statusBox),
                    el('section.fx-center', el('div.fx-top', crumb, tidyBtn, pvOpenBtn, search), splitBox));
                clear(inner, wrap);
            };

            onOpenedHook = () => {
                if (!alive() || !built() || view !== 'browse') return;
                api.get('/api/filetags/folders').then(t => { if (alive()) { tree = t; renderTree(); } }).catch(() => {});
                if (recentMode || (!folder && !tags.length && !search.value.trim())) guarded(loadFiles)();
            };

            guarded(refresh)();
        } });
}

registerView({ id: 'files', icon: '📁', label: '파일 탐색기', noSide: true, renderSide() {}, open: openFiles });
