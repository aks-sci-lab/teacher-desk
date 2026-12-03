// 📁 파일 탐색기 보조 모듈 (0.6.75):
// - 왼쪽 폴더 나무에서 최근 2개 연도만 바로 보이고 이전 연도는 '📦 오래된 폴더' 로 묶기 (실제 파일은 건드리지 않음)
// - 마우스를 오래 대고 있으면 뜨는 전체 파일 이름 말풍선
// - 오른쪽 고정 미리 보기 칸 (요약 · 본문 앞부분 · 비슷한 파일 · 태그 편집)
// - '연관된 파일 모두 보기' 팝업 (화면 이동 없이 팝업으로 확인)
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { openPopup } from '../shell.js';
import { attachDeskFile } from '../aidock.js';
import { makeDeskFileDraggable, matchesAccept } from '../filedrag.js';

const CHAT_ACCEPT = '.xlsx,.pdf,.hwp,.hwpx,.docx,.csv,.txt,.md,.html,.htm';
const KIND_LABEL = { year: '학년도', category: '폴더', work: '업무', user: '내 태그', word: '낱말' };
// 0.6.99 📁 폴더 열기: 눌렀다는 표시(짧은 알림) + 0.8초 안에 또 누르면 무시 (사용 기록에 2초 안 4번 연타가 있었음)
const FOLDER_OPEN_GAP = 800;
let folderOpenedAt = 0;
export async function openFolderOnce(dir) {
    const now = Date.now();
    if (now - folderOpenedAt < FOLDER_OPEN_GAP) return;
    folderOpenedAt = now;
    await api.post('/api/filetags/open-folder', { dir });
    toast('탐색기에서 열었어요');
}

export const ARCHIVE_KEY = '__archive__';
const YEAR_PREFIX = /^(20\d\d)(?:학년도|\b|[^0-9])/;

export function folderYear(name) {
    const m = YEAR_PREFIX.exec(String(name || '').trim());
    return m ? Number(m[1]) : null;
}

// 최근 2개 연도 폴더 + 연도 없는 폴더(양식 등)는 맨 위에, 그 이전 연도 폴더는 '📦 오래된 폴더' 안에 연도별로 묶음
export function groupFolders(folders) {
    const list = Array.isArray(folders) ? folders : [];
    const years = [...new Set(list.map(n => folderYear(n.name)).filter(y => y !== null))].sort((a, b) => b - a);
    if (years.length <= 2) return { top: list, archived: [] };
    const keep = new Set(years.slice(0, 2));
    const top = [];
    const archived = [];
    for (const n of list) {
        const y = folderYear(n.name);
        if (y !== null && !keep.has(y)) archived.push(n);
        else top.push(n);
    }
    if (!archived.length) return { top: list, archived: [] };
    archived.sort((a, b) => (folderYear(b.name) || 0) - (folderYear(a.name) || 0) || a.name.localeCompare(b.name, 'ko'));
    const total = archived.reduce((acc, n) => acc + (n.n || 0), 0);
    return {
        top: [...top, { path: ARCHIVE_KEY, name: '오래된 폴더', n: total, children: archived, virtual: true }],
        archived,
    };
}

export function isArchivedFolder(folders, folderPath) {
    if (!folderPath) return false;
    const { archived } = groupFolders(folders);
    const root = folderPath.split('/')[0];
    return archived.some(n => n.path === root);
}

// 마우스를 파일 줄에 계속 대고 있으면 전체 파일 이름을 말풍선으로 보여 줌 (클릭을 막지 않음)
export function createNameTip() {
    const tip = el('div.fx-name-tip', { role: 'tooltip', hidden: true });
    let timer = null;
    const hide = () => {
        clearTimeout(timer);
        timer = null;
        tip.hidden = true;
        tip.remove();
    };
    const show = (f, anchor) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!anchor.isConnected) return;
            clear(tip,
                el('div.fx-name-tip-main', f.name || f.path),
                f.dir && el('div.fx-name-tip-sub', `📁 ${f.dir.replace(/\//g, ' › ')}`));
            document.body.append(tip);
            tip.hidden = false;
            const r = anchor.getBoundingClientRect();
            const tw = tip.offsetWidth || 260;
            const th = tip.offsetHeight || 42;
            const left = Math.min(Math.max(12, r.left + 32), window.innerWidth - tw - 12);
            const top = r.top - th - 6 >= 8 ? r.top - th - 6 : Math.min(window.innerHeight - th - 8, r.bottom + 6);
            tip.style.left = `${left}px`;
            tip.style.top = `${top}px`;
        }, 420);
    };
    return { show, hide };
}

// 연관된 파일 모두 보기 팝업 (화면 이동 없이 팝업으로 확인)
export function openRelatedPopup({ path, name, canOpen, fileIcon, dateText, openInApp, openFile, onLocate }) {
    return openPopup({
        id: `files-related-${path}`,
        title: `연관된 파일 · ${name}`,
        wide: true,
        refresh: true,
        render(pane, tab) {
            const box = el('div.fx-relpop', el('p.small.muted', '연관된 파일을 찾는 중…'));
            clear(pane, box);
            guarded(async () => {
                const r = await api.get(`/api/filetags/related?path=${encodeURIComponent(path)}`);
                if (!box.isConnected) return;
                let sortKey = 'score';
                const qInput = el('input.fx-relpop-find', { type: 'search', placeholder: '연관 파일 안에서 찾기 (이름·요약)', 'aria-label': '연관 파일 찾기' });
                const listEl = el('div.fx-relpop-list');
                const sortOpts = [['score', '관련도순'], ['mtime', '최신순'], ['name', '이름순']];
                const segBtns = sortOpts.map(([k, lbl]) =>
                    el('button', { type: 'button', onclick: () => { sortKey = k; draw(); } }, lbl));
                const seg = el('div.seg', segBtns);
                const collator = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });
                const draw = () => {
                    segBtns.forEach((b, i) => b.classList.toggle('on', sortOpts[i][0] === sortKey));
                    const q = qInput.value.trim().toLowerCase();
                    let items = (r.files || []).filter(f => !q || `${f.name} ${f.dir || ''} ${f.summary || ''} ${f.snippet || ''} ${(f.shared || []).join(' ')}`.toLowerCase().includes(q));
                    items = [...items].sort((a, b) => sortKey === 'name' ? collator.compare(a.name, b.name)
                        : sortKey === 'score' ? ((b.score || 0) - (a.score || 0)) || ((b.mtime || 0) - (a.mtime || 0))
                        : (b.mtime || 0) - (a.mtime || 0));
                    clear(listEl, items.length ? items.map(f => {
                        const sum = (f.summary || f.snippet || '').trim();
                        const why = (f.shared || []).slice(0, 4).join(' · ');
                        return makeDeskFileDraggable(el('div.fx-relpop-row',
                            el('div.fx-relpop-info',
                                el('div.fl2-top',
                                    fileIcon(f.ext),
                                    el('span.fl-text', { title: f.path }, f.name),
                                    f.dir && el('button.fl-dir', {
                                        type: 'button',
                                        title: `클릭하면 윈도우 탐색기에서 '${f.dir}' 폴더 열기`,
                                        onclick: guarded(async e => {
                                            e.stopPropagation();
                                            await openFolderOnce(f.dir);
                                        }),
                                    }, `📁 ${f.dir.replace(/\//g, ' › ')}`),
                                    f.past_same_work && el('span.fx-past', '작년'),
                                    el('span.fl2-date', dateText(f.mtime))),
                                sum ? el('div.fl2-sum', sum) : el('div.fl2-sum.muted', f.error ? '내용을 읽지 못한 파일' : '아직 요약이 없습니다'),
                                why && el('div.fl2-why', `공통: ${why}`)),
                            el('div.fx-relpop-acts',
                                el('button.btn.small.primary', { type: 'button', onclick: e => { tab.close(); openInApp(f)(e); } }, '열기'),
                                canOpen && el('button.btn.small', { type: 'button', onclick: openFile(f.path, true) }, '폴더'),
                                el('button.btn.small', { type: 'button', onclick: () => { tab.close(); onLocate(f); } }, '목록에서 보기'))),
                        { path: f.path, name: f.name, ext: f.ext });
                    }) : el('div.empty', q ? '찾는 말이 든 연관 파일이 없습니다' : '연관된 파일이 없습니다'));
                };
                qInput.addEventListener('input', draw);
                clear(box,
                    el('div.fx-relpop-head',
                        el('p.small.muted', el('b', r.file.name), ` 과 연관된 파일 ${r.total.toLocaleString()}개`),
                        el('div.fx-relpop-tools', seg, qInput)),
                    listEl);
                draw();
            })();
        },
    });
}

// 오른쪽 고정 미리 보기 칸
export function createPreviewPane({ getCanOpen, fileIcon, dateText, sizeText, openInApp, openFile, openNative, onJump, onTagChanged, onFold, cache }) {
    const box = el('aside.fx-preview', { 'aria-label': '파일 미리 보기' });
    let curPath = null;
    let reqId = 0;

    const empty = (msg = '왼쪽 목록에서 파일을 누르면 요약과 본문 앞부분이 여기에 보입니다.') => {
        curPath = null;
        clear(box,
            el('div.fx-pv-bar', el('span.small.muted', '미리 보기'),
                el('button.btn.small', { type: 'button', title: '미리 보기 칸 접기', onclick: onFold }, '접기')),
            el('div.fx-pv-empty', msg));
    };

    const show = async (f, { force = false } = {}) => {
        if (!f || !f.path) return empty();
        curPath = f.path;
        const mine = ++reqId;
        const canOpen = !!getCanOpen();
        const isHwp = /\.hwpx?$/i.test(f.path);
        const renderContent = d => {
            if (mine !== reqId || curPath !== f.path) return;
            const meta = [
                d.dir ? `📁 ${d.dir.replace(/\//g, ' › ')}` : '',
                dateText(d.mtime),
                sizeText(d.size),
            ].filter(Boolean).join(' · ');
            const sumFull = (d.summary_full || '').trim();
            const sumLine = (d.summary || '').trim();
            const bodyPreview = (d.body_preview || '').trim();
            const rel = d.related || [];
            const add = el('input', { type: 'text', maxLength: 20, placeholder: '새 태그 추가', 'aria-label': '새 태그 추가' });
            const addTag = guarded(async () => {
                if (!add.value.trim()) return;
                await api.post('/api/filetags/tag', { path: f.path, tag: add.value });
                add.value = '';
                cache.delete(f.path);
                onTagChanged();
                show(f, { force: true });
            });
            add.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTag(); } });

            clear(box,
                el('div.fx-pv-head',
                    fileIcon(d.ext || f.ext),
                    el('div.fx-pv-titlebox',
                        el('div.fx-pv-title', d.name || f.name),
                        meta && el('div.fx-pv-meta', meta)),
                    el('button.btn.small', { type: 'button', title: '미리 보기 칸 접기', onclick: onFold }, '접기')),
                el('div.fx-pv-acts',
                    el('button.btn.small.primary', { type: 'button', onclick: openInApp(f) }, isHwp ? '✎ 편집기로 열기' : '열기'),
                    matchesAccept(f.name || f.path, CHAT_ACCEPT) && el('button.btn.small', {
                        type: 'button', title: '오른쪽 AI 채팅창에 바로 첨부 (파일을 끌어다 놓아도 됩니다)',
                        onclick: () => attachDeskFile({ path: f.path, name: d.name || f.name }),
                    }, '📎 AI 첨부'),
                    canOpen && el('button.btn.small', { type: 'button', onclick: openFile(f.path, true) }, '폴더에서 보기'),
                    canOpen && el('button.btn.small', { type: 'button', onclick: openNative(f) }, '원래 프로그램')),
                el('div.fx-pv-card',
                    el('div.fx-pv-h', '✨ 요약'),
                    sumFull ? el('pre.fx-pv-sum', sumFull)
                        : sumLine ? el('div.fx-pv-sum', sumLine)
                        : el('p.small.muted', d.error ? '내용을 읽지 못한 파일입니다 (그림 PDF 등).' : '아직 AI 요약이 없습니다. 왼쪽 아래 [다시 읽기]에서 AI 요약을 켜면 만들어집니다.')),
                el('div.fx-pv-card',
                    el('div.fx-pv-h', '본문 앞부분'),
                    bodyPreview ? el('pre.fx-pv-body', bodyPreview)
                        : el('p.small.muted', d.error ? `읽기 실패: ${d.error}` : '읽어 둔 본문 글자가 없습니다.')),
                el('div.fx-pv-card',
                    el('div.fx-pv-hrow',
                        el('div.fx-pv-h', '비슷한 파일', el('span.muted', ' · 관련도순')),
                        rel.length > 0 && el('button.fx-link.small', { type: 'button', onclick: () => openRelatedPopup({
                            path: f.path, name: d.name || f.name, canOpen, fileIcon, dateText, openInApp, openFile, onLocate: onJump,
                        }) }, '모두 보기 (팝업) ›')),
                    rel.length ? el('div.fx-pv-rel', rel.slice(0, 5).map(r => makeDeskFileDraggable(el('button.fx-pv-relitem', {
                        type: 'button',
                        title: r.shared?.length ? `${r.path}\n공통: ${r.shared.slice(0, 4).join(' · ')}` : r.path,
                        onclick: () => onJump(r) },
                        fileIcon(r.ext),
                        el('span.fx-pv-relname', r.name),
                        r.past_same_work && el('span.fx-past', '작년'),
                        el('span.fx-pv-reldate', dateText(r.mtime))), { path: r.path, name: r.name, ext: r.ext })))
                        : el('p.small.muted', '비슷한 파일이 아직 없습니다')),
                el('details.fx-pv-tags',
                    el('summary.small.muted', `태그 보기·고치기 (${(d.tags || []).length})`),
                    el('div.fx-pv-tagbody',
                        el('div.fx-chips', (d.tags || []).map(t => el('span.fx-tag.edit', { title: KIND_LABEL[t.kind] || '' }, `#${t.tag}`,
                            el('button', { type: 'button', title: '이 파일에서 태그 빼기', 'aria-label': `${t.tag} 빼기`, onclick: guarded(async () => {
                                await api.post('/api/filetags/untag', { path: f.path, tag: t.tag });
                                cache.delete(f.path);
                                onTagChanged();
                                show(f, { force: true });
                            }) }, '✕')))),
                        el('div.row', add, el('button.btn.small', { type: 'button', onclick: addTag }, '더하기')),
                        (d.hidden || []).length > 0 && el('p.small.muted', `뺀 태그: ${d.hidden.join(', ')}`)))
            );
        };

        if (!force && cache.has(f.path)) {
            renderContent(cache.get(f.path));
            return;
        }
        clear(box,
            el('div.fx-pv-head',
                fileIcon(f.ext),
                el('div.fx-pv-titlebox', el('div.fx-pv-title', f.name)),
                el('button.btn.small', { type: 'button', onclick: onFold }, '접기')),
            el('p.small.muted', { style: 'padding: 12px' }, '불러오는 중…'));
        try {
            const d = await api.get(`/api/filetags/file?path=${encodeURIComponent(f.path)}`);
            cache.set(f.path, d);
            renderContent(d);
        } catch (e) {
            if (mine === reqId) clear(box, el('p.small.muted', { style: 'padding: 12px' }, e.message || '미리 보기를 불러오지 못했습니다.'));
        }
    };

    empty();
    return { el: box, show, empty, current: () => curPath };
}
