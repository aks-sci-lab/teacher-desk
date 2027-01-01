// 🔍 검색 (0.6.20 → 0.6.80 전체 폭 → 0.6.95 위쪽 검색창 바로 입력 + 이동 가능한 결과 팝업):
// 위쪽 '찾기'를 누르거나 Ctrl+K 를 누르면 현재 화면을 바꾸지 않고 검색창에 커서만 들어가고,
// 검색어를 입력하면 결과가 끌어서 옮길 수 있는 팝업으로 뜹니다.
import { api } from '../api.js';
import { el, clear, guarded, debounce, dayLabel, catBadge, srcBadge, eventLine, toast, makeDraggable, whenLabel, todayIso } from '../ui.js';
import { icon } from '../icons.js';
import { registerView, openTab } from '../shell.js';
import { store } from '../store.js';
import { anchorAt } from '../popover.js';
import { openItem } from './inbox.js';
import { openPass } from './passes.js';
import { openCalendarAt } from './calendar.js';
import { openDocuments } from './documents.js';
import { openFolderWin, openSettings } from '../lazyviews.js';   // 업무 폴더 창은 처음 열 때 받음 (12-11)
import { openDocument } from './fileview.js';
import { showTodo } from './today-todofind.js';
import { openDock } from '../aidock.js';
import { fileRow } from '../filerow.js';   // 업무 폴더 파일 한 줄 (이름 우선, 단추는 올릴 때 — 모든 파일 목록이 같은 부품, 12-09)
import { findActions, actionList, starterActions, peopleActions } from './search-actions.js';   // 맨 위 '할 수 있는 일'·설정 (12-08 사용성 점검 ①)
import { moveSel, openSel } from './search-keys.js';

let query = '';
let kind = 'all';
let aiBox = null;      // AI 답 (같은 검색어 동안 유지)
let aiCard = null;
let aiFor = '';
let allFor = '';       // [더 보기] 를 누른 검색어 (그 말로는 30건 넘게도 받음)
let searchCtrl = null;   // 0.6.99 진행 중인 찾기 요청 (새로 찾으면 취소)

// ⋯ [숨기기]한 받은 자료는 찾기에 안 나옴. 12-11 선생님 '숨긴 것 다시 보기는 필요 없는 기능' → 찾기의 '숨긴 것' 칸은 없앰
// (숨기기는 알림 [되돌리기]로 되돌리고, 받은 자료 창 걸러 보기 '숨긴 것' 한 곳에만 남김)
const KINDS = [['all', '전체'], ['items', '받은 자료'], ['events', '일정'], ['todos', '할 일'], ['passes', '조퇴·외출'], ['students', '학생'], ['files', '파일']];

// 걸러 보기 고르기 (열려 있는 칩 줄 모두). 찾기를 새로 열면 '전체' 로: 전에는 한 번 고른 칩이 남아 다음 찾기가 0건이었음
function setKind(k) {
    kind = k;
    for (const b of document.querySelectorAll('.sr-kinds .chip')) b.classList.toggle('on', b.dataset.k === k);
}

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

// 학생 줄: 학사 첫 화면의 자리를 눌렀을 때와 같은 학생 작은 창을 그 줄 자리에 (12-28 업무 잇기 가6. 전에는 명단 전체가 열렸음)
const openStudentHere = (st, row, nav) => {
    const at = anchorAt(row);   // 찾기 결과가 닫히기 전에 자리를 재 둠
    nav(guarded(async () => (await import('./classhome.js')).openStudentCard(st.number, st.name, at)))();
};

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
        if (!q) {
            setChipCounts(null);
            results.className = 'sr-results sr-cols-1';
            if (popup) return clear(results, group('할 수 있는 일', '', actionList(starterActions(), nav)),
                el('p.small.muted', '쪽지·공문·일정·학생·파일 이름을 치면 바로 찾아요. ‘텔레그램’ 같은 설정 이름도 돼요.'));
            return clear(results, el('div.empty',
                '받은 쪽지·공문(제목·내용·요약·문서번호), 일정, 내 할 일과 메모, 조퇴·외출 기록, 학생 명단, 업무 폴더 파일(색인한 것)에서 찾습니다. 띄어 쓰면 모든 낱말이 들어간 것만 보여 줍니다. '
                + '‘조퇴증 쓰기’·‘텔레그램’처럼 할 일이나 설정 이름을 쳐도 맨 위에서 바로 열 수 있어요.'));
        }
        const words = q.split(/\s+/).filter(Boolean);
        const want = k => kind === 'all' || kind === k;
        // 0.6.99 새로 찾으면 앞 찾기 요청은 취소 (느린 옛 답이 늦게 와서 새 결과를 덮지 않게)
        if (searchCtrl) searchCtrl.abort();
        const ctrl = searchCtrl = new AbortController();
        let r, files, outs;
        try {
            [r, { files = [], outputs: outs = [] }] = await Promise.all([
                api.get(`/api/search?q=${encodeURIComponent(q)}${allFor === q ? '&all=1' : ''}`, { signal: ctrl.signal }),
                api.get(`/api/folderdoc/search?q=${encodeURIComponent(q)}`, { signal: ctrl.signal }).catch(e => {
                    if (e && e.name === 'AbortError') throw e;
                    return {};
                }),
            ]);
        } catch (e) {
            if (e && e.name === 'AbortError') return;
            throw e;
        } finally {
            if (searchCtrl === ctrl) searchCtrl = null;
        }
        if (ctrl.signal.aborted || query.trim() !== q) return;   // 그사이 더 쳤으면 버림

        const n = k => r.totals?.[k] ?? (r[k] || []).length;   // 끊겨 왔으면 전체 수
        const more = k => n(k) > r[k].length && (allFor === q
            ? el('p.small.muted.sr-more', `${r[k].length}건까지 보였어요. 낱말을 더 쓰면 좁혀집니다.`)
            : el('button.btn.small.sr-more', { type: 'button', onclick: () => { allFor = q; runNow(); } }, `나머지 ${n(k) - r[k].length}건 더 보기`));
        const counts = {
            items: n('items'),
            events: n('events'),
            todos: n('todos'),
            passes: n('passes'),
            students: n('students'),
            files: files.length + outs.length,
        };
        counts.all = counts.items + counts.events + counts.todos + counts.passes + counts.students + counts.files;
        setChipCounts(counts);

        const acts = kind === 'all' ? [...peopleActions(r.people), ...await findActions(q)] : [];
        if (query.trim() !== q) return;   // 설정 목록을 받는 사이 더 쳤으면 버림
        const thisYear = todayIso().slice(0, 4);
        const groups = [
            acts.length > 0 && el('div.sr-acts-group', group('할 수 있는 일', acts.length, actionList(acts, nav))),
            want('items') && r.items.length > 0 && group('받은 자료', n('items'), [
                el('ul.list.sr-list', r.items.map(it => {
                    const sum = itemSummaryLine(it.summary);
                    return el('li.sr-row', { onclick: nav(() => openItem(it.id)) },
                        el('div.sr-row-top',
                            el('span.ttl', hl(it.title, words)),
                            el('span.sr-date', whenLabel((it.received_at || '').slice(0, 16)))),
                        el('div.sr-row-meta', srcBadge(it.source), it.sender && el('b.sr-who', it.sender), catBadge(it.category),
                            sum && el('span.sr-row-sum', hl(sum, words))));
                })), more('items')]),
            want('files') && files.length > 0 && group('업무 폴더 파일', files.length,
                el('ul.list.sr-list', files.map(f => {
                    const { name, dir } = splitPath(f.path);
                    return fileRow(f, { name, dir, words, hl, open: nav(() => openSearchFile(f)), nav });
                })),
                el('div.sr-group-links',
                    el('button.fx-link.small', { type: 'button', onclick: nav(() => openFolderWin()) }, icon('files'), '업무 폴더 ›'),
                    el('button.fx-link.small', { type: 'button', onclick: nav(() => openDocuments()) }, '문서 작성 ›'))),
            want('files') && outs.length > 0 && group('만든 문서', outs.length,
                el('ul.list.sr-list', outs.map(o => el('li.sr-row', { title: `${o.name} — 눌러서 열기`, onclick: nav(guarded(async () => (await import('./hwpstart.js')).openOutput(o.name))) },
                    el('div.sr-row-top', el('span.ttl', hl(o.name, words)), el('span.sr-date', whenLabel(o.at.slice(0, 10)))))))),
            want('events') && r.events.length > 0 && group('일정', n('events'), el('div',
                r.events.map(e => el('div.sr-ev', e.date.slice(0, 4) !== thisYear && el('span.small.muted', `${e.date.slice(0, 4)}년`),
                    eventLine(e, nav(ev => (ev.item_id ? openItem(ev.item_id) : openCalendarAt(ev.date)))))), more('events'))),
            want('todos') && r.todos?.length > 0 && group('내 할 일', n('todos'), [el('ul.list.sr-list', r.todos.map(t => el('li.sr-row', { onclick: nav(() => showTodo(t)) },
                el('div.sr-row-top', el('span.ttl', hl(t.text, words)), el('span.sr-date', t.done ? '끝냄' : t.date ? dayLabel(t.date) : '')),
                t.note && el('div.sr-row-sum', hl(t.note, words))))), more('todos')]),
            want('passes') && r.passes.length > 0 && group('조퇴·외출', n('passes'), [el('ul.list.sr-list', r.passes.map(p => el('li.sr-row', { onclick: nav(() => openPass(p)) },
                el('div.sr-row-top', el('span.ttl', hl(`${p.student_name} ${p.kind === 'out' ? '외출' : '조퇴'}`, words)), el('span.sr-date', dayLabel(p.date))),
                p.reason && el('div.sr-row-sum', hl(p.reason, words))))), more('passes')]),
            want('students') && r.students.length > 0 && group('학생', r.students.length, el('ul.list.sr-list', r.students.map(st => el('li.sr-row', { title: '오늘 출결·증·상담 기록을 여는 작은 창', onclick: e => openStudentHere(st, e.currentTarget, nav) },
                el('div.sr-row-top', el('span.ttl', hl(`${st.number}번 ${st.name}`, words))))))),
        ].filter(Boolean);

        const cols = groups.length - (acts.length > 0 ? 1 : 0);   // 칸 나누기는 자료 묶음 수로 (할 수 있는 일은 늘 맨 위 한 줄)
        results.className = popup
            ? `sr-results ${cols <= 1 ? 'sr-cols-1' : 'sr-cols-2'}`
            : `sr-results ${cols <= 1 ? 'sr-cols-1' : cols === 2 ? 'sr-cols-2' : 'sr-cols-many'}`;
        clear(results, groups.length ? groups : el('div.empty', '찾은 것이 없습니다. 낱말을 줄여 보세요.', store.settings?.ai_enabled ? ' [AI 로 찾기]를 눌러도 됩니다.'
            : el('button.fx-link.small', { type: 'button', onclick: nav(() => openSettings('ai')) }, 'AI 를 켜면 뜻으로도 찾아요 ›')));
    });
    const run = debounce(runNow, 220);
    return { chips, aiBtn, aiCard: localAiCard, results, run, runNow };
}

function renderSearch(pane, tab) {
    const panel = buildSearchPanel();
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
        el('div.sr-top.page-head',
            el('div.sr-title', el('h1', '찾기'), el('span.sr-kbd', 'Ctrl+K')),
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
    document.documentElement.classList.remove('finding');
}

// 결과는 글 쓰는 칸 바로 아래에 (전에는 칸은 왼쪽 위, 결과는 오른쪽 위라 눈이 화면을 가로질렀음, 12-25)
// html.finding: 접힌 메뉴에서도 결과가 떠 있는 동안 찾기 칸이 펼친 채 남음 (leftmenu.css)
function placeUnderFind(pop) {
    document.documentElement.classList.add('finding');
    const r = document.getElementById('find').getBoundingClientRect();
    pop.style.setProperty('--find-x', `${Math.round(r.left)}px`);
    pop.style.setProperty('--find-y', `${Math.round(r.bottom)}px`);
}
const quickMoved = () => !!quickPop?.style.transform;   // 끌어 옮긴 창은 옆에 두고 보려는 것 → 다른 곳을 눌러도 남김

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
    quickPop.addEventListener('pointerdown', () => quickPop.classList.remove('behind'), true);   // 쪽지 창 뒤로 갔던 것을 누르면 다시 앞 (messenger.js toFront)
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
let keepKind = false;
export function searchItems() {
    closeQuickSearch();
    keepKind = true;   // 여는 동안만: 새로 열 때 '전체' 로 돌리지 않게
    setKind('items');
    focusQuickSearch();
    keepKind = false;
    toast('찾을 낱말을 쓰면 지난 쪽지·공문(받은 자료)에서 찾아요', 'info', 4000);
}

export function initQuickSearch() {
    const inp = document.getElementById('find-input');
    if (!inp || inp.dataset.wired) return;
    inp.dataset.wired = '1';
    const showAndSearch = immediate => {
        const q = inp.value.trim();
        query = inp.value;
        const pop = ensureQuickPopup();
        pop.classList.remove('behind');
        if (pop.hidden) {
            if (!keepKind) setKind('all');
            pop.hidden = false;
            quickDrag?.reset();
            placeUnderFind(pop);
        }
        if (quickTitle) quickTitle.textContent = q ? `“${q}”` : '';
        pop.classList.toggle('starting', !q);   // 아직 안 쳤으면 '할 수 있는 일' 만 (걸러 보기·AI 단추는 숨김)
        quickPanel.aiBtn.disabled = !store.settings?.ai_enabled;
        if (immediate) quickPanel.runNow();
        else quickPanel.run();
    };
    inp.addEventListener('input', () => showAndSearch(!inp.value.trim()));
    inp.addEventListener('focus', () => { if (!quickPop || quickPop.hidden) showAndSearch(true); });   // 열자마자 '할 수 있는 일' (쓰던 낱말이 있으면 그 결과)
    document.addEventListener('pointerdown', e => {   // 다른 곳을 누르면 접음. 친 낱말은 남아서 다시 누르면 이어 봄
        if (!quickPop || quickPop.hidden || quickPop.contains(e.target)
            || e.target.closest?.('#find, #toasts, .ctx-menu, .pop-card, .modal-back')) return;
        if (quickMoved()) document.documentElement.classList.remove('finding');
        else closeQuickSearch();
    }, true);
    window.addEventListener('resize', () => { if (quickPop && !quickPop.hidden && !quickMoved()) placeUnderFind(quickPop); });
    inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            if (!openSel(quickPop) && inp.value.trim()) showAndSearch(true);
        } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.isComposing && quickPop && !quickPop.hidden) {
            e.preventDefault();
            moveSel(quickPop, e.key === 'ArrowDown' ? 1 : -1);
        } else if (e.key === 'Escape') {
            e.preventDefault();   // 한 번에 결과도 칸도 접힘. 친 낱말은 남겨 두어 다시 열면 이어 봄 (12-25)
            closeQuickSearch();
            inp.blur();
        }
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && quickPop && !quickPop.hidden && !document.querySelector('.modal-back')) {
            closeQuickSearch();
        }
    });
}

export function openSearch() {
    const tab = openTab({ id: 'search', title: '찾기', menu: true, wide: true, render: renderSearch });
    tab.focusInput?.();
}

registerView({ id: 'search', icon: '찾기', label: '찾기', noSide: true, renderSide() {}, open: () => { setKind('all'); openSearch(); } });
