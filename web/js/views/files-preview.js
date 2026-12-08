// 📁 파일 탐색기 보조 모듈 (0.6.75):
// - 왼쪽 폴더 나무에서 오래된 문서(올해-2 학년도 이하·'오래된 문서' 폴더)는 '📦 오래된 폴더' 로 묶기 (실제 파일은 건드리지 않음)
// - 마우스를 오래 대고 있으면 뜨는 전체 파일 이름 말풍선
// - 오른쪽 고른 파일 카드 (요약 · 관련 파일, 본문 앞부분은 접어 둠 0.6.136). 0.6.111 태그 보기·고치기는 뺌 (선생님 2026-12-04 '태그는 화면에서 숨김', 자동 태그는 비슷한 파일 고르기에만 씀)
// - '연관된 파일 모두 보기' 팝업 (화면 이동 없이 팝업으로 확인)
import { api } from '../api.js';
import { el, clear, guarded, toast } from '../ui.js';
import { openPopup } from '../shell.js';
import { attachDeskFile } from '../aidock.js';
import { makeDeskFileDraggable, matchesAccept } from '../filedrag.js';
import { fileIcon } from '../fileicon.js';

const CHAT_ACCEPT = '.xlsx,.pdf,.hwp,.hwpx,.docx,.csv,.txt,.md,.html,.htm';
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
// F5(2026-12-08): 서버의 '오래된 문서' 기준(desk/fileorg.py folder_year·old_place)과 같게 — 폴더 이름 앞 연도가
// 올해 학년도-2 이하이거나 '오래된 문서'·'오래된 자료' 폴더. 예전엔 '폴더 중 최근 2개 연도'라 검색·추천과 어긋났음.
const YEAR_PREFIX = /^\s*(20\d\d)(?!\d)/;
const OLD_DIR = /^오래된\s*(문서|자료)/;
const OLD_AFTER = 2;

export function folderYear(name) {
    const m = YEAR_PREFIX.exec(String(name || ''));
    return m ? Number(m[1]) : null;
}

export function schoolYear(d = new Date()) {
    return d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1;   // 3월 시작
}

export function isOldFolder(name, thisYear = schoolYear()) {
    if (OLD_DIR.test(String(name || ''))) return true;
    const y = folderYear(name);
    return y !== null && y <= thisYear - OLD_AFTER;
}

// 오래되지 않은 폴더(올해·작년 학년도, 연도 없는 폴더)는 맨 위에, 오래된 문서는 '📦 오래된 폴더' 안에 새 연도부터
export function groupFolders(folders, thisYear = schoolYear()) {
    const list = Array.isArray(folders) ? folders : [];
    const top = [];
    const archived = [];
    for (const n of list) (isOldFolder(n.name, thisYear) ? archived : top).push(n);
    if (!archived.length) return { top: list, archived: [] };
    archived.sort((a, b) => (folderYear(b.name) ?? 0) - (folderYear(a.name) ?? 0) || a.name.localeCompare(b.name, 'ko'));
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
export function openRelatedPopup({ path, name, canOpen, dateText, openInApp, openFile, onLocate }) {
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
                                    fileIcon(f.ext || f.name),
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
                                el('button.btn.small', { type: 'button', onclick: () => { tab.close(); onLocate(f); } }, '요약 보기'))),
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

// 오른쪽 고른 파일 카드 (0.6.136): 이름·단추 · ✨ 요약 · 관련 파일(크게, 폴더·날짜 함께).
// 본문 앞부분은 요약과 겹쳐 접어 둠 (요약이 없거나 못 읽은 파일이면 펼쳐서). 관련 파일을 누르면 이 카드에 그 파일이 뜨고 [‹ 앞 파일]로 돌아감
export function createPreviewPane({ getCanOpen, isEditable, dateText, sizeText, openInApp, openFile, openNative, onJump, onLocate, cache }) {
    const box = el('aside.fx-preview', { 'aria-label': '고른 파일' });
    let curPath = null;
    let curFile = null;
    let reqId = 0;
    const back = [];   // 관련 파일로 건너오기 전 파일들

    const empty = (msg = '왼쪽 목록에서 파일을 누르면 요약과 관련 파일이 여기에 보입니다.') => {
        curPath = null; curFile = null; back.length = 0;
        clear(box, el('div.fx-pv-empty', msg));
    };

    const show = async (f, { force = false, keepBack = false, goingBack = false } = {}) => {
        if (!f || !f.path) return empty();
        if (keepBack && curFile && curFile.path !== f.path) back.push(curFile);
        else if (!keepBack && !goingBack) back.length = 0;
        curPath = f.path;
        curFile = f;
        const mine = ++reqId;
        const canOpen = !!getCanOpen();
        const editable = isEditable(f.path);
        const backBtn = () => back.length > 0 && el('button.btn.small.fx-pv-back', { type: 'button', title: '앞에 보던 파일로',
            onclick: () => show(back.pop(), { goingBack: true }) }, '‹ 앞 파일');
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
            const noSummary = !sumFull && !sumLine;
            clear(box,
                el('div.fx-pv-head',
                    fileIcon(d.ext || f.ext || f.name, 'lg'),
                    el('div.fx-pv-titlebox',
                        el('div.fx-pv-title', d.name || f.name),
                        meta && el('div.fx-pv-meta', meta)),
                    backBtn()),
                el('div.fx-pv-acts',
                    el('button.btn.small.primary', { type: 'button', title: editable ? '문서 작성의 한글 편집기로 열어 바로 고칩니다' : '앱 안에서 봅니다', onclick: openInApp(f) },
                        editable ? '✎ 열기 (문서 작성)' : '열기'),
                    matchesAccept(f.name || f.path, CHAT_ACCEPT) && el('button.btn.small', {
                        type: 'button', title: '오른쪽 AI 채팅창에 바로 첨부 (파일을 끌어다 놓아도 됩니다)',
                        onclick: () => attachDeskFile({ path: f.path, name: d.name || f.name }),
                    }, '📎 AI 첨부'),
                    /\.(hwpx?|docx|pdf|txt|md)$/i.test(f.path) && el('button.btn.small', { type: 'button', title: '이 파일의 짜임(제목·항목 순서)을 본떠 AI 가 새 한글 문서를 써 줘요',
                        onclick: guarded(async () => (await import('../docmake.js')).makeDocLikeFile(f)) }, '📝 이 파일처럼 새로'),
                    canOpen && el('button.btn.small', { type: 'button', onclick: openNative(f) }, '원래 프로그램'),
                    canOpen && el('button.btn.small', { type: 'button', onclick: openFile(f.path, true) }, '폴더에서 보기')),
                el('div.fx-pv-card',
                    el('div.fx-pv-h', '✨ 요약'),
                    sumFull ? el('pre.fx-pv-sum', sumFull)
                        : sumLine ? el('div.fx-pv-sum', sumLine)
                        : el('p.small.muted', d.error ? '내용을 읽지 못한 파일입니다 (그림 PDF 등).' : '아직 AI 요약이 없습니다. [📂 폴더에서 찾기] 왼쪽 아래 [다시 읽기]에서 AI 요약을 켜면 만들어집니다.')),
                el('div.fx-pv-card.fx-pv-relcard',
                    el('div.fx-pv-hrow',
                        el('div.fx-pv-h', '🔗 관련 파일'),
                        rel.length > 0 && el('button.fx-link.small', { type: 'button', onclick: () => openRelatedPopup({
                            path: f.path, name: d.name || f.name, canOpen, dateText, openInApp, openFile, onLocate: r => onJump(r),
                        }) }, '모두 보기 ›')),
                    rel.length ? el('div.fx-pv-rel', rel.slice(0, 6).map(r => makeDeskFileDraggable(el('button.fx-pv-relitem', {
                        type: 'button',
                        title: r.shared?.length ? `${r.path}\n공통: ${r.shared.slice(0, 4).join(' · ')}\n누르면 이 칸에 요약, 두 번 누르면 원래 프로그램` : `${r.path}\n누르면 이 칸에 요약, 두 번 누르면 원래 프로그램`,
                        onclick: () => onJump(r),
                        ondblclick: openNative(r) },
                        fileIcon(r.ext || r.name),
                        el('span.fx-pv-relbox',
                            el('span.fx-pv-relname', r.name),
                            el('span.fx-pv-relsub',
                                r.dir ? `📁 ${r.dir.replace(/\//g, ' › ')}` : '업무 폴더 맨 위',
                                r.past_same_work && el('span.fx-past', '작년'))),
                        el('span.fx-pv-reldate', dateText(r.mtime))), { path: r.path, name: r.name, ext: r.ext })))
                        : el('p.small.muted', '관련 파일이 아직 없습니다')),
                (bodyPreview || d.error) && el(`details.fx-pv-card.fx-pv-bodycard`, { open: noSummary },
                    el('summary.fx-pv-h', '본문 앞부분', el('span.muted', noSummary ? '' : ' (요약과 겹쳐 접어 둠 · 누르면 펼침)')),
                    bodyPreview ? el('pre.fx-pv-body', bodyPreview)
                        : el('p.small.muted', `읽기 실패: ${d.error}`)),
                el('div.fx-pv-foot',
                    el('button.fx-link.small', { type: 'button', title: '폴더 팝업에서 이 파일이 있는 폴더 열기', onclick: () => onLocate(f) }, '📂 이 파일이 있는 폴더 열기'))
            );
        };

        if (!force && cache.has(f.path)) {
            renderContent(cache.get(f.path));
            return;
        }
        clear(box,
            el('div.fx-pv-head',
                fileIcon(f.ext || f.name, 'lg'),
                el('div.fx-pv-titlebox', el('div.fx-pv-title', f.name)),
                backBtn()),
            el('p.small.muted', { style: 'padding: 12px' }, '불러오는 중…'));
        try {
            const d = await api.get(`/api/filetags/file?path=${encodeURIComponent(f.path)}`);
            cache.set(f.path, d);
            renderContent(d);
        } catch (e) {
            if (mine === reqId) clear(box, backBtn(), el('p.small.muted', { style: 'padding: 12px' }, e.message || '파일 정보를 불러오지 못했습니다.'));
        }
    };

    empty();
    return { el: box, show, empty, current: () => curPath };
}
