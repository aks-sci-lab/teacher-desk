// 💬 메신저 (0.6.115~, 메신저 개편 1단계 — 선생님 2026-12-04 "수신함을 메신저함으로… 기능은 쿨메신저 사용")
// 한 화면: 👥 사람(주소록) | 💬 쪽지 목록 | 이 쪽지. 모니터는 3칸, 노트북은 2칸(왼쪽 칸 위 [쪽지 | 사람] 단추로 바꿔 봄).
// 쪽지 읽기·쓰기·[보내기]는 쿨메신저가, 앱은 목록·찾기·사람 고르기·할 일 정리. 사람을 두 번 누르면 쿨메신저 쓰기 창.
// 공문·직접 넣은 자료는 '받은 일'(수신함). 여기는 쿨메신저 쪽지만.
import { api } from '../api.js';
import { el, clear, toast, guarded, dayLabel, ddayInfo, debounce, modal } from '../ui.js';
import { registerView, openTab, on } from '../shell.js';
import { reportTask } from './inbox.js';
import { startFormChat } from '../aidock.js';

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
    return el('div.mp-row', {
        tabIndex: 0, title: `${p.name} — 두 번 누르면 쿨메신저 쪽지 쓰기`,
        ondblclick: () => compose([p]),
        onkeydown: e => { if (e.key === 'Enter') compose([p]); },
    },
        el('span.mp-name', p.name),
        el('span.mp-note', p.note || ''),
        p.ext ? el('span.mp-ext', p.ext) : null,
        el('button.btn.small.mp-write', { title: '쿨메신저 쪽지 쓰기', onclick: e => { e.stopPropagation(); compose([p]); } }, '✉ 쓰기'));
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
    // memo=1: 쿨메신저 쪽지만 (받은 파일 폴더에서 읽은 첨부 파일은 '받은 일'에만, 0.6.130 선생님 "메시지가 아닌게 메시지로 나와있어")
    const q = new URLSearchParams({ source: state.box, status: state.status === 'active' ? 'active' : 'all', memo: '1' });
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
        tabIndex: 0, dataset: { id: m.id },
        onclick: () => pickMemo(m.id),
        ondblclick: () => { if (state.box === 'cool') showInCool(m.id); },
        onkeydown: e => { if (e.key === 'Enter') pickMemo(m.id); },
    },
        el('div.mm-top',
            el('strong.mm-who', m.who?.name || (state.box === 'cool' ? '보낸 사람 모름' : '받는 사람 모름')),
            d ? el(`span.dday${d.cls ? '.' + d.cls : ''}`, d.label) : null,
            el('span.mm-at', dayLabel(m.received_at.slice(0, 10), false), ' ', m.received_at.slice(11, 16))),
        el('div.mm-title', m.title),
        el('div.mm-line.muted', (m.ai_line || m.preview || '').replace(/\(첨부 파일:[^)]*\)?/g, '📎')));
}

// 쪽지 한 번 누르기: 목록은 그대로 두고 고른 줄 표시와 오른쪽 '이 쪽지'만 바꿈
// (0.6.130 선생님 "받은 쪽지 클릭하면 목록이 초기화 되면서 제일 위로 올라가")
function pickMemo(id) {
    state.pick = id;
    state.side = 'list';
    const detail = root?.isConnected && root.querySelector('.mcol-detail');
    if (!detail) return render();
    for (const row of root.querySelectorAll('.mm-row')) row.classList.toggle('on', Number(row.dataset.id) === id);
    guarded(() => renderDetail(detail))();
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
            el('br'), '받은 쪽지를 두 번 누르면 쿨메신저 메시지관리함에서 그 쪽지가 열립니다.'));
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
    const got = it.attach_files || [];   // 업무 데스크가 받아 업무 폴더로 옮긴 첨부 (0.6.36)
    const names = [...new Set([...(it.attach_names || []), ...got.map(f => f.name)])];
    const body = (it.body || '').replace(/\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$/, '').replace(/\n*\(첨부 파일:[^\n]*\)[ \t]*/, '');
    clear(box,
        el('div.mcol-head',
            el('strong', it.who?.name || ''), el('span.muted.small', it.received_at.slice(0, 16))),
        el('h3.md-title', it.title),
        m.ai_line ? el('div.md-ai', '✦ ', m.ai_line) : null,
        el('div.md-body', body.trim()),
        // 0.6.130 선생님 "첨부파일은 있는 그대로 표시": 글로 풀지 않고 파일 이름 그대로 (AI 요약도 하지 않음)
        names.length ? el('div.md-files', el('strong.small', `📎 첨부 ${names.length}개`),
            el('div.md-chips', names.map(n => {
                const rec = got.find(f => f.name === n);
                return el('span.md-file', { title: rec?.where ? `받아 둔 곳: ${rec.where}` : '쿨메신저에서 받을 수 있는 첨부' },
                    fileMark(n), ' ', n, rec?.where ? el('span.muted.small', ' · 받음') : null);
            }))) : null,
        el('div.md-actions',
            state.box === 'cool' && m.who?.name ? el('button.btn.primary', {
                title: '쿨메신저 [회신] 창을 열어 답장합니다 ([보내기]는 쿨메신저에서)',
                onclick: () => openReply(it, m),
            }, '↩ 답장') : null,
            state.box === 'cool' && who.length ? el('button.btn', {
                title: '보낸 분에게 새 쪽지 쓰기 창을 엽니다 (원래 글 인용 없음)',
                onclick: () => compose([who[0]]),
            }, `✉ 새 쪽지`) : null,
            el('button.btn', { title: '이 쪽지를 보면서 오른쪽 AI 채팅창에서 보고서 초안을 쓰거나 양식을 채웁니다',
                onclick: () => startFormChat({ useScreen: true, prompt: `${reportTask(it)} — 지금 보고 있는 쪽지를 참고해서 작성해 줘. 양식이 필요하면 끌어다 놓을게.` }) },
            '📝 보고서 초안'),
            it.status === 'done'
                ? el('button.btn', { onclick: guarded(async () => { await api.patch(`/api/items/${id}`, { status: 'read' }); await loadMemos(); render(); }) }, '↺ 다시 할 일로')
                : el('button.btn.ok', { onclick: guarded(async () => { await api.patch(`/api/items/${id}`, { status: 'done' }); toast('끝낸 쪽지로 옮겼습니다.'); await loadMemos(); render(); }) }, '✓ 끝냄')),
        who.length > 1 ? el('p.small.muted', `같은 이름이 ${who.length}명 있어 [✉ 새 쪽지]는 첫 사람(${who[0].dept})으로 엽니다. 다른 분이면 왼쪽 사람 목록에서 두 번 눌러 주세요.`) : null);
}

// 파일 종류 표시 (한글·엑셀·PDF·그림…)
function fileMark(name) {
    const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
    if (['hwp', 'hwpx'].includes(ext)) return el('span.md-ext.hwp', '한');
    if (['xls', 'xlsx', 'csv'].includes(ext)) return el('span.md-ext.xls', 'X');
    if (ext === 'pdf') return el('span.md-ext.pdf', 'P');
    if (['doc', 'docx'].includes(ext)) return el('span.md-ext.doc', 'W');
    if (['ppt', 'pptx'].includes(ext)) return el('span.md-ext.ppt', 'P');
    if (['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp'].includes(ext)) return el('span.md-ext.img', '▣');
    return el('span.md-ext', '•');
}

// 쪽지 두 번 누르기 = 쿨메신저 메시지관리함에서 그 쪽지 (선생님 결정 ①, 0.6.130)
const showInCool = guarded(async id => {
    toast('쿨메신저에서 그 쪽지를 찾는 중…');
    const r = await api.post('/api/messenger/show', { item_id: id });
    toast(r.text, 'info', 4000);
});

// [↩ 답장] 팝업: 내용을 쓰면 쿨메신저 [회신] 창에 'RE: 제목'·내용을 넣어 둠. [보내기]는 선생님이 쿨메신저에서 (0.6.130)
function openReply(it, m) {
    const text = el('textarea.md-reply', { rows: 7, maxLength: 4000, placeholder: '답장 내용 (비워 두면 쿨메신저 창에서 직접 씁니다)' });
    const status = el('p.small.muted', { role: 'status' }, '');
    const fix = el('div.md-fix');
    const go = el('button.btn.primary', { type: 'button' }, '↩ 쿨메신저 [회신] 창에 넣기');
    const dlg = modal({
        title: `↩ ${m.who.name} 선생님께 답장`,
        body: el('div', { style: 'padding: 6px 22px 20px; display: grid; gap: 8px' },
            el('div.small.muted', `제목: RE: ${it.title}`),
            text, status, fix,
            el('div', { style: 'display: flex; gap: 6px; justify-content: flex-end' },
                el('button.btn', { type: 'button', onclick: () => dlg.close() }, '취소'), go),
            el('p.small.muted', '쿨메신저 [회신] 창이 원래 글과 함께 열립니다. 열려 있던 쪽지 창은 닫습니다. 받는 사람 더하기·[보내기]는 쿨메신저 창에서 해 주세요.')),
    });
    setTimeout(() => text.focus(), 0);
    const send = async () => {
        go.disabled = true;
        status.textContent = '쿨메신저 [회신] 창을 여는 중…';
        clear(fix);
        try {
            const r = await api.post('/api/messenger/reply', { item_id: it.id, body: text.value });
            dlg.close();
            toast(r.text, 'info', 6000);
            for (const n of r.notes || []) toast(n, 'info', 7000);
        } catch (e) {
            status.textContent = e.message || String(e);
            if (e.status === 423) {   // 쿨메신저가 접근성 옵션 없이 켜짐 → 한 번에 다시 켜기 (0.6.125)
                const again = el('button.btn', { type: 'button' }, '🔄 쿨메신저 다시 켜기');
                again.onclick = async () => {
                    again.disabled = true;
                    status.textContent = '쿨메신저를 다시 켜는 중… (1~2분, 로그인까지 기다립니다)';
                    try {
                        const r = await api.post('/api/cool/restart', {});
                        clear(fix);
                        status.textContent = `${r.text} [회신] 창에 넣기를 다시 눌러 주세요.`;
                    } catch (err) {
                        status.textContent = err.message || String(err);
                        again.disabled = false;
                    }
                };
                clear(fix, again);
            }
        } finally {
            go.disabled = false;
        }
    };
    go.onclick = send;
    text.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(); });
}

// 받은 일·브리핑에서 쿨메신저 쪽지를 누르면 자세히 페이지 대신 여기로 (0.6.130 선생님 "이 페이지도 필요 없지 않을까")
export async function showMemo(it) {
    state.box = it.source === 'cool_sent' ? 'cool_sent' : 'cool';
    if (it.status === 'done' || it.status === 'archived') state.status = 'all';
    state.pick = it.id;
    state.side = 'list';
    const fresh = !root?.isConnected;
    openMessenger();
    if (fresh) return;   // 처음 여는 메신저는 불러온 뒤 state.pick 을 그대로 보여 줌
    await loadMemos();
    if (!state.memos.some(x => x.id === it.id)) { state.status = 'all'; await loadMemos(); }
    state.pick = it.id;
    render();
    root.querySelector('.mm-row.on')?.scrollIntoView({ block: 'nearest' });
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
    // 다시 그려도 사람·쪽지 목록이 보던 자리에 머물게 (끝냄·새로 읽기·자료 바뀜 뒤에도)
    const scrolls = ['.mp-list', '.mm-list'].map(sel => [sel, root.querySelector(sel)?.scrollTop || 0]);
    const cols = two
        ? [el('div.mcol-stack',
            seg([['list', `💬 쪽지 ${state.memos.length}`], ['people', '👥 사람']], state.side === 'people' ? 'people' : 'list',
                v => { state.side = v; render(); }),
            state.side === 'people' ? people : list), detail]
        : [people, list, detail];
    clear(root, ...cols);
    for (const [sel, top] of scrolls) {
        const box = root.querySelector(sel);
        if (box && top) box.scrollTop = top;
    }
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
                root.querySelector('.mm-row.on')?.scrollIntoView({ block: 'nearest' });   // 받은 일·브리핑에서 고른 쪽지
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
