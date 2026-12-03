// 🔍 검색 (0.6.20 → 0.6.80 전체 폭 개편): 위쪽 검색창 하나에서 받은 자료·일정·조퇴/외출·학생·업무 폴더 파일을 찾고,
// [AI 로 찾기] 를 누르면 업무자료 AI 가 자료를 읽고 답함 (텔레그램 'AI 검색'과 같은 길, 학생 이름 가림).
import { api } from '../api.js';
import { el, clear, guarded, debounce, dayLabel, catBadge, srcBadge, eventLine, toast } from '../ui.js';
import { icon } from '../icons.js';
import { registerView, openTab } from '../shell.js';
import { store } from '../store.js';
import { openItem } from './inbox.js';
import { openPass, openRoster } from './passes.js';
import { openCalendar } from './calendar.js';
import { openDocuments } from './documents.js';
import { openFiles } from './files.js';
import { openHwpEditor } from './hwpedit.js';
import { openFileView } from './fileview.js';
import { openDock } from '../aidock.js';

let query = '';
let kind = 'all';
let aiBox = null;      // AI 답 (같은 검색어 동안 유지)
let aiCard = null;
let aiFor = '';

const KINDS = [['all', '전체'], ['items', '받은 자료'], ['events', '일정'], ['passes', '조퇴·외출'], ['students', '학생'], ['files', '폴더 파일']];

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
    const s = String(text || '').trim();
    if (!s) return '';
    const first = s.split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
    return first.replace(/^(한\s*줄\s*요약|요약)\s*[:：]\s*/i, '').slice(0, 140);
}

function group(title, n, body, extra = null) {
    return el('section.card.sr-group',
        el('h3', el('span', title), el('span.count', n), extra ? el('span.sr-group-act', extra) : null),
        body);
}

function openSearchFile(f) {
    const { name, ext } = splitPath(f.path);
    if (/\.hwpx?$/i.test(f.path)) openHwpEditor({ path: f.path, name });
    else openFileView({ path: f.path, name, ext });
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

function renderSearch(pane, tab) {
    const results = el('div.sr-results');
    const input = el('input.sr-input', {
        type: 'search', value: query,
        placeholder: '찾을 낱말 (예: 나이스 학교 코드, 연말정산, 협의회, 학생 이름)',
        'aria-label': '검색어',
        oninput: e => { query = e.target.value; run(); },
    });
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

    if (!aiBox) aiBox = el('div');
    const aiOn = !!store.settings?.ai_enabled;
    aiCard = el('section.card.sr-ai', { hidden: !aiFor || aiFor !== query.trim() },
        el('div.row',
            el('b', icon('spark'), ' AI 로 찾기 결과'),
            el('span.small.muted', '업무자료 AI 가 받은 자료를 읽고 답합니다 (학생 이름은 가림)'),
            el('span.spacer'),
            el('button.btn.small', { type: 'button', onclick: () => { aiFor = ''; clear(aiBox); aiCard.hidden = true; } }, '닫기')),
        aiBox);

    const aiBtn = el('button.btn.primary.sr-ai-btn', {
        type: 'button',
        disabled: !aiOn,
        title: aiOn ? '업무자료 AI 가 받은 자료를 읽고 답합니다 (학생 이름은 가려서 보냄)' : 'AI 가 꺼져 있습니다 (설정 → AI 에서 켜기)',
        onclick: () => runAi(aiBox, aiCard),
    }, icon('spark'), ' AI 로 찾기');

    const run = debounce(guarded(async () => {
        const q = query.trim();
        if (aiFor && aiFor !== q) { aiFor = ''; clear(aiBox); aiCard.hidden = true; }
        if (!q) {
            setChipCounts(null);
            results.className = 'sr-results sr-cols-1';
            return clear(results, el('div.empty',
                '받은 쪽지·공문(제목·내용·요약·문서번호), 일정, 조퇴·외출 기록, 학생 명단, 업무 폴더 파일(색인한 것)에서 찾습니다. 띄어 쓰면 모든 낱말이 들어간 것만 보여 줍니다.'));
        }
        const words = q.split(/\s+/).filter(Boolean);
        const want = k => kind === 'all' || kind === k;
        const [r, files] = await Promise.all([
            api.get(`/api/search?q=${encodeURIComponent(q)}`),
            api.get(`/api/folderdoc/search?q=${encodeURIComponent(q)}`).then(x => x.files || [], () => []),
        ]);
        if (query.trim() !== q) return;   // 그사이 더 쳤으면 버림

        const counts = {
            items: r.items.length,
            events: r.events.length,
            passes: r.passes.length,
            students: r.students.length,
            files: files.length,
        };
        counts.all = counts.items + counts.events + counts.passes + counts.students + counts.files;
        setChipCounts(counts);

        const groups = [
            want('items') && r.items.length > 0 && group('받은 자료', r.items.length,
                el('ul.list.sr-list', r.items.map(it => {
                    const sum = itemSummaryLine(it.summary);
                    return el('li.sr-row', { onclick: () => openItem(it.id) },
                        el('div.sr-row-top',
                            el('span.ttl', hl(it.title, words)),
                            el('span.sr-date', (it.received_at || '').slice(0, 10))),
                        el('div.sr-row-meta', srcBadge(it.source), catBadge(it.category),
                            sum && el('span.sr-row-sum', hl(sum, words))));
                }))),
            want('files') && files.length > 0 && group('업무 폴더 파일', files.length,
                el('ul.list.sr-list', files.map(f => {
                    const { name, dir } = splitPath(f.path);
                    const sum = (f.summary || f.snippet || '').trim();
                    const isHwp = /\.hwpx?$/i.test(f.path);
                    return el('li.sr-row.sr-file-row', { title: f.path, onclick: () => openSearchFile(f) },
                        el('div.sr-row-top',
                            el('span.ttl', hl(name, words)),
                            dir && el('button.fl-dir', {
                                type: 'button',
                                title: `클릭하면 윈도우 탐색기에서 '${dir}' 폴더 열기`,
                                onclick: guarded(async e => {
                                    e.stopPropagation();
                                    await api.post('/api/filetags/open-folder', { dir });
                                }),
                            }, `📁 ${dir.replace(/\//g, ' › ')}`),
                            el('div.sr-row-acts',
                                el('button.btn.small.primary', {
                                    type: 'button',
                                    onclick: e => { e.stopPropagation(); openSearchFile(f); },
                                }, isHwp ? '편집기' : '열기'),
                                el('button.btn.small', {
                                    type: 'button',
                                    title: '파일 경로를 클립보드에 복사',
                                    onclick: guarded(async e => {
                                        e.stopPropagation();
                                        await navigator.clipboard.writeText(f.path);
                                        toast('파일 경로를 복사했습니다');
                                    }),
                                }, '경로 복사'))),
                        sum && el('div.sr-row-sum', hl(sum, words)));
                })),
                el('div.sr-group-links',
                    el('button.fx-link.small', { type: 'button', onclick: () => openFiles() }, '파일 탐색기 ›'),
                    el('button.fx-link.small', { type: 'button', onclick: () => openDocuments() }, '문서 작성 ›'))),
            want('events') && r.events.length > 0 && group('일정', r.events.length, el('div',
                r.events.map(e => eventLine(e, ev => (ev.item_id ? openItem(ev.item_id) : openCalendar()))))),
            want('passes') && r.passes.length > 0 && group('조퇴·외출', r.passes.length, el('ul.list.sr-list', r.passes.map(p => el('li.sr-row', { onclick: () => openPass(p) },
                el('div.sr-row-top', el('span.ttl', hl(`${p.student_name} ${p.kind === 'out' ? '외출' : '조퇴'}`, words)), el('span.sr-date', dayLabel(p.date))),
                p.reason && el('div.sr-row-sum', hl(p.reason, words)))))),
            want('students') && r.students.length > 0 && group('학생', r.students.length, el('ul.list.sr-list', r.students.map(st => el('li.sr-row', { onclick: openRoster },
                el('div.sr-row-top', el('span.ttl', hl(`${st.number}번 ${st.name}`, words))))))),
        ].filter(Boolean);

        const n = groups.length;
        results.className = `sr-results ${n <= 1 ? 'sr-cols-1' : n === 2 ? 'sr-cols-2' : 'sr-cols-many'}`;
        clear(results, n ? groups : el('div.empty', '찾은 것이 없습니다. 낱말을 줄이거나 [AI 로 찾기]를 눌러 보세요.'));
    }), 250);

    pane.append(
        el('div.sr-top',
            el('div.sr-title', el('h1', '검색'), el('span.small.muted', 'Ctrl+K')),
            el('div.sr-box', icon('search'), input),
            aiBtn),
        el('div.sr-bar',
            chips,
            el('span.small.muted.sr-ai-hint', '일반 질문은 오른쪽 ', el('a', { href: '#', onclick: e => { e.preventDefault(); openDock({ hover: false, focus: true }); } }, 'AI 채팅'), ' 창')),
        aiCard,
        results);
    run();
    setTimeout(() => input.focus(), 0);
    tab.focusInput = () => { input.focus(); input.select(); };
}

export function openSearch() {
    const tab = openTab({ id: 'search', title: '검색', menu: true, wide: true, render: renderSearch });
    tab.focusInput?.();
}

registerView({ id: 'search', icon: '🔍', label: '검색', noSide: true, renderSide() {}, open: openSearch });
