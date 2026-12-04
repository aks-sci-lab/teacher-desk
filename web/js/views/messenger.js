// 💬 메신저 (0.6.115~, 메신저 개편 1단계 — 선생님 2026-12-04 "수신함을 메신저함으로… 기능은 쿨메신저 사용")
// 한 화면: 👥 사람(주소록) | 💬 쪽지 목록 | 이 쪽지. 모니터는 3칸, 노트북은 2칸(왼쪽 칸 위 [쪽지 | 사람] 단추로 바꿔 봄).
// 쪽지 읽기·쓰기·[보내기]는 쿨메신저가, 앱은 목록·찾기·사람 고르기·할 일 정리. 사람을 두 번 누르면 쿨메신저 쓰기 창.
// 공문·직접 넣은 자료는 '받은 일'(수신함). 여기는 쿨메신저 쪽지만.
import { api } from '../api.js';
import { el, clear, toast, guarded, dayLabel, ddayInfo, debounce } from '../ui.js';
import { registerView, openTab, on } from '../shell.js';
import { openItem } from './inbox.js';
import { bindDropZone } from '../filedrag.js';
import { sendFiles } from '../docwin.js';

const TWO_COLUMNS_BELOW = 1600;   // 화면 너비가 이보다 좁으면 2칸 (15.6인치 노트북 125~150% = 2칸, 24인치 = 3칸, REVAMP Q5)
const state = {
    people: [], readAt: '', stale: false, canRead: false,
    box: 'cool', status: 'active', memos: [], pick: null, q: '', folded: new Set(), side: 'list', busy: false,
    detail: null,   // 마지막으로 불러온 쪽지 {id, it} (찾기 칸에 칠 때마다 다시 부르지 않게)
};

// ---- 주소록 ----
async function loadPeople(force = false) {
    let r = await api.get('/api/messenger/people');
    if ((force || r.stale) && r.can_read) {
        try {
            r = await api.post('/api/messenger/people/refresh');
        } catch (e) {
            if (force) throw e;   // 저절로 읽기는 조용히 (쿨메신저가 꺼져 있을 수 있음)
        }
    }
    Object.assign(state, { people: r.people || [], readAt: r.read_at || '', stale: !!r.stale, canRead: !!r.can_read });
}

const compose = guarded(async people => {
    if (state.busy) return;
    state.busy = true;
    toast('쿨메신저 쪽지 창을 여는 중…');
    try {
        const r = await api.post('/api/messenger/compose', { people: people.map(p => ({ label: p.label, dept: p.dept })) });
        toast(r.text, 'info', 5000);
        for (const n of r.notes || []) toast(n, 'info', 7000);
    } finally {
        state.busy = false;
    }
});

function matches(p, q) {
    if (!q) return true;
    return [p.name, p.dept, p.note, p.ext].some(v => (v || '').toLowerCase().includes(q));
}

function personRow(p) {
    const row = el('div.mp-row', {
        tabIndex: 0, title: `${p.name} — 두 번 누르면 쿨메신저 쪽지 쓰기 · 파일을 끌어 놓으면 이 사람에게 쪽지로`,
        ondblclick: () => compose([p]),
        onkeydown: e => { if (e.key === 'Enter') compose([p]); },
    },
        el('span.mp-name', p.name),
        el('span.mp-note', p.note || ''),
        p.ext ? el('span.mp-ext', p.ext) : null,
        el('button.btn.small.mp-write', { title: '쿨메신저 쪽지 쓰기', onclick: e => { e.stopPropagation(); compose([p]); } }, '✉ 쓰기'));
    // 0.6.133 문서 창 아이콘·파일을 사람 이름에 끌어 놓으면 그 사람이 골라진 쪽지 보내기 창
    bindDropZone(row, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => sendFiles(files, { people: [p] }) });
    return row;
}

function recentPeople() {
    const seen = new Set(), out = [];
    for (const m of state.memos) {
        const name = m.who?.name;
        if (!name || seen.has(name)) continue;
        seen.add(name);
        const hits = state.people.filter(p => p.name === name);
        if (hits.length === 1) out.push(hits[0]);
        if (out.length >= 6) break;
    }
    return out;
}

function renderPeople(box) {
    const q = state.q.trim().toLowerCase();
    const list = el('div.mp-list');
    if (!state.people.length) {
        list.append(el('div.empty', state.canRead
            ? '아직 주소록이 없습니다. 쿨메신저를 켠 채 [↻ 새로 읽기]를 눌러 주세요.'
            : '주소록은 학교 PC(쿨메신저가 켜진 윈도우)에서 읽어 옵니다.'));
    } else {
        const recent = q ? [] : recentPeople();
        if (recent.length) list.append(el('div.mp-group', el('div.mp-dept.fixed', '최근 쪽지 나눈 사람'), recent.map(personRow)));
        const groups = new Map();
        for (const p of state.people) {
            if (!matches(p, q)) continue;
            if (!groups.has(p.dept)) groups.set(p.dept, []);
            groups.get(p.dept).push(p);
        }
        for (const [dept, ps] of groups) {
            const folded = !q && state.folded.has(dept);
            list.append(el('div.mp-group',
                el('button.mp-dept', {
                    'aria-expanded': String(!folded),
                    onclick: () => { state.folded.has(dept) ? state.folded.delete(dept) : state.folded.add(dept); render(); },
                }, folded ? '▸ ' : '▾ ', dept || '부서 없음', el('span.n', ps.length)),
                folded ? null : ps.map(personRow)));
        }
        if (!groups.size) list.append(el('div.empty', '찾는 사람이 없습니다.'));
    }
    const search = el('input.mp-search', {
        type: 'search', placeholder: '이름·부서 찾기', value: state.q,
        oninput: debounce(e => { state.q = e.target.value; render(true); }, 150),
    });
    clear(box,
        el('div.mcol-head',
            el('strong', '👥 사람'),
            el('span.muted.small', state.readAt ? `${state.people.length}명 · ${state.readAt.slice(5)} 읽음` : ''),
            state.canRead ? el('button.btn.small', {
                title: '켜진 쿨메신저 조직도를 다시 읽어 옵니다 (읽기만)',
                onclick: guarded(async () => { await loadPeople(true); render(); toast('주소록을 새로 읽었습니다.'); }),
            }, '↻ 새로 읽기') : null),
        search, list,
        el('p.mp-tip.muted.small', '사람을 두 번 누르면 쿨메신저 쪽지 쓰기 창이 열립니다. [보내기]는 쿨메신저에서 직접 눌러 주세요.'));
    return search;
}

// ---- 쪽지 목록 ----
async function loadMemos() {
    state.detail = null;
    const q = new URLSearchParams({ source: state.box, status: state.status === 'active' ? 'active' : 'all' });
    state.memos = await api.get(`/api/items?${q}`);
    if (state.pick && !state.memos.some(m => m.id === state.pick)) state.pick = null;
}

function seg(options, value, onPick) {
    return el('div.seg', options.map(([v, label]) => el('button', {
        className: v === value ? 'on' : '', 'aria-pressed': String(v === value), onclick: () => onPick(v),
    }, label)));
}

function memoRow(m) {
    const d = m.next_deadline ? ddayInfo(m.next_deadline) : null;
    return el('div', {
        className: ['mm-row', m.id === state.pick && 'on', m.status === 'done' && 'done'].filter(Boolean).join(' '),
        tabIndex: 0,
        onclick: () => { state.pick = m.id; state.side = 'list'; render(); },
        ondblclick: () => openItem(m.id),
        onkeydown: e => { if (e.key === 'Enter') { state.pick = m.id; render(); } },
    },
        el('div.mm-top',
            el('strong.mm-who', m.who?.name || (state.box === 'cool' ? '보낸 사람 모름' : '받는 사람 모름')),
            d ? el(`span.dday${d.cls ? '.' + d.cls : ''}`, d.label) : null,
            el('span.mm-at', dayLabel(m.received_at.slice(0, 10), false), ' ', m.received_at.slice(11, 16))),
        el('div.mm-title', m.title),
        el('div.mm-line.muted', m.ai_line || m.preview || ''));
}

function renderList(box) {
    clear(box,
        el('div.mcol-head',
            seg([['cool', '받은 쪽지'], ['cool_sent', '보낸 쪽지']], state.box,
                guarded(async v => { state.box = v; state.pick = null; await loadMemos(); render(); })),
            seg([['active', '안 끝냄'], ['all', '전체']], state.status,
                guarded(async v => { state.status = v; await loadMemos(); render(); }))),
        el('div.mm-list', state.memos.length ? state.memos.map(memoRow)
            : el('div.empty', state.status === 'active' ? '끝내지 않은 쪽지가 없습니다.' : '쪽지가 없습니다.')));
}

// ---- 이 쪽지 ----
function senderPeople(m) {
    const name = m?.who?.name;
    return name ? state.people.filter(p => p.name === name) : [];
}

async function renderDetail(box) {
    const id = state.pick;
    if (!id) {
        clear(box, el('div.empty.md-empty', '왼쪽 목록에서 쪽지를 누르면 여기에 보입니다.',
            el('br'), '두 번 누르면 일정·첨부 받기까지 있는 자세히 보기가 열립니다.'));
        return;
    }
    if (state.detail?.id !== id) {
        clear(box, el('p.muted', '불러오는 중…'));
        const got = await api.get(`/api/items/${id}`);
        if (state.pick !== id) return;
        state.detail = { id, it: got };
    }
    const it = state.detail.it;
    const m = state.memos.find(x => x.id === id) || it;
    const who = senderPeople(m);
    const files = it.attach_files || [];
    clear(box,
        el('div.mcol-head',
            el('strong', it.who?.name || ''), el('span.muted.small', it.received_at.slice(0, 16))),
        el('h3.md-title', it.title),
        m.ai_line ? el('div.md-ai', '✦ ', m.ai_line) : null,
        el('div.md-body', (it.body || '').replace(/\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$/, '')),
        files.length ? el('div.md-files', el('strong.small', `첨부 ${files.length}개`),
            files.map(f => el('div.small', '📎 ', f.name || f.path?.split(/[\\/]/).pop() || '', ' ', el('span.muted', f.where || '')))) : null,
        el('div.md-actions',
            state.box === 'cool' && who.length ? el('button.btn.primary', {
                title: '보낸 분에게 쿨메신저 쪽지 쓰기 창을 엽니다 ([보내기]는 쿨메신저에서)',
                onclick: () => compose([who[0]]),
            }, `✉ ${who[0].name} 선생님께 쪽지 쓰기`) : null,
            el('button.btn', { onclick: () => openItem(id) }, '📅 일정·첨부 받기 (자세히)'),
            it.status === 'done'
                ? el('button.btn', { onclick: guarded(async () => { await api.patch(`/api/items/${id}`, { status: 'read' }); await loadMemos(); render(); }) }, '↺ 다시 할 일로')
                : el('button.btn.ok', { onclick: guarded(async () => { await api.patch(`/api/items/${id}`, { status: 'done' }); toast('끝낸 쪽지로 옮겼습니다.'); await loadMemos(); render(); }) }, '✓ 끝냄')),
        who.length > 1 ? el('p.small.muted', `같은 이름이 ${who.length}명 있어 첫 사람(${who[0].dept})으로 엽니다. 다른 분이면 왼쪽 사람 목록에서 두 번 눌러 주세요.`) : null);
}

// ---- 한 화면 ----
let root = null;
let observer = null;

function render(keepFocus = false) {
    if (!root?.isConnected) return;
    const two = root.classList.contains('two');
    const people = el('section.mcol.mcol-people');
    const list = el('section.mcol.mcol-list');
    const detail = el('section.mcol.mcol-detail');
    const search = renderPeople(people);
    renderList(list);
    guarded(() => renderDetail(detail))();
    const cols = two
        ? [el('div.mcol-stack',
            seg([['list', `💬 쪽지 ${state.memos.length}`], ['people', '👥 사람']], state.side === 'people' ? 'people' : 'list',
                v => { state.side = v; render(); }),
            state.side === 'people' ? people : list), detail]
        : [people, list, detail];
    clear(root, ...cols);
    if (keepFocus && search.isConnected) {
        search.focus();
        search.setSelectionRange(search.value.length, search.value.length);
    }
}

export function openMessenger() {
    return openTab({
        id: 'messenger', title: '메신저', menu: true, wide: true,
        onClose: () => { observer?.disconnect(); observer = null; },
        render(pane) {
            root = el('div.msgr');
            pane.append(root);
            observer?.disconnect();
            observer = new ResizeObserver(() => {
                const two = root.clientWidth > 0 && root.clientWidth < TWO_COLUMNS_BELOW;
                if (two !== root.classList.contains('two')) { root.classList.toggle('two', two); render(); }
            });
            observer.observe(root);
            root.append(el('p.muted', '불러오는 중…'));
            guarded(async () => {
                await Promise.all([loadPeople(), loadMemos()]);
                render();
            })();
        },
    });
}

registerView({ id: 'messenger', icon: '💬', label: '메신저', noSide: true, renderSide() {}, open: openMessenger });

on('data-changed', guarded(async () => {
    if (!root?.isConnected) return;
    await loadMemos();
    render();
}));
