// 🔍 검색 (0.6.20 → 0.6.80 전체 폭 → 0.6.95 위쪽 검색창 바로 입력 + 이동 가능한 결과 팝업):
// 위쪽 '찾기'를 누르거나 Ctrl+K 를 누르면 현재 화면을 바꾸지 않고 검색창에 커서만 들어가고,
// 검색어를 입력하면 결과가 끌어서 옮길 수 있는 팝업으로 뜹니다.
import { api } from '../api.js';
import { el, clear, guarded, debounce, dayLabel, catBadge, srcBadge, eventLine, toast, makeDraggable, whenLabel } from '../ui.js';
import { icon } from '../icons.js';
import { registerView, openTab } from '../shell.js';
import { store } from '../store.js';
import { openItem } from './inbox.js';
import { openPass, openRoster } from './passes.js';
import { openCalendar } from './calendar.js';
import { openDocuments } from './documents.js';
import { openFolderWin } from './files.js';
import { openDocument } from './fileview.js';
import { openDock } from '../aidock.js';
import { fileRow } from '../filerow.js';   // 업무 폴더 파일 한 줄 (이름 우선, 단추는 올릴 때 — 모든 파일 목록이 같은 부품, 12-09)
import { findActions, actionList } from './search-actions.js';   // 맨 위 '할 수 있는 일'·설정 (12-08 사용성 점검 ①)

let query = '';
let kind = 'all';
let aiBox = null;      // AI 답 (같은 검색어 동안 유지)
let aiCard = null;
let aiFor = '';
let searchCtrl = null;   // 0.6.99 진행 중인 찾기 요청 (새로 찾으면 취소)

// '숨긴 것' (12-09 흐름 검토 규칙 2·타): ⋯ [숨기기](예전 '보관')한 받은 자료는 다른 칸에 안 나오고 여기서만 보임
const KINDS = [['all', '전체'], ['items', '받은 자료'], ['events', '일정'], ['passes', '조퇴·외출'], ['students', '학생'], ['files', '폴더 파일'], ['hidden', '숨긴 것']];

// 찾은 낱말을 노란 칠로 (글자 그대로 넣고 칠만 더함)
function hl(text, words) {
    const s = String(text ?? '');
    if (!words.length || !s) return s;
    const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
    const out = [];
    let last = 0;
    s.replace(re, (m, _g, i) => { out.push(s.slice(last, i), el('mark', m)); last = i + m.length; return m; });
    out.push(s.slice(last));
    return out.filter(x => x !== '');
}

function splitPath(p) {
    const norm = String(p || '').replace(/\\/g, '/');
    const i = norm.lastIndexOf('/');
    const name = i >= 0 ? norm.slice(i + 1) : norm;
    const dir = i > 0 ? norm.slice(0, i) : '';
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot).toLowerCase() : '';
    return { name, dir, ext };
}

function itemSummaryLine(text) {
    let s = String(text || '').trim();
    if (!s) return '';
    // AI 를 끈 요약은 ["첫 줄", "둘째 줄"] 목록 글로 저장됨 → 괄호·따옴표 없이 줄만 (12-08 가상 교사 점검 고-2)
    if (s.startsWith('[')) {
        try { const a = JSON.parse(s); if (Array.isArray(a)) s = a.map(x => String(x ?? '').trim()).filter(Boolean).join('\n'); } catch { /* 글 그대로 */ }
    }
    const first = s.split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
    return first.replace(/^(한\s*줄\s*요약|요약)\s*[:：]\s*/i, '').slice(0, 140);
}

// 숨긴 자료 한 줄: 누르면 열기, [다시 보이기]는 숨기기를 풂 (읽음으로 돌아감)
function hiddenRow(it, words, nav, after) {
    const show = guarded(async e => {
        e.stopPropagation();
        await api.patch(`/api/items/${it.id}`, { status: 'read' });
        toast('다시 보이게 했어요', 'ok', 2500);
        after();
    });
    return el('li.sr-row', { onclick: nav(() => openItem(it.id)) },
        el('div.sr-row-top',
            el('span.ttl', hl(it.title, words)),
            el('span.sr-date', whenLabel((it.received_at || '').slice(0, 10))),
            el('button.btn.small', { type: 'button', title: '숨기기를 풀어 받은 자료로 다시 보이게', onclick: show }, '다시 보이기')),
        el('div.sr-row-meta', srcBadge(it.source), catBadge(it.category)));
}

function group(title, n, body, extra = null) {
    return el('section.card.sr-group',
        el('h3', el('span', title), el('span.count', n), extra ? el('span.sr-group-act', extra) : null),
        body);
}

// 0.6.136 찾은 파일도 떠 있는 문서 창으로 (파일 화면 [열기]와 같게)
function openSearchFile(f) {
    const { name, ext } = splitPath(f.path);
    openDocument({ path: f.path, name, ext });
}

async function runAi(box, card) {
    const q = query.trim();
    if (!q) return toast('찾을 내용을 먼저 쓰세요', 'info');
    aiFor = q;
    card.hidden = false;
    clear(box, el('p.sr-ai-busy', el('span.spin'), ' 업무자료 AI 가 자료를 찾아 읽는 중… (1~2분)'));
    try {
        const r = await api.post('/api/ai/search', { q });
        if (aiFor !== q) return;
        clear(box,
            el('div.sr-ai-text', r.text),
            r.items.length > 0 && el('ul.list.compact', r.items.map(it => el('li', { onclick: () => openItem(it.id) },
                el('span.ttl', `[${it.n}] ${it.title}`), el('span.meta', srcBadge(it.source))))));
    } catch (e) {
        clear(box, el('p.err', e.message));
    }
}

// 검색 필터 칩 · AI 로 찾기 카드 · 결과 그리드를 공용으로 구성 (전체 화면·팝업 공통)
function buildSearchPanel({ onNavigate = null, popup = false } = {}) {
    const nav = fn => (...a) => { onNavigate?.(); return fn(...a); };
    const results = el('div.sr-results');
    const chipMap = new Map();
    const chips = el('div.sr-kinds', { role: 'group', 'aria-label': '찾을 곳' }, KINDS.map(([k, label]) => {
        const cnt = el('span.sr-chip-cnt');
        const btn = el('button', {
            type: 'button',
            className: `chip${kind === k ? ' on' : ''}`,
            onclick: () => {
                kind = k;
                for (const b of chips.children) b.classList.toggle('on', b.dataset.k === k);
                run();
            },
            dataset: { k },
        }, label, cnt);
        chipMap.set(k, { btn, cnt });
        return btn;
    }));
    const setChipCounts = counts => {
        for (const [k, { btn, cnt }] of chipMap) {
            const n = counts ? (counts[k] ?? 0) : null;
            cnt.textContent = n !== null && n > 0 ? ` ${n}` : '';
            btn.classList.toggle('dim', n === 0 && k !== 'all' && kind !== k);
        }
    };

    const localAiBox = popup ? el('div') : (aiBox || (aiBox = el('div')));
    const aiOn = !!store.settings?.ai_enabled;
    const localAiCard = el('section.card.sr-ai', { hidden: popup || !aiFor || aiFor !== query.trim() },
        el('div.row',
            el('b', icon('spark'), ' AI 로 찾기 결과'),
            el('span.small.muted', 'AI 가 받은 자료를 읽고 답합니다 (학생 이름은 가림)'),
            el('span.spacer'),
            el('button.btn.small', { type: 'button', onclick: () => { aiFor = ''; clear(localAiBox); localAiCard.hidden = true; } }, '닫기')),
        localAiBox);
    if (!popup) aiCard = localAiCard;

    const aiBtn = el('button.btn.primary.sr-ai-btn', {
        type: 'button',
        disabled: !aiOn,
        title: aiOn ? 'AI 가 받은 자료를 읽고 답합니다 (학생 이름은 가려서 보냄)' : 'AI 가 꺼져 있습니다 (설정 → AI 에서 켜기)',
        onclick: () => runAi(localAiBox, localAiCard),
    }, icon('spark'), ' AI 로 찾기');

    const runNow = guarded(async () => {
        const q = query.trim();
        if (aiFor && aiFor !== q) { aiFor = ''; clear(localAiBox); localAiCard.hidden = true; }
        if (!q && kind === 'hidden') {   // 낱말 없이 '숨긴 것'을 누르면 최근에 숨긴 자료부터
            const rows = await api.get('/api/items?status=archived');
            if (query.trim() || kind !== 'hidden') return;
            setChipCounts({ hidden: rows.length });
            results.className = 'sr-results sr-cols-1';
            return clear(results, rows.length
                ? group('숨긴 것', rows.length, el('ul.list.sr-list', rows.slice(0, 60).map(it => hiddenRow(it, [], nav, runNow))))
                : el('div.empty', '숨긴 자료가 없어요. 받은 자료 창 ⋯ 의 [숨기기]로 숨긴 것이 여기에 모여요.'));
        }
        if (!q) {
            setChipCounts(null);
            results.className = 'sr-results sr-cols-1';
            return clear(results, el('div.empty',
                '받은 쪽지·공문(제목·내용·요약·문서번호), 일정, 조퇴·외출 기록, 학생 명단, 업무 폴더 파일(색인한 것)에서 찾습니다. 띄어 쓰면 모든 낱말이 들어간 것만 보여 줍니다. '
                + '‘조퇴증 쓰기’·‘텔레그램’처럼 할 일이나 설정 이름을 쳐도 맨 위에서 바로 열 수 있어요.'));
        }
        const words = q.split(/\s+/).filter(Boolean);
        const want = k => kind === 'all' || kind === k;
        // 0.6.99 새로 찾으면 앞 찾기 요청은 취소 (느린 옛 답이 늦게 와서 새 결과를 덮지 않게)
        if (searchCtrl) searchCtrl.abort();
        const ctrl = searchCtrl = new AbortController();
        let r, files;
        try {
            [r, files] = await Promise.all([
                api.get(`/api/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }),
                api.get(`/api/folderdoc/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).then(x => x.files || [], e => {
                    if (e && e.name === 'AbortError') throw e;
                    return [];
                }),
            ]);
        } catch (e) {
            if (e && e.name === 'AbortError') return;
            throw e;
        } finally {
            if (searchCtrl === ctrl) searchCtrl = null;
        }
        if (ctrl.signal.aborted || query.trim() !== q) return;   // 그사이 더 쳤으면 버림

        const counts = {
            items: r.items.length,
            events: r.events.length,
            passes: r.passes.length,
            students: r.students.length,
            files: files.length,
            hidden: (r.hidden || []).length,
        };
        counts.all = counts.items + counts.events + counts.passes + counts.students + counts.files;   // 숨긴 것은 '전체'에 넣지 않음
        setChipCounts(counts);

        const acts = kind === 'all' ? findActions(q) : [];
        const groups = [
            acts.length > 0 && el('div.sr-acts-group', group('할 수 있는 일', acts.length, actionList(acts, nav))),
            want('items') && r.items.length > 0 && group('받은 자료', r.items.length,
                el('ul.list.sr-list', r.items.map(it => {
                    const sum = itemSummaryLine(it.summary);
                    return el('li.sr-row', { onclick: nav(() => openItem(it.id)) },
                        el('div.sr-row-top',
                            el('span.ttl', hl(it.title, words)),
                            el('span.sr-date', whenLabel((it.received_at || '').slice(0, 10)))),
                        el('div.sr-row-meta', srcBadge(it.source), catBadge(it.category),
                            sum && el('span.sr-row-sum', hl(sum, words))));
                }))),
            want('files') && files.length > 0 && group('업무 폴더 파일', files.length,
                el('ul.list.sr-list', files.map(f => {
                    const { name, dir } = splitPath(f.path);
                    return fileRow(f, { name, dir, words, hl, open: nav(() => openSearchFile(f)), nav });
                })),
                el('div.sr-group-links',
                    el('button.fx-link.small', { type: 'button', onclick: nav(() => openFolderWin()) }, '📂 업무 폴더 ›'),
                    el('button.fx-link.small', { type: 'button', onclick: nav(() => openDocuments()) }, '문서 작성 ›'))),
            want('events') && r.events.length > 0 && group('일정', r.events.length, el('div',
                r.events.map(e => eventLine(e, nav(ev => (ev.item_id ? openItem(ev.item_id) : openCalendar())))))),
            want('passes') && r.passes.length > 0 && group('조퇴·외출', r.passes.length, el('ul.list.sr-list', r.passes.map(p => el('li.sr-row', { onclick: nav(() => openPass(p)) },
                el('div.sr-row-top', el('span.ttl', hl(`${p.student_name} ${p.kind === 'out' ? '외출' : '조퇴'}`, words)), el('span.sr-date', dayLabel(p.date))),
                p.reason && el('div.sr-row-sum', hl(p.reason, words)))))),
            kind === 'hidden' && (r.hidden || []).length > 0 && group('숨긴 것', r.hidden.length,
                el('ul.list.sr-list', r.hidden.map(it => hiddenRow(it, words, nav, runNow)))),
            want('students') && r.students.length > 0 && group('학생', r.students.length, el('ul.list.sr-list', r.students.map(st => el('li.sr-row', { onclick: nav(openRoster) },
                el('div.sr-row-top', el('span.ttl', hl(`${st.number}번 ${st.name}`, words))))))),
        ].filter(Boolean);

        const n = groups.length - (acts.length > 0 ? 1 : 0);   // 칸 나누기는 자료 묶음 수로 (할 수 있는 일은 늘 맨 위 한 줄)
        results.className = popup
            ? `sr-results ${n <= 1 ? 'sr-cols-1' : 'sr-cols-2'}`
            : `sr-results ${n <= 1 ? 'sr-cols-1' : n === 2 ? 'sr-cols-2' : 'sr-cols-many'}`;
        clear(results, groups.length ? groups : el('div.empty', '찾은 것이 없습니다. 낱말을 줄이거나 [AI 로 찾기]를 눌러 보세요.'));
    });
    const run = debounce(runNow, 220);
    return { chips, aiBtn, aiCard: localAiCard, results, run, runNow };
}

let fullPanel = null;   // 전체 화면 찾기 탭의 칸 (이미 열려 있으면 '숨긴 것'으로 바꿔 다시 찾기)

function renderSearch(pane, tab) {
    const panel = fullPanel = buildSearchPanel();
    const input = el('input.sr-input', {
        type: 'search', value: query,
        placeholder: '찾을 낱말 (예: 나이스 학교 코드, 연말정산, 협의회, 학생 이름)',
        'aria-label': '검색어',
        oninput: e => {
            query = e.target.value;
            const top = document.getElementById('find-input');
            if (top && top.value !== query) top.value = query;
            panel.run();
        },
    });
    pane.append(
        el('div.sr-top',
            el('div.sr-title', el('h1', '검색'), el('span.small.muted', 'Ctrl+K')),
            el('div.sr-box', icon('search'), input),
            panel.aiBtn),
        el('div.sr-bar',
            panel.chips,
            el('span.small.muted.sr-ai-hint', '일반 질문은 오른쪽 ', el('a', { href: '#', onclick: e => { e.preventDefault(); openDock({ hover: false, focus: true }); } }, 'AI 채팅'), ' 창')),
        panel.aiCard,
        panel.results);
    panel.runNow();
    setTimeout(() => input.focus(), 0);
    tab.focusInput = () => { input.focus(); input.select(); };
}

// ---- 위쪽 '찾기' 인라인 입력 + 끌어서 옮길 수 있는 결과 팝업 (0.6.95) ----
let quickPop = null;
let quickDrag = null;
let quickPanel = null;
let quickTitle = null;

export function closeQuickSearch() {
    if (!quickPop) return;
    quickPop.hidden = true;
}

function ensureQuickPopup() {
    if (quickPop) return quickPop;
    quickPanel = buildSearchPanel({ popup: true, onNavigate: closeQuickSearch });
    quickTitle = el('span.sr-pop-q');
    const head = el('header.sr-pop-head',
        el('div.sr-pop-title', icon('search'), el('b', '검색 결과'), quickTitle),
        el('div.sr-pop-acts',
            quickPanel.aiBtn,
            el('button.btn.small', { type: 'button', title: '검색을 전체 화면 탭으로 열기', onclick: () => { closeQuickSearch(); openSearch(); } }, '전체 화면'),
            el('button.icon-btn', { type: 'button', title: '닫기 (Esc)', 'aria-label': '검색 결과 닫기', onclick: closeQuickSearch }, '✕')));
    quickPop = el('section.sr-pop', { role: 'dialog', 'aria-label': '검색 결과', hidden: true },
        head,
        el('div.sr-pop-bar',
            quickPanel.chips,
            el('span.small.muted.sr-ai-hint', el('a', { href: '#', onclick: e => { e.preventDefault(); closeQuickSearch(); openDock({ hover: false, focus: true }); } }, 'AI 채팅 ›'))),
        el('div.sr-pop-body', quickPanel.aiCard, quickPanel.results));
    quickDrag = makeDraggable(quickPop, head);
    document.body.append(quickPop);
    return quickPop;
}

export function focusQuickSearch() {
    const inp = document.getElementById('find-input');
    if (!inp) return openSearch();
    inp.focus();
    if (inp.value) inp.select();
}

// 브리핑 [전체 보기]·상태줄: 지난 쪽지·공문은 찾기의 '받은 자료'로 (수신함 화면 대신, 12-08)
export function searchItems() {
    kind = 'items';
    for (const b of document.querySelectorAll('.sr-kinds .chip')) b.classList.toggle('on', b.dataset.k === 'items');
    focusQuickSearch();
    toast('찾을 낱말을 쓰면 지난 쪽지·공문(받은 자료)에서 찾아요', 'info', 4000);
}

// 찾기 '할 수 있는 일'의 [숨긴 자료 보기]: 전체 화면 찾기를 '숨긴 것' 칩으로
export function searchHidden() {
    kind = 'hidden';
    closeQuickSearch();
    for (const b of document.querySelectorAll('.sr-kinds .chip')) b.classList.toggle('on', b.dataset.k === 'hidden');
    openSearch();
    fullPanel?.runNow();
}

export function initQuickSearch() {
    const inp = document.getElementById('find-input');
    if (!inp || inp.dataset.wired) return;
    inp.dataset.wired = '1';
    const showAndSearch = immediate => {
        const q = inp.value.trim();
        query = inp.value;
        if (!q) {
            closeQuickSearch();
            return;
        }
        const pop = ensureQuickPopup();
        if (pop.hidden) {
            pop.hidden = false;
            quickDrag?.reset();
        }
        if (quickTitle) quickTitle.textContent = `“${q}”`;
        quickPanel.aiBtn.disabled = !store.settings?.ai_enabled;
        if (immediate) quickPanel.runNow();
        else quickPanel.run();
    };
    inp.addEventListener('input', () => showAndSearch(false));
    inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            if (inp.value.trim()) showAndSearch(true);
        } else if (e.key === 'Escape') {
            if (quickPop && !quickPop.hidden) {
                e.preventDefault();
                closeQuickSearch();
            } else if (inp.value) {
                e.preventDefault();
                inp.value = '';
                query = '';
            } else {
                inp.blur();
            }
        }
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && quickPop && !quickPop.hidden && !document.querySelector('.modal-back')) {
            closeQuickSearch();
        }
    });
}

export function openSearch() {
    const tab = openTab({ id: 'search', title: '검색', menu: true, wide: true, render: renderSearch });
    tab.focusInput?.();
}

registerView({ id: 'search', icon: '찾기', label: '찾기', noSide: true, renderSide() {}, open: openSearch });
