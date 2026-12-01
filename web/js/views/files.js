// 📁 파일 탐색기 (0.6.41 안 2 '폴더와 태그'): 선생님 2026-12-01 "너무 직관성이 떨어져" → 시안 중 '폴더와 태그' 고름.
// - 왼쪽: 업무 폴더 나무(학년도 › 분류, 파일 수) + 태그로 좁히기(지금 보이는 파일에 많이 붙은 것 몇 개만).
// - 가운데: 위치 표시 + 이 폴더에서 찾기(이름·요약·내용), 파일마다 바로 [열기]·[폴더], 아래에 '작년 같은 업무'(작년 같은 폴더).
// - 파일의 [자세히]: 내용 요약·태그 고치기·비슷한 파일. 태그는 이 PC 의 앱에만 (파일은 그대로).
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { registerView, openTab } from '../shell.js';
import { renderTidy } from './tidy.js';
import { openHwpEditor } from './hwpedit.js';
import { workFolderLine } from './workfolder.js';

const KIND_LABEL = { year: '학년도', category: '폴더', work: '업무', user: '내 태그', word: '낱말' };
const SHOW_TAGS = 8;
let poll = null;
let gen = 0;   // 탭을 닫거나 다시 그리면 늘어남: 늦게 온 답이 다른 화면을 덮지 않게

function fileIcon(ext) {
    const m = { '.hwp': ['한글', 'h'], '.hwpx': ['한글', 'h'], '.pdf': ['PDF', 'p'], '.xlsx': ['엑셀', 'x'], '.docx': ['워드', 'w'] }[ext]
        || ['글', 't'];
    return el(`span.fx-ico.${m[1]}`, m[0]);
}

function dateText(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

export function openFiles(opts = {}) {
    return openTab({ id: 'files', title: '파일 탐색기', menu: true, wide: true,
        onClose: () => { clearInterval(poll); poll = null; gen++; },
        render(pane) {
            const myGen = ++gen;
            const alive = () => myGen === gen;
            let seq = 0;   // 파일 목록 요청 번호 (마지막 요청의 답만 씀)
            clearInterval(poll); poll = null;
            let state = null;            // /api/filetags (색인 상태)
            let tree = null;             // /api/filetags/folders
            let folder = opts.folder || '';
            let tags = opts.tag ? [opts.tag] : [];
            let openPath = null;         // [자세히] 펼친 파일
            let moreTags = false;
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
            search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(guarded(loadFiles), 300); });

            const openFile = (path, select) => guarded(async e => {
                e.stopPropagation();
                await api.post('/api/filetags/open', { path, select });
            });

            // ---------- 왼쪽: 폴더 나무 ----------
            const pick = (f, open = null) => {
                folder = f; openPath = open;
                const parts = f ? f.split('/') : [];   // 고른 폴더까지 위 폴더를 펴 둠 (펴고 접기는 그 뒤 선생님 마음대로)
                parts.forEach((_, i) => expanded.add(parts.slice(0, i + 1).join('/')));
                renderTree();
                guarded(loadFiles)();
            };
            const renderTree = () => {
                if (!tree) return;
                const rows = [el(`button.fx-node${folder === '' ? '.on' : ''}`, { type: 'button', onclick: () => pick('') },
                    el('span.fx-name', '📚 전체'), el('span.fx-n', tree.total.toLocaleString()))];
                const walk = (nodes, depth) => {
                    for (const n of nodes) {
                        const open = expanded.has(n.path);
                        const has = n.children.length > 0;
                        rows.push(el(`div.fx-row${folder === n.path ? '.on' : ''}`, { style: `padding-left: ${8 + depth * 16}px` },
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
                tags = tags.includes(t) ? tags.filter(x => x !== t) : [...tags, t].slice(-6);
                openPath = null;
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

            // ---------- 가운데: 파일 ----------
            const fileRow = (f, past) => {
                const row = el(`div.fx-file${openPath === f.path ? '.open' : ''}`,
                    el('div.fx-main', { onclick: () => { openPath = openPath === f.path ? null : f.path; guarded(loadFiles)(); } },
                        fileIcon(f.ext),
                        el('div.fx-body',
                            el('div.fx-fname', { title: f.path }, f.name),
                            el('div.fx-meta', past ? el('span.fx-past', '작년') : null, [f.dir || '업무 폴더', dateText(f.mtime)].filter(Boolean).join(' · '),
                                f.error ? ' · ⚠ 내용을 못 읽음' : ''),
                            f.tags.length > 0 && el('div.fx-tags', f.tags.filter(t => t.kind !== 'year' && t.kind !== 'category').slice(0, 4)
                                .map(t => el(`span.fx-tag${tags.includes(t.tag) ? '.on' : ''}`, `#${t.tag}`)))),
                        el('div.fx-acts',
                            state?.can_open && el('button.btn.small.primary', { onclick: openFile(f.path, false) }, '열기'),
                            state?.can_open && el('button.btn.small', { onclick: openFile(f.path, true) }, '폴더'),
                            /\.hwpx?$/i.test(f.path) && el('button.btn.small', { title: '앱 안 한글 편집기로 (원본은 그대로, _고침 으로 저장)',
                                onclick: e => { e.stopPropagation(); openHwpEditor({ path: f.path, name: f.name }); } }, '✎ 편집기'),
                            el('button.btn.small', { 'aria-expanded': String(openPath === f.path) }, openPath === f.path ? '접기' : '자세히'))));
                if (openPath === f.path) row.append(detailBox(f.path));
                return row;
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
                                    await loadFiles();
                                }) }, '✕'))), add, el('button.btn.small', { onclick: addTag }, '더하기'))),
                        d.hidden.length > 0 && el('p.small.muted', `뺀 태그: ${d.hidden.join(', ')} (다시 적으면 되살아남)`),
                        d.related.length > 0 && el('div.fx-dline', el('b', '비슷한 파일'),
                            el('span', d.related.slice(0, 5).map(r => el('button.fx-link', { type: 'button', title: r.path, onclick: () => {
                                tags = []; search.value = '';
                                pick(r.dir || '', r.path);
                            } }, r.past_same_work ? `📅 ${r.name} (${r.year})` : r.name)))));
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

            const loadFiles = async () => {
                if (!state?.index?.files) return;
                const qs = new URLSearchParams({ folder, tags: tags.join('\n'), q: search.value.trim(), include: openPath || '' });
                const mine = ++seq;
                const r = await api.get(`/api/filetags/files?${qs}`);
                if (!alive() || mine !== seq) return;   // 닫은 화면이거나 더 새 요청이 있음
                renderCrumb(r);
                renderTags(r.top_tags || []);
                clear(listBox,
                    el('div.card.fx-card', r.files.length ? r.files.map(f => fileRow(f, false)) : el('div.empty', search.value.trim() ? '찾는 말이 든 파일이 없습니다' : '이 폴더에 파일이 없습니다'),
                        r.total > r.files.length && el('p.small.muted', `최근 ${r.files.length}개만 보입니다. 폴더나 태그를 골라 좁혀 보세요.`)),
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
                const running = !!state.job.running;
                if (running && !poll) poll = setInterval(guarded(refresh), 3000);
                if (!running && poll) { clearInterval(poll); poll = null; await reload(); } else if (fresh) await reload();
            };

            const reload = async () => {
                const t = await api.get('/api/filetags/folders');
                if (!alive()) return;
                tree = t;
                if (!tree.folders.some(n => expanded.has(n.path)) && tree.folders[0]) expanded.add(tree.folders[0].path);   // 맨 위(올해) 폴더는 펴 둠
                renderTree();
                await loadFiles();
            };

            const build = () => {
                wrap = el('div.fx-wrap',
                    el('aside.card.fx-side', el('h3', '업무 폴더'), treeBox, tagBox, statusBox),
                    el('section.fx-center', el('div.fx-top', crumb, tidyBtn, search), listBox));
                clear(inner, wrap);
            };

            guarded(refresh)();
        } });
}

registerView({ id: 'files', icon: '📁', label: '파일 탐색기', noSide: true, renderSide() {}, open: openFiles });
