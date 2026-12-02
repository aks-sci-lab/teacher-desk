// 📁 파일 탐색기 (0.6.41 안 2 '폴더와 태그'): 선생님 2026-12-01 "너무 직관성이 떨어져" → 시안 중 '폴더와 태그' 고름.
// - 왼쪽: 업무 폴더 나무(학년도 › 분류, 파일 수) + 태그로 좁히기(지금 보이는 파일에 많이 붙은 것 몇 개만).
// - 가운데: 위치 표시 + 이 폴더에서 찾기(이름·요약·내용), 파일마다 바로 [열기]·[폴더], 아래에 '작년 같은 업무'(작년 같은 폴더).
// - 파일의 [참고]: 내용 요약·태그 고치기. 태그는 이 PC 의 앱에만 (파일은 그대로).
// - 0.6.59 선생님 요청: 파일 줄에 커서를 올리면 비슷한 파일(최신순, 이름·날짜만)·연관 태그가 작은 창으로.
//   파일 줄 두 번 누르기 = 원래 프로그램, [열기] = 앱 안에서 (한글은 한글 편집기, 그 밖은 앱 안 보기).
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { registerView, openTab, on } from '../shell.js';
import { renderTidy } from './tidy.js';
import { openHwpEditor } from './hwpedit.js';
import { openFileView, openOriginal } from './fileview.js';
import { workFolderLine } from './workfolder.js';

const KIND_LABEL = { year: '학년도', category: '폴더', work: '업무', user: '내 태그', word: '낱말' };
const SHOW_TAGS = 8;
let poll = null;
let gen = 0;   // 탭을 닫거나 다시 그리면 늘어남: 늦게 온 답이 다른 화면을 덮지 않게
let hideHover = () => {};   // 커서 창 닫기 (탭을 닫을 때도)
let curPop = null;
// 0.6.59 가볍게: 마지막으로 받은 폴더 나무·파일 목록을 기억해 두었다가 탐색기를 다시 열면 바로 그리고, 새 답이 다르면 그때만 다시 그림
const memo = { folders: null, files: new Map() };
let onOpenedHook = null;   // 0.6.65 열어본 파일이 바뀌면 탐색기가 열려 있을 때 바로 갱신
on('file-opened', () => { memo.folders = null; onOpenedHook?.(); });
const CHUNK = 40;   // 긴 목록은 이만큼씩 그림 (아래로 내리면 이어서)
// 화면을 굴리면 커서 창은 닫음 (창 안을 굴리는 것은 빼고)
document.addEventListener('scroll', e => { if (curPop && !curPop.contains(e.target)) hideHover(); }, true);

function fileIcon(ext) {
    const m = { '.hwp': ['한글', 'h'], '.hwpx': ['한글', 'h'], '.pdf': ['PDF', 'p'], '.xlsx': ['엑셀', 'x'], '.docx': ['워드', 'w'] }[ext]
        || ['글', 't'];
    return el(`span.fx-ico.${m[1]}`, m[0]);
}

function kindText(ext) {
    return { '.hwp': '한글', '.hwpx': '한글', '.pdf': 'PDF', '.xlsx': '엑셀', '.docx': '워드', '.txt': '텍스트', '.html': '웹 문서', '.htm': '웹 문서' }[ext] || (ext || '').replace('.', '').toUpperCase();
}

function sizeText(n) {
    if (n == null) return '';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

// 0.6.63 정렬 (선생님 "폴더에서 정렬 기능도"): 윈도우 탐색기처럼 목록 머리글을 누르면 그 기준으로, 한 번 더 누르면 반대로. 고른 것은 기억
const SORT_COLS = [['name', '이름', false], ['mtime', '수정한 날짜', true], ['ext', '종류', false], ['size', '크기', true]];   // [키, 이름, 처음 누를 때 내림차순?]
const SORT_KEY = 'desk.files.sort';
let sortBy = { key: 'mtime', desc: true };
try { const v = JSON.parse(localStorage.getItem(SORT_KEY) || 'null'); if (v && SORT_COLS.some(c => c[0] === v.key)) sortBy = { key: v.key, desc: !!v.desc }; } catch (e) { /* 기억 못 해도 기본 정렬로 */ }
const saveSort = () => { try { localStorage.setItem(SORT_KEY, JSON.stringify(sortBy)); } catch (e) { /* 그냥 지금만 */ } };
// 연관된 파일 모두 보기처럼 화면에서 받은 목록을 바로 정렬할 때 (서버와 같은 규칙: 같으면 이름 순, 숫자는 크기대로)
const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
function sortList(list, by = sortBy) {
    const k = by.key;
    const val = f => k === 'mtime' ? f.mtime || 0 : k === 'opened_at' ? f.opened_at || 0 : k === 'size' ? f.size || 0 : k === 'ext' ? f.ext || '' : 0;
    const out = [...list].sort((a, b) => collator.compare(a.name, b.name));
    if (k === 'name') return by.desc ? out.reverse() : out;
    return out.sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'string' ? collator.compare(x, y) : x - y; return by.desc ? -c : c; });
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
        onClose: () => { clearInterval(poll); poll = null; gen++; hideHover(); onOpenedHook = null; },
        render(pane) {
            const myGen = ++gen;
            const alive = () => myGen === gen;
            let seq = 0;   // 파일 목록 요청 번호 (마지막 요청의 답만 씀)
            clearInterval(poll); poll = null;
            let state = null;            // /api/filetags (색인 상태)
            let tree = null;             // /api/filetags/folders
            let folder = opts.folder || '';
            let tags = opts.tag ? [opts.tag] : [];
            let openPath = null;         // [참고] 펼친 파일
            let moreTags = false;
            let relFor = null;           // 커서 창 [자세히]: 이 파일과 연관된 파일 모두 보기 ({path, name}), 없으면 평소 폴더 보기
            let recentMode = !!opts.recent;   // 0.6.65 왼쪽 '🕒 최근 열어본 파일' 선택 여부
            let recentSort = { key: 'opened_at', desc: true };
            let recentTop = null;        // '📚 전체' 첫 화면 맨 위에 작게 보여 줄 최근 5건
            let wrap = null;             // 만든 화면 (다른 메뉴에 갔다 오면 pane 이 비므로 붙어 있는지로 확인)
            const built = () => !!wrap && pane.contains(wrap) && inner.contains(wrap);
            // 0.6.43 위쪽 두 탭: 📁 폴더와 태그 | 🧹 정리 도우미 (정리 도우미는 색인 없이도 됨)
            let view = opts.tidy ? 'tidy' : 'browse';
            let tidyFolder = opts.tidyFolder || '';
            let tidySection = opts.tidySection || '';
            const inner = el('div.fx-inner');
            const segBar = el('div.fx-seg');
            const drawSeg = () => clear(segBar, el('div.seg.fx-tabs', { role: 'tablist' },
                el(`button${view === 'browse' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'browse'), onclick: () => switchView('browse') }, '📁 폴더와 태그'),
                el(`button${view === 'tidy' ? '.on' : ''}`, { type: 'button', role: 'tab', 'aria-selected': String(view === 'tidy'), onclick: () => switchView('tidy', '') }, '🧹 정리 도우미')),
                el('span.muted.small', view === 'tidy' ? '파일을 지우지 않고 옮기기만 · 옮긴 것은 되돌릴 수 있음' : ''));
            const switchView = (v, f = tidyFolder) => {
                view = v; tidyFolder = f;
                drawSeg();
                if (v === 'tidy') {
                    clearInterval(poll); poll = null; wrap = null;
                    const tb = el('div');
                    clear(inner, tb);
                    renderTidy(tb, { folder: tidyFolder, section: tidySection, canOpen: state ? state.can_open : false });
                    tidySection = '';   // 처음 한 번만 (aidock '파일 정리 화면' → 한꺼번에 나누기)
                } else {
                    guarded(refresh)();
                }
            };
            clear(pane, el('div.fx-outer', segBar, inner));
            drawSeg();
            const expanded = new Set();

            const treeBox = el('div.fx-tree');
            const tagBox = el('div.fx-tagbox');
            const statusBox = el('div.fx-status');
            const crumb = el('div.fx-crumb');
            const search = el('input', { type: 'search', placeholder: '이 폴더에서 찾기 (이름·내용)', 'aria-label': '이 폴더에서 찾기' });
            const listBox = el('div.fx-list');
            const tidyBtn = el('button.btn.small', { type: 'button', hidden: true, title: '이 폴더 안의 여러 판·들어갈 곳을 미리보기로',
                onclick: () => switchView('tidy', folder) }, '🧹 이 폴더 정리');
            let timer = null;
            search.addEventListener('input', () => { clearTimeout(timer); relFor = null; timer = setTimeout(guarded(loadFiles), 200); });

            const openFile = (path, select) => guarded(async e => {
                e.stopPropagation();
                await api.post('/api/filetags/open', { path, select });
            });
            // [열기]: 앱 안에서. 한글은 한글 편집기 (원본은 그대로, _고침 으로 저장), 그 밖은 앱 안 보기
            const openInApp = f => e => {
                e.stopPropagation();
                hideHover();
                if (/\.hwpx?$/i.test(f.path)) openHwpEditor({ path: f.path, name: f.name });
                else openFileView(f, { canOpen: !!state?.can_open });
            };
            // 두 번 누르기: 원래 프로그램 (한글·엑셀 등 이 PC 에 깔린 것)
            const openNative = f => guarded(async e => {
                e.stopPropagation();
                window.getSelection()?.removeAllRanges();
                hideHover();
                if (!state?.can_open) { toast('원래 프로그램으로 열기는 윈도우에서만 됩니다. [열기]로 앱 안에서 보세요.'); return; }
                await openOriginal(f.path);
            });

            // ---------- 커서를 올리면 뜨는 작은 창: 파일명 오른쪽에 띄워 파일명을 가리지 않음 (0.6.69) ----------
            const cache = new Map();
            const pop = el('div.fx-pop', { role: 'dialog', 'aria-label': '비슷한 파일과 연관 태그', hidden: true });
            curPop = pop;
            let showTimer = null, hideTimer = null, popFor = null;
            hideHover = () => { clearTimeout(showTimer); clearTimeout(hideTimer); pop.hidden = true; popFor = null; pop.remove(); };
            const keepPop = () => clearTimeout(hideTimer);
            const leavePop = () => { clearTimeout(showTimer); clearTimeout(hideTimer); hideTimer = setTimeout(hideHover, 220); };
            pop.addEventListener('mouseenter', keepPop);
            pop.addEventListener('mouseleave', leavePop);
            pane.addEventListener('scroll', hideHover, { passive: true });
            const place = anchor => {
                const r = anchor.getBoundingClientRect();
                const nameR = anchor.querySelector('.fl-name')?.getBoundingClientRect().right || (r.left + 320);
                const w = Math.min(330, window.innerWidth - 24);
                pop.style.width = `${w}px`;
                const left = Math.min(Math.max(nameR + 8, r.right - w - 8), window.innerWidth - w - 12);
                pop.style.left = `${Math.max(12, left)}px`;
                const below = r.bottom + 4, h = pop.offsetHeight || 220;
                pop.style.top = `${below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 4) : below}px`;
            };
            const fillPop = (f, d, anchor) => {
                if (popFor !== f.path) return;
                const files = d.related || [];
                const own = new Set((d.tags || []).map(t => t.tag));
                const rtags = (d.related_tags || []).filter(t => !tags.includes(t.tag) && !own.has(t.tag)).slice(0, 8);
                const mine = (d.tags || []).filter(t => t.kind !== 'year' && t.kind !== 'category').slice(0, 6);
                const closeBtn = el('button.icon-btn.fx-pop-x', { type: 'button', title: '닫기', 'aria-label': '닫기', onclick: hideHover }, '✕');
                clear(pop,
                    mine.length > 0 && el('div.fx-pop-top', el('div.fx-pop-h', '이 파일 태그'), closeBtn),
                    mine.length > 0 && el('div.fx-chips', mine.map(t => el(`button.fx-chip${tags.includes(t.tag) ? '.on' : ''}`, { type: 'button', title: '이 태그로 좁히기',
                        onclick: () => { hideHover(); toggleTag(t.tag); } }, t.tag))),
                    el('div.fx-pop-top', el('div.fx-pop-h', '비슷한 파일', el('span.muted', ' · 최신순')), !mine.length && closeBtn),
                    files.length ? el('div.fx-pop-list', files.slice(0, 6).map(r => el('button.fx-pop-file', { type: 'button', title: r.path,
                        onclick: () => { hideHover(); tags = []; search.value = ''; pick(r.dir || '', r.path); } },
                        el('span.fx-pop-name', r.name), el('span.fx-pop-date', dateText(r.mtime)))))
                        : el('p.small.muted', '비슷한 파일이 아직 없습니다'),
                    rtags.length > 0 && el('div.fx-pop-h', '연관 태그'),
                    rtags.length > 0 && el('div.fx-chips', rtags.map(t => el('button.fx-chip', { type: 'button', title: '이 태그로 좁히기',
                        onclick: () => { hideHover(); toggleTag(t.tag); } }, t.tag))),
                    files.length > 0 && el('button.fx-pop-more', { type: 'button', title: '이 파일과 연관된 파일을 모두 탐색기에 보이기',
                        onclick: () => { hideHover(); relFor = { path: f.path, name: f.name }; openPath = null; guarded(loadFiles)(); } }, '자세히 · 연관된 파일 모두 보기 ›'));
                place(anchor);
            };
            const hover = (f, anchor) => {
                clearTimeout(hideTimer); clearTimeout(showTimer);
                if (popFor === f.path && !pop.hidden) return;
                showTimer = setTimeout(guarded(async () => {
                    popFor = f.path;
                    document.body.append(pop);
                    pop.hidden = false;
                    if (!cache.has(f.path)) {
                        clear(pop, el('p.small.muted', '찾는 중…'));
                        place(anchor);
                        cache.set(f.path, await api.get(`/api/filetags/file?path=${encodeURIComponent(f.path)}`));
                    }
                    if (!alive() || !anchor.isConnected) { hideHover(); return; }
                    fillPop(f, cache.get(f.path), anchor);
                }), 650);
            };

            // ---------- 왼쪽: 폴더 나무 ----------
            const pick = (f, open = null) => {
                recentMode = false; folder = f; openPath = open; relFor = null;
                search.placeholder = '이 폴더에서 찾기 (이름·내용)';
                const parts = f ? f.split('/') : [];   // 고른 폴더까지 위 폴더를 펴 둠 (펴고 접기는 그 뒤 선생님 마음대로)
                parts.forEach((_, i) => expanded.add(parts.slice(0, i + 1).join('/')));
                renderTree();
                guarded(loadFiles)();
            };
            const pickRecent = () => {
                recentMode = true; folder = ''; tags = []; relFor = null; openPath = null;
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
                const walk = (nodes, depth) => {
                    for (const n of nodes) {
                        const open = expanded.has(n.path);
                        const has = n.children.length > 0;
                        rows.push(el(`div.fx-row${!recentMode && folder === n.path ? '.on' : ''}`, { style: `padding-left: ${8 + depth * 16}px` },
                            has ? el('button.fx-tw', { type: 'button', 'aria-label': open ? '접기' : '펴기', onclick: () => {
                                if (open) expanded.delete(n.path); else expanded.add(n.path);
                                renderTree();
                            } }, open ? '▾' : '▸') : el('span.fx-tw'),
                            el('button.fx-node', { type: 'button', onclick: () => pick(n.path), title: n.path },
                                el('span.fx-name', `${open && has ? '📂' : '📁'} ${n.name}`), el('span.fx-n', n.n.toLocaleString()))));
                        if (open && has) walk(n.children, depth + 1);
                    }
                };
                walk(tree.folders, 0);
                clear(treeBox, rows);
            };

            // ---------- 왼쪽: 태그로 좁히기 ----------
            const toggleTag = t => {
                recentMode = false;
                tags = tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t].slice(-6);
                openPath = null; relFor = null;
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
                hideHover();
                if (!path && !window.confirm('최근 열어본 파일 목록을 모두 비울까요?\n(실제 파일은 지워지지 않습니다)')) return;
                await api.del(path ? `/api/filetags/recent?path=${encodeURIComponent(path)}` : '/api/filetags/recent');
                memo.folders = null;
                if (tree) { tree.recent_count = path ? Math.max(0, (tree.recent_count || 1) - 1) : 0; renderTree(); }
                recentTop = null;
                await loadFiles();
            });

            // ---------- 가운데: 파일 ----------
            // 0.6.63 한 줄 목록 (선생님 "필요한 정보 위주로", 시안 A): 이름 | 수정한 날짜(또는 열어본 때) | 종류 | 크기.
            // 단추는 커서를 올린 줄(또는 펼친 줄)에만. 태그·비슷한 파일은 커서 풍선에. 다른 폴더 파일이면 이름 옆에 폴더를 흐리게
            const fileRow = (f, past, optsRow = {}) => {
                const isRecent = !!optsRow.recent;
                const here = !isRecent && (folder || '') === (f.dir || '');
                const when = isRecent ? openedText(f.opened_at) : dateText(f.mtime);
                const whenTitle = isRecent && f.opened_at ? `열어본 때: ${new Date(f.opened_at * 1000).toLocaleString('ko-KR')}${f.open_count > 1 ? ` (${f.open_count}번)` : ''}` : '';
                const row = el(`div.fx-file.fl${openPath === f.path ? '.open' : ''}`,
                    el('div.fl-row', { title: '두 번 누르면 원래 프로그램으로 · 커서를 올려 두면 비슷한 파일',
                        ondblclick: openNative(f),
                        onmouseenter: e => hover(f, e.currentTarget), onmouseleave: leavePop },
                        el('div.fl-name', fileIcon(f.ext),
                            el('span.fl-text', { title: f.path }, f.name),
                            !here && f.dir ? el('span.fl-dir', { title: `폴더: ${f.dir}` },
                                `📁 ${(folder && !isRecent && f.dir.startsWith(folder + '/') ? f.dir.slice(folder.length + 1) : f.dir).replace(/\//g, ' › ')}`) : null,
                            past ? el('span.fx-past', '작년') : null,
                            f.error ? el('span.fl-warn', { title: '내용을 못 읽어 찾기·태그에서 빠질 수 있음' }, '⚠') : null),
                        el('span.fl-c', { title: whenTitle }, when),
                        el('span.fl-c', kindText(f.ext)),
                        el('span.fl-c.fl-r', sizeText(f.size)),
                        el('div.fl-acts',
                            el('button.btn.small.primary', { type: 'button', ondblclick: e => e.stopPropagation(), onclick: openInApp(f),
                                title: /\.hwpx?$/i.test(f.path) ? '앱 안 한글 편집기로 (원본은 그대로, _고침 으로 저장)' : '앱 안에서 보기' }, '열기'),
                            state?.can_open && el('button.btn.small', { type: 'button', ondblclick: e => e.stopPropagation(), onclick: openFile(f.path, true), title: '탐색기에서 이 파일 골라 두기' }, '폴더'),
                            el('button.btn.small.fx-ref', { type: 'button', 'aria-expanded': String(openPath === f.path), title: '내용 요약·태그 고치기',
                                ondblclick: e => e.stopPropagation(),
                                onclick: e => { e.stopPropagation(); hideHover(); toggleDetail(row, f.path); } },
                                openPath === f.path ? '접기' : '참고'),
                            isRecent && el('button.icon-btn.fl-drop', { type: 'button', title: '열어본 목록에서 빼기 (파일은 그대로)', 'aria-label': '목록에서 빼기',
                                ondblclick: e => e.stopPropagation(), onclick: dropRecent(f.path) }, '✕'))));
                row.dataset.path = f.path;
                if (openPath === f.path) row.append(detailBox(f.path));
                return row;
            };
            // [참고] 펴고 접기: 목록 전체를 다시 받지 않고 그 줄만 (0.6.59 가볍게)
            const setOpen = (row, on) => {
                row.classList.toggle('open', on);
                const b = row.querySelector('.fx-ref');
                if (b) { b.textContent = on ? '접기' : '참고'; b.setAttribute('aria-expanded', String(on)); }
                row.querySelector(':scope > .fx-detail')?.remove();
                if (on) row.append(detailBox(row.dataset.path));
            };
            const toggleDetail = (row, path) => {
                const on = openPath !== path;
                listBox.querySelectorAll('.fx-file.open').forEach(r => setOpen(r, false));
                openPath = on ? path : null;
                if (on) setOpen(row, true);
            };
            // 긴 목록은 CHUNK 개씩: 처음엔 위쪽만 그리고, 아래 끝이 보이면 이어서 (펼친 파일까지는 처음에 그림)
            const rowsOf = (files, past, optsRow = {}) => {
                const box = el('div.fx-rows');
                let i = 0;
                const upto = Math.max(CHUNK, openPath ? files.findIndex(f => f.path === openPath) + 1 : 0);
                const more = el('div.fx-more', { 'aria-hidden': 'true' });
                const add = n => {
                    const end = Math.min(files.length, i + n);
                    const frag = document.createDocumentFragment();
                    for (; i < end; i++) frag.append(fileRow(files[i], past === 'rel' ? files[i].past_same_work : past, optsRow));
                    box.insertBefore(frag, more.isConnected ? more : null);
                    if (i >= files.length) { more.remove(); io?.disconnect(); }
                };
                const io = files.length > upto && 'IntersectionObserver' in window
                    ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) add(CHUNK); }, { rootMargin: '600px' }) : null;
                add(io ? upto : files.length);
                if (io && i < files.length) { box.append(more); io.observe(more); }
                return box;
            };

            const detailBox = path => {
                const box = el('div.fx-detail', el('p.small.muted', '불러오는 중…'));
                guarded(async () => {
                    const d = await api.get(`/api/filetags/file?path=${encodeURIComponent(path)}`);
                    const add = el('input', { type: 'text', maxLength: 20, placeholder: '새 태그', 'aria-label': '새 태그' });
                    const addTag = guarded(async () => {
                        if (!add.value.trim()) return;
                        await api.post('/api/filetags/tag', { path, tag: add.value });
                        add.value = '';
                        cache.clear(); memo.files.clear();
                        await loadFiles();
                    });
                    add.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTag(); } });
                    const sum = d.summary || '';
                    clear(box,
                        d.summary_full ? el('pre.fx-sum', '✨ ', d.summary_full) : sum ? el('p.fx-sum', '✨ ', sum) : el('p.small.muted', 'AI 요약이 없습니다 (왼쪽 아래 [다시 읽기]에서 AI 요약을 켜면 생김)'),
                        el('div.fx-dline', el('b', '태그'),
                            el('span.fx-chips', d.tags.map(t => el('span.fx-tag.edit', { title: KIND_LABEL[t.kind] || '' }, `#${t.tag}`,
                                el('button', { type: 'button', title: '이 파일에서 태그 빼기', 'aria-label': `${t.tag} 빼기`, onclick: guarded(async () => {
                                    await api.post('/api/filetags/untag', { path, tag: t.tag });
                                    cache.clear(); memo.files.clear();
                                    await loadFiles();
                                }) }, '✕'))), add, el('button.btn.small', { onclick: addTag }, '더하기'))),
                        d.hidden.length > 0 && el('p.small.muted', `뺀 태그: ${d.hidden.join(', ')} (다시 적으면 되살아남)`),
                        el('p.small.muted', '비슷한 파일·연관 태그는 파일 줄에 커서를 올려 두면 보입니다'));
                })();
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

            // 목록 머리글: 이름 | 수정한 날짜(또는 열어본 때) | 종류 | 크기 (누르면 그 기준, 다시 누르면 반대로)
            const RECENT_COLS = [['name', '이름', false], ['opened_at', '열어본 때', true], ['ext', '종류', false], ['size', '크기', true]];
            const sortHead = (forRecent = false) => {
                const cols = forRecent ? RECENT_COLS : SORT_COLS;
                const cur = forRecent ? recentSort : sortBy;
                return el('div.fl-head', { role: 'toolbar', 'aria-label': '정렬 (머리글을 누르면 그 순서로)' },
                    cols.map(([key, label, firstDesc]) => {
                        const on = cur.key === key;
                        return el(`button.fl-hbtn${on ? '.on' : ''}${key === 'size' ? '.fl-r' : ''}`, { type: 'button', 'aria-pressed': String(on),
                            title: on ? '한 번 더 누르면 반대 순서로' : `${label} 순으로`,
                            onclick: () => {
                                if (forRecent) recentSort = on ? { key, desc: !recentSort.desc } : { key, desc: firstDesc };
                                else { sortBy = on ? { key, desc: !sortBy.desc } : { key, desc: firstDesc }; saveSort(); }
                                guarded(loadFiles)();
                            } }, label, on ? el('span.fx-arrow', cur.desc ? ' ▼' : ' ▲') : null);
                    }), el('span'));
            };

            // 커서 창 [자세히]: 이 파일과 연관된 파일 모두 (정렬은 위 머리글대로). [← 돌아가기]로 원래 폴더 보기
            const loadRelated = async () => {
                const mine = ++seq;
                const r = await api.get(`/api/filetags/related?path=${encodeURIComponent(relFor.path)}`);
                if (!alive() || mine !== seq || !relFor) return;
                tidyBtn.hidden = true;
                clear(crumb, el('button.btn.small', { type: 'button', onclick: () => { relFor = null; openPath = null; guarded(loadFiles)(); } }, '← 돌아가기'),
                    el('span', ' ', el('b', r.file.name), el('span.muted', ` 과 연관된 파일 ${r.total.toLocaleString()}개`)));
                clear(listBox, el('div.card.fx-card', sortHead(), r.files.length ? rowsOf(sortList(r.files), 'rel') : el('div.empty', '연관된 파일이 없습니다')));
            };

            // 0.6.65 최근 열어본 파일 전체 보기 (왼쪽 '🕒 최근 열어본 파일')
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
                clear(listBox, el('div.card.fx-card',
                    r.files.length > 0 && sortHead(true),
                    r.files.length ? rowsOf(sortList(r.files, recentSort), false, { recent: true })
                        : el('div.empty', q ? '찾는 말이 든 열어본 파일이 없습니다' : '아직 열어본 파일이 없습니다. 파일에서 [열기]를 누르거나 두 번 눌러 열면 여기에 남습니다.')));
            };

            const recentPreviewCard = () => {
                if (folder || tags.length || search.value.trim() || !recentTop?.files?.length) return null;
                return el('div.card.fx-card.fx-recentcard',
                    el('div.fx-recent-head',
                        el('h4', `🕒 최근 열어본 파일`),
                        el('button.fx-link.small', { type: 'button', onclick: pickRecent },
                            recentTop.total > recentTop.files.length ? `모두 보기 (${recentTop.total}) ›` : '전체 목록 ›')),
                    recentTop.files.map(f => fileRow(f, false, { recent: true })));
            };

            const loadFiles = async () => {
                if (!state?.index?.files) return;
                if (relFor) return loadRelated();
                if (recentMode) return loadRecent();
                const qs = new URLSearchParams({ folder, tags: tags.join('\n'), q: search.value.trim(), include: openPath || '', sort: sortBy.key, desc: sortBy.desc ? '1' : '0' }).toString();
                const mine = ++seq;
                const old = memo.files.get(qs);
                if (old) draw(old.r);   // 기억해 둔 것을 먼저 (새 답이 같으면 다시 그리지 않음)
                const wantTop = !folder && !tags.length && !search.value.trim();
                const [r, rec] = await Promise.all([
                    api.get(`/api/filetags/files?${qs}`),
                    wantTop ? api.get('/api/filetags/recent?limit=5').catch(() => null) : Promise.resolve(null),
                ]);
                if (!alive() || mine !== seq) return;   // 닫은 화면이거나 더 새 요청이 있음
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
            };

            // ---------- 색인 상태 (왼쪽 아래, 작게) ----------
            const withAI = el('input', { type: 'checkbox' });
            const readBtn = el('button.btn.small', { onclick: guarded(async () => {
                await api.post('/api/folderdoc/index', { ai: withAI.checked });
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
                    r && r.cloud_later ? el('div.small.muted', `드라이브 파일 ${r.cloud_later}개는 다음에 (한 번에 100개씩, 다시 누르면 이어서)`) : null,
                    r && r.error_files && r.error_files.length ? el('details.small',
                        el('summary', `읽지 못한 파일 ${r.errors}개 (건너뜀)`),
                        el('ul', r.error_files.map(f => el('li', { title: f.path }, `${f.path.split('/').pop()} · ${f.error}`))),
                        r.errors > r.error_files.length ? el('div.muted', `외 ${r.errors - r.error_files.length}개`) : null) : null,
                    j.error ? el('div.small', { style: 'color: var(--danger)' }, `⚠ ${j.error}`) : null,
                    state.folder_changed ? el('div.small', '⚠ 업무 폴더를 바꾸셨으면 [다시 읽기]를 눌러 주세요') : null,
                    el('div.row', readBtn, stopBtn),
                    el('label.fx-ai', withAI, el('span', 'AI 요약도 (업무 이름 태그, 파일이 많으면 오래 걸림)')));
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
                            : [workFolderLine({ folder: state.folder, onSaved: refresh }),el('p.muted', '처음 한 번 파일 내용을 읽어 태그를 붙입니다. 구글 드라이브 폴더는 PC 가 느려지지 않게 한 번에 100개씩 읽습니다.'),
                                running ? el('p', `읽는 중… ${state.job.progress?.total ? `${state.job.progress.done}/${state.job.progress.total}` : ''}`)
                                    : el('button.btn.primary', { onclick: guarded(async () => { await api.post('/api/folderdoc/index', {}); await refresh(); }) }, '업무 폴더 읽기 시작')]));
                    if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                    wrap = null;
                    return;
                }
                const fresh = !built();
                if (fresh) build();
                renderStatus();
                const running = !!state.job.running || !!state.tagging;   // 태그 맞추기가 뒤에서 도는 중이면 끝나면 다시 그림
                if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                if (!running && poll) { clearInterval(poll); poll = null; await reload(); } else if (fresh) await reload();
            };

            const reload = async () => {
                const setTree = t => {
                    tree = t;
                    if (!tree.folders.some(n => expanded.has(n.path)) && tree.folders[0]) expanded.add(tree.folders[0].path);   // 맨 위(올해) 폴더는 펴 둠
                    renderTree();
                };
                if (memo.folders && !tree) setTree(memo.folders.t);
                // 폴더 나무와 파일 목록을 한꺼번에 받음 (예전: 나무를 받은 뒤에야 목록을 물음)
                const [t] = await Promise.all([api.get('/api/filetags/folders'), loadFiles()]);
                if (!alive()) return;
                const sig = JSON.stringify(t);
                if (memo.folders?.sig === sig && tree) return;
                memo.folders = { t, sig };
                setTree(t);
            };

            const build = () => {
                wrap = el('div.fx-wrap',
                    el('aside.card.fx-side', el('h3', '업무 폴더'), treeBox, tagBox, statusBox),
                    el('section.fx-center', el('div.fx-top', crumb, tidyBtn, search), listBox));
                clear(inner, wrap);
            };

            onOpenedHook = () => {
                if (!alive() || !built() || view !== 'browse') return;
                api.get('/api/filetags/folders').then(t => { if (alive()) { tree = t; renderTree(); } }).catch(() => {});
                if (recentMode || (!folder && !tags.length && !search.value.trim() && !relFor)) guarded(loadFiles)();
            };

            guarded(refresh)();
        } });
}

registerView({ id: 'files', icon: '📁', label: '파일 탐색기', noSide: true, renderSide() {}, open: openFiles });
