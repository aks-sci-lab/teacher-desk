// 💬 메신저 (0.6.115~, 메신저 개편 1단계 — 선생님 2026-12-04 "수신함을 메신저함으로… 기능은 쿨메신저 사용")
// 한 화면: 👥 사람(주소록) | 💬 쪽지 목록 | 이 쪽지. 모니터는 3칸, 노트북은 2칸(왼쪽 칸 위 [쪽지 | 사람] 단추로 바꿔 봄).
// 0.6.134: 쪽지 쓰기·답장은 오른쪽 칸에서 다 쓰고 [보내기] 한 번 → 쿨메신저가 뒤에서 배달(msgcompose.js, 선생님 결정
// '모두 바로 보내기'). 사람을 누르거나 끌어 놓으면 받는 사람. 답장해야 하는 쪽지는 '↩ 답장할 것'(desk/replyneed.py).
// 공문·직접 넣은 자료는 '받은 일'(수신함). 여기는 쿨메신저 쪽지만.
// 0.6.145 선생님 "메신저가 한 페이지를 다 차지할 필요가 있을까": 평소엔 왼쪽 끝 💬 칸(msgdock.js)에 한 칸 모양(.one — 위
// [💬 쪽지 | 👥 조직도] 로 바꿔 봄), 쪽지·새 쪽지는 칸 옆 팝업(#mpop: 쪽지·첨부·아래 답장 칸, 선생님 "메시지 클릭하면 팝업으로
// 해당 메세지 및 첨부파일"). 12-11 선생님 "메세지 크게 보기 기능 필요 없어": [⤢ 크게 보기](3칸·2칸 탭)를 없애고 왼쪽 칸 하나로.
// 12-11 선생님 "메신저도 안읽은 메세지만 볼 수 있도록": 받은 쪽지 목록 머리의 [● 안 읽음 N] 칩 한 번으로 켜고 끔.
import { api } from '../api.js';
import { el, clear, toast, guarded, dayLabel, ddayInfo, debounce, whenLabel } from '../ui.js';
import { icon } from '../icons.js';
import { composer, fileMark, PERSON_TYPE, personKey } from './msgcompose.js';
import { newDraft, isBlank, holding, waitingOf, idle, dropIdle, fillDraft } from './msgdraft.js';
import { keepDrafts } from './msgkeep.js';
import { reloadKeeping, memoCount, memoLimit, moreMemos, noCool } from './msgsame.js';
import { pickPeople } from './msgwho.js';
import { on } from '../shell.js';
import { itemActs, madeLine, finishItem } from './itemacts.js';
import { bindDropZone } from '../filedrag.js';
import { setPicked } from '../picks.js';
import { msgDock } from '../msgdock.js';
import { floatNote } from '../floatnote.js';
import { joinStack } from '../floatstack.js';
import { memoTabs } from './msgrelated.js';
import { memoView, viewToggle, endAfterSend, catchUp } from './msgchat.js';
import { memoImages } from './msgimages.js';
import { attachChip, setupAttach, prepareFiles, MAX_FILES } from './msgattach.js';
import { memoAttachList } from './msgattnames.js';
import { store } from '../store.js';
const TWO_COLUMNS_BELOW = 1600;   // 화면 너비가 이보다 좁으면 2칸 (15.6인치 노트북 125~150% = 2칸, 24인치 = 3칸, REVAMP Q5)
const ONE_COLUMN_BELOW = 700;     // 이보다 좁으면(왼쪽 💬 칸) 한 칸: 목록 ↔ 쪽지
const state = {
    people: [], readAt: '', stale: false, canRead: false,
    box: 'cool', status: 'active', memos: [], pick: null, q: '', folded: new Set(), side: 'list', busy: false,
    detail: null,   // 마지막으로 불러온 쪽지 {id, it} (찾기 칸에 칠 때마다 다시 부르지 않게)
    writing: false,           // 오른쪽 칸이 '✉ 새 쪽지' 쓰기인지
    drafts: new Map(),        // 쓰던 글: 'new' · 'reply:<쪽지 번호>' → {to, title, body, files} (다른 쪽지를 봤다 와도 남음)
    replied: new Set(),       // 방금 답장한 쪽지 (보낸 쪽지 기록을 다시 읽기 전까지 '답장할 것'에서 뺌)
    loaded: false, scroll: {},   // 처음 불러왔는지 · 한 칸 모양에서 쪽지를 봤다 돌아와도 목록이 보던 자리에
    unreadOnly: false,        // [● 안 읽음] 칩: 받은 쪽지 중 아직 안 연 것만
};

function draftFor(key) {
    if (!state.drafts.has(key)) state.drafts.set(key, newDraft());
    return state.drafts.get(key);
}

const kept = keepDrafts({ drafts: state.drafts, draftFor, writing: () => state.writing, resume: () => { startWrite([]); showHere(); } });   // 쓰던 글을 저장해 두고 되살림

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

// 사람 누르기·[✉ 쓰기] = 오른쪽 칸에 새 쪽지. 내용·제목·파일을 쓰던 새 쪽지면 받는 사람에 더하고, 받는 사람만 고르고 만 것이면
// 새로 시작 (12-25: 전에 그만둔 분이 남아 함께 받았음). 쓰는 칸이 눈앞에 열려 있을 때 누른 사람은 그대로 더함(only 면 그분들만).
function startWrite(people, only = false) {
    const d = draftFor('new');
    if (only || !(state.writing && detailEl())) dropIdle(d);
    if (!idle(d) && d.to.length && people.some(p => !d.to.some(x => personKey(x) === personKey(p)))) d.joined = true;
    for (const p of people) if (!d.to.some(x => personKey(x) === personKey(p))) d.to.push({ label: p.label, dept: p.dept, name: p.name });
    state.writing = true;
    state.pick = null;
    for (const row of root.querySelectorAll('.mm-row.on')) row.classList.remove('on');
    toFront();
    redrawDetail();   // 왼쪽(조직도)은 그대로 두어 더 끌어 놓을 수 있게 (왼쪽 💬 칸이면 쓰는 칸은 옆 팝업)
}

// 0.6.136 업무 폴더 파일을 쓰던 쪽지에 붙임 (문서 창 위 아이콘·파일 탐색기 파일을 끌어 놓기, 아래 줄 [✉ 쪽지로 보내기]).
// 서버가 보낼 파일 꾸러미(data/cool_outbox)에 복사해 [📎 파일 첨부]로 올린 파일과 똑같이 [보내기]에 실림. 붙인 파일은 ✓ 체크를 풂.
const attachWorkFiles = (draft, files) => holding(draft, async () => {
    let added = 0;
    for (const f of files || []) {
        if (!f?.path && !f?.output) continue;   // output: 문서 작성 '만든 문서' (D-a)
        if (draft.files.some(x => (f.path ? x.path === f.path : x.output === f.output))) { if (f.path) setPicked(f, false); continue; }
        if (draft.files.length >= MAX_FILES) { toast(`쪽지 하나에 파일은 ${MAX_FILES}개까지 붙일 수 있어요`, 'error'); break; }
        try {
            draft.files.push(await api.post('/api/messenger/attach-work', f.path ? { path: f.path } : { output: f.output }));
            if (f.path) setPicked(f, false);
            added++;
        } catch (e) {
            toast(`${f.name}: ${e.message || e}`, 'error');
        }
    }
    if (added) toast(`📎 파일 ${added}개를 쪽지에 첨부했어요`, 'ok', 3000);
    if (detailEl()) redrawDetail();
});

// 파일을 메신저(왼쪽 💬 띠·끄는 동안 뜨는 [✉ 쪽지로 보내기]·사람 이름)에 놓으면: 💬 칸을 열고 '✉ 새 쪽지'에 붙여 둠.
// 사람 이름에 놓았으면 그분이 받는 사람. 내용을 쓰고 [보내기]는 선생님이 (선생님 2026-12-04 "드래그해서 메신저에 갖다 두면 메시지 보내기 창").
export async function writeWithFiles(files, people = []) {
    startWrite(people, people.length > 0);   // 고른 분께만
    showHere();
    await attachWorkFiles(draftFor('new'), files);
}

// AI 채팅에서 부탁한 쪽지·답장: 같은 쓰기 칸을 채워 엶 (UI 규칙 '업무 흐름' 8, 보내기는 선생님이). 쓰던 쪽지는 '쓰던 쪽지'로 남음.
// plan: desk/chatact.py plan_cool. 돌려줌 { draft, open() } — open 은 그 칸을 다시 앞으로
export async function fillMemo({ to, group, reply_to: id, title, body }) {
    if (root.parentElement !== msgDock.body) mount(msgDock.body);
    await ensureLoaded();
    if (id) await openMemoNote({ id, source: 'cool' });
    const reply = id && state.memos.find(x => x.id === id)?.who?.name;   // 답장 칸이 없는 쪽지면 새 쪽지로
    const draft = draftFor(reply ? `reply:${id}` : 'new');
    const open = async () => (reply ? openReply({ id }) : writeWithFiles([]));
    await open();
    const who = reply ? {} : { ...pickPeople(to, state.people, { group, me: store.settings?.teacher_name }), title };
    if (!fillDraft(draft, { ...who, body })) throw new Error('쓰던 쪽지에 파일을 붙이는 중이에요. 다 붙은 뒤 다시 눌러 주세요.');
    setTimeout(() => detailEl()?.querySelector('.mc-body')?.focus(), 80);
    return { draft, open };
}

// 쓰는 칸을 그만둠: 내용·제목·파일은 남기고, 받는 사람만 골라 둔 것은 버림
function stopWrite() {
    if (state.writing) dropIdle(draftFor('new'));
    state.writing = false;
}

function redrawDetail() {
    const detail = detailHost();
    if (!detail) return render();
    guarded(() => renderDetail(detail))();
}

function matches(p, q) {
    if (!q) return true;
    return [p.name, p.dept, p.note, p.ext].some(v => (v || '').toLowerCase().includes(q));
}

function personRow(p) {
    const row = el('div.mp-row', {
        tabIndex: 0, draggable: true, title: `${p.name} — 누르면 받는 사람에 더하고 쪽지 쓰기, 파일을 이 이름에 놓으면 이 분께 쪽지`,
        onclick: () => startWrite([p]),
        onkeydown: e => { if (e.key === 'Enter') startWrite([p]); },
        ondragstart: e => {
            e.dataTransfer.setData(PERSON_TYPE, JSON.stringify({ label: p.label, dept: p.dept, name: p.name }));
            e.dataTransfer.effectAllowed = 'copy';
        },
    },
        el('span.mp-name', p.name),
        el('span.mp-note', p.note || ''),
        p.ext ? el('span.mp-ext', p.ext) : null,
        el('button.btn.small.mp-write', { title: '쪽지 쓰기', onclick: e => { e.stopPropagation(); startWrite([p]); } }, icon('mail'), '쓰기'));
    // 0.6.136 문서 창 아이콘·파일을 사람 이름에 끌어 놓으면 그 사람에게 새 쪽지 + 파일 붙임
    bindDropZone(row, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => writeWithFiles(files, [p]) });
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
            ? '아직 주소록이 없습니다. 쿨메신저를 켠 채 [새로 읽기]를 눌러 주세요.'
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
                ps.length > 1 ? el('button.btn.small.mp-all', { type: 'button', title: `${dept} 사람 모두(나 빼고)를 받는 사람에 넣고 새 쪽지를 써요 — 한 통으로 보냄`, onclick: () => startWrite(ps.filter(p => p.name !== (store.settings?.teacher_name || '').trim())) }, icon('mail'), '전체') : null, folded ? null : ps.map(personRow)));   // 12-10 선생님 '한번에 보내게'
        }
        if (!groups.size) list.append(el('div.empty', '찾는 사람이 없습니다.'));
    }
    const search = el('input.mp-search', {
        type: 'search', placeholder: '이름·부서 찾기', value: state.q,
        oninput: debounce(e => { state.q = e.target.value; render(true); }, 150),
    });
    clear(box,
        el('div.mcol-head',
            el('strong', '조직도'),
            el('span.muted.small', state.readAt ? `${state.people.length}명 · ${state.readAt.slice(5)} 읽음` : ''),
            state.canRead ? el('button.btn.small', {
                title: '켜진 쿨메신저 조직도를 다시 읽어 옵니다 (읽기만)',
                onclick: guarded(async () => { await loadPeople(true); render(); toast('주소록을 새로 읽었습니다.'); }),
            }, icon('refresh'), '새로 읽기') : null),
        search, list,
        el('p.mp-tip.muted.small', '사람을 누르면 받는 사람에 더해집니다. 여러 분이면 차례로 누르세요. 파일을 이름에 놓으면 그분께 쪽지.'));
    return search;
}

// ---- 쪽지 목록 ----
async function loadMemos() {
    state.detail = null;
    // memo=1: 쿨메신저 쪽지만 (받은 파일 폴더에서 읽은 첨부 파일은 '받은 일'에만, 0.6.134 선생님 "메시지가 아닌게 메시지로 나와있어")
    const q = new URLSearchParams({ source: state.box, status: state.status === 'all' ? 'all' : 'active', memo: '1', ...memoLimit(state) });
    state.memos = await api.shared(`/api/items?${q}`);   // 새 쪽지 알림(msgnotify)과 같은 때 부르면 한 번만 받음
    if (state.pick && !state.memos.some(m => m.id === state.pick)) state.pick = null;
    showUnread();
}

// 왼쪽 💬 띠의 숫자: 아직 열어 보지 않은 받은 쪽지 (msgnotify.js 도 새 쪽지가 오면 고침)
function showUnread() {
    if (state.box === 'cool') msgDock.setUnread(state.memos);   // 숫자 + 보낸 사람 책갈피
}

function seg(options, value, onPick) {
    return el('div.seg', options.map(([v, label]) => el('button', {
        className: v === value ? 'on' : '', 'aria-pressed': String(v === value), onclick: () => onPick(v),
    }, ...(Array.isArray(label) ? label : [label]))));
}

const replyDue = m => m.reply_due && !state.replied.has(m.id);

function memoRow(m) {
    const d = m.next_deadline ? ddayInfo(m.next_deadline) : null;
    return el('div', {
        className: ['mm-row', m.id === state.pick && 'on', m.status === 'done' && 'done', m.status === 'new' && 'unread'].filter(Boolean).join(' '),
        tabIndex: 0, dataset: { id: m.id },
        onclick: () => pickMemo(m.id),
        ondblclick: () => { if (state.box === 'cool') showInCool(m.id); },
        onkeydown: e => { if (e.key === 'Enter') pickMemo(m.id); },
    },
        el('div.mm-top',
            el('strong.mm-who', m.who?.name || (state.box === 'cool' ? '보낸 사람 모름' : '받는 사람 모름')),
            replyDue(m) ? el('span.mm-due', { title: '답장해야 할 쪽지 (그분께 쪽지를 보내면 저절로 풀림, [✓ 끝냄]으로도 풀림)' }, '↩ 답장') : null,
            d ? el(`span.dday${d.cls ? '.' + d.cls : ''}`, d.label) : null,
            el('span.mm-at', whenLabel(m.received_at))),
        el('div.mm-title', m.title),
        el('div.mm-line.muted', (m.ai_line || m.preview || '').replace(/\(첨부 파일:[^)]*\)?/g, '📎')));
}

// 쪽지 한 번 누르기: 목록은 그대로 두고 고른 줄 표시와 오른쪽 '이 쪽지'만 바꿈
// (0.6.134 선생님 "받은 쪽지 클릭하면 목록이 초기화 되면서 제일 위로 올라가")
function pickMemo(id) {
    state.pick = id;
    stopWrite();
    state.side = 'list';
    const m = state.memos.find(x => x.id === id);
    if (m?.status === 'new') { m.status = 'read'; showUnread(); markRead(id); }   // 쪽지를 열면 서버도 '읽음'으로 바꿈
    const detail = detailHost();   // 왼쪽 💬 칸이면 옆 팝업
    if (!detail) return render();
    for (const row of root.querySelectorAll('.mm-row')) row.classList.toggle('on', Number(row.dataset.id) === id);
    guarded(() => renderDetail(detail))();
}

// 12-21 선생님 "안 읽은 쪽지를 읽으면 바로 '안 읽음'에서 빠지게": 칩 숫자를 줄이고, 칩을 켠 중이면 그 줄만 뺌(보던 자리·오른쪽 쪽지는 그대로)
function markRead(id) {
    const chip = root.querySelector('.mm-unread'), row = root.querySelector(`.mm-row[data-id="${id}"]`), list = row?.parentElement;
    if (chip) chip.textContent = `● 안 읽음 ${state.memos.filter(x => x.status === 'new').length}`;
    if (!row || !(state.box === 'cool' && state.unreadOnly)) return row?.classList.remove('unread');
    row.remove();
    if (!list.querySelector('.mm-row')) list.append(el('div.empty', '안 읽은 쪽지가 없습니다. 👍'));
}

function renderList(box) {
    // 0.6.134 선생님 "답장을 해야하는데 안한 메세지는 따로 표시": 받은 쪽지에 '↩ 답장할 것 N' 묶음
    const due = state.box === 'cool' ? state.memos.filter(replyDue).length : 0;
    const status = state.status === 'reply' && state.box !== 'cool' ? 'active' : state.status;
    const onlyUnread = state.box === 'cool' && state.unreadOnly;
    const unread = state.box === 'cool' ? state.memos.filter(m => m.status === 'new').length : 0;
    let shown = status === 'reply' ? state.memos.filter(replyDue) : state.memos;
    if (onlyUnread) shown = shown.filter(m => m.status === 'new');
    const options = [['active', '안 끝냄'], ...(state.box === 'cool' ? [['reply', `↩ 답장할 것 ${due}`]] : []), ['all', '전체']];
    clear(box,
        el('div.mcol-head',
            seg([['cool', '받은 쪽지'], ['cool_sent', '보낸 쪽지']], state.box,
                guarded(async v => { state.box = v; state.pick = null; await loadMemos(); render(); })),
            seg(options, status, guarded(async v => { state.status = v; await loadMemos(); render(); })),
            // 12-11 걸러 보기 칩: 화면을 바꾸지 않고 한 번 눌러 켜고, 다시 눌러 끔 (UI-RULES 2 '걸러 보기는 작은 칩')
            state.box === 'cool' ? el(onlyUnread ? 'button.chip.mm-unread.on' : 'button.chip.mm-unread', {
                type: 'button', 'aria-pressed': String(onlyUnread),
                title: onlyUnread ? '다시 누르면 모든 쪽지를 봅니다' : '아직 열어 보지 않은 쪽지만 봅니다 (다시 누르면 모두)',
                onclick: () => { state.unreadOnly = !state.unreadOnly; render(); },
            }, `● 안 읽음 ${unread}`) : null),
        el('div.mm-list', shown.length ? [...shown.map(memoRow), moreMemos(state, async () => { await loadMemos(); render(); })]
            : el('div.empty', onlyUnread ? '안 읽은 쪽지가 없습니다. 👍' : status === 'reply' ? '답장할 쪽지가 없습니다. 👍'
                : status === 'active' ? '끝내지 않은 쪽지가 없습니다.' : '쪽지가 없습니다.', state.memos.length ? null : noCool())));
    if (due) box.querySelector('.seg + .seg button:nth-child(2)')?.classList.add('due');
}

// ---- 이 쪽지 ----
function senderPeople(m) {
    const name = m?.who?.name;
    const same = name ? state.people.filter(p => p.name === name) : [];
    const at = (m?.who?.detail || '').replace(/\s/g, '');   // 이름이 같은 분은 쪽지에 적힌 부서로 가림
    const here = at ? same.filter(p => `${p.dept}${p.label}`.replace(/\s/g, '').includes(at)) : [];
    return here.length ? here : same;
}

// 쪽지 창 ⋯: 이름이 같은 분이 둘이고 부서로도 모르면 한 분씩 줄로 (12-24 점검: 첫 번째 분께 갔음)
const memoMore = (it, who) => [
    ...(state.box === 'cool' ? who : []).map(p => ({ label: `새 쪽지${who.length > 1 ? ` — ${p.name} · ${p.dept || '부서 없음'}` : ''}`,
        tip: who.length > 1 ? '이름이 같은 분이 있어요. 받는 분을 골라 주세요' : '보낸 분에게 새 쪽지를 씁니다 (원래 글 인용 없음)', fn: () => startWrite([p]) })),
    it.source === 'cool' && { label: '쿨메신저에서 보기', tip: '쿨메신저 메시지관리함에서 이 쪽지를 찾아 보여 줍니다', fn: () => showInCool(it.id) },
];

async function renderDetail(box) {
    if (state.writing) { box.dataset.item = ''; return renderWrite(box); }
    const id = state.pick;
    box.dataset.item = id || '';   // AI 채팅창이 '이 쪽지'를 알게 (aidock-screen.js frontMemo)
    if (!id) {
        return void clear(box, el('div.empty.md-empty', '왼쪽 목록에서 쪽지를 누르면 여기에 보입니다.', el('br'), '사람을 누르면 여기서 새 쪽지를 씁니다.'));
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
    const files = memoAttachList(it);   // 쪽지에 적힌 첨부 + 받아 둔 기록 (날짜 붙은 사본은 한 칸으로, 12-21)
    const body = (it.body || '').replace(/\n*\((?:보낸|받는) 사람:[^\n]*\)\s*$/, '').replace(/\n*\(첨부 파일:[^\n]*\)[ \t]*/, '');
    box.aiText = () => [`${it.source === 'cool_sent' ? '받는 사람' : '보낸 사람'}: ${it.who?.name || ''} · ${whenLabel(it.received_at)}`, `제목: ${it.title || ''}`, body, files.length ? `첨부: ${files.map(f => f.name).join(', ')}` : ''].filter(Boolean).join('\n');   // AI 채팅창 '지금 화면'
    const canReply = state.box === 'cool' && it.source === 'cool' && m.who?.name;
    const reload = async () => { await loadMemos(); render(); };
    // 메신저 모양: 위는 받은 쪽지, 아래는 바로 답장 쓰는 칸 (선생님 2026-12-04 "메신저 웹앱 안에서 메신저 형태로")
    const write = canReply ? composer({
        draft: draftFor(`reply:${id}`), people: state.people,
        reply: { id, title: it.title, sender: m.who.name }, prepare: prepareFiles,
        // 답장했다고 저절로 끝내지 않고(할 일이 남은 답장도 있음) 알림에서 바로 끝낼 수 있게
        sentAct: () => (it.status === 'done' ? null : { label: '✓ 끝냄', onClick: () => finishItem(it, reload) }),
        open: guarded(() => openReply({ id, status: it.status })),
        onSent: guarded(async () => { state.replied.add(id); endAfterSend(id); await loadMemos(); afterSent(write, draftFor(`reply:${id}`)); }),
    }) : null;
    if (write) bindDropZone(write.node, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => attachWorkFiles(draftFor(`reply:${id}`), files) });
    clear(box,
        el('div.mcol-head',
            el('strong', it.who?.name || ''),
            replyDue(m) ? el('span.mm-due', '↩ 답장할 쪽지') : null,
            el('span.muted.small', whenLabel(it.received_at)),
            popCloseBtn()),
        // [메시지 | 자료 N] 탭 (12-08): 메시지 = 채팅으로 보기(그분과 주고받은 쪽지 말풍선) 또는 쪽지로 보기(이 쪽지 하나)
        memoTabs(it, memoView(it, { title: it.title, ai: m.ai_line ? el('div.md-ai', '✦ ', m.ai_line) : null, body, rest: [
            memoImages(it),   // 12-08 쪽지 안 그림(공문 캡처·QR)을 글 아래에
            // 0.6.134 선생님 "첨부파일은 있는 그대로 표시": 글로 풀지 않고 파일 이름 그대로 (AI 요약도 하지 않음)
            files.length ? el('div.md-files', el('strong.small', `첨부 ${files.length}개`),
                el('div.md-chips', files.map(f => attachChip(f.name, f.rec, it, canReply ? m.who.name : ''))),
                el('p.small.muted.md-files-tip', it.source === 'cool'
                    ? '이름을 누르면 떠 있는 문서 창으로 열립니다 (안 받은 첨부는 쿨메신저가 받아 옴). 창 위 [↩ 답장에 첨부]로 고친 파일을 붙여 답장하고, [📁 … 에 저장]은 추천 폴더에 바로 넣습니다 ([▾] 로 다른 폴더).'
                    : '받아 둔 첨부는 누르면 떠 있는 문서 창으로 열립니다.')) : null,
            madeLine(it),
            el('div.md-actions', itemActs(it, { reload, beforeDoc: () => pop.classList.add('behind'), more: () => memoMore(it, who) })),
            ] },
            { onPick: pickAny }),
            { extra: viewToggle(redrawDetail), beforeOpen: () => pop.classList.add('behind'),
                onAttach: write ? f => attachWorkFiles(draftFor(`reply:${id}`), [f]) : null }),
        write?.node);
}

// 대화의 다른 말풍선을 누르면 그 쪽지로 (보낸 쪽지면 보낸 쪽지함으로)
async function pickAny(m) {
    const box = m.mine ? 'cool_sent' : 'cool';
    if (state.box !== box || !state.memos.some(x => x.id === m.id)) {
        state.box = box; state.status = 'all';
        await loadMemos();
        render();
    }
    pickMemo(m.id);
}

// '새 쪽지' 쓰기 칸 (사람 누르기·[쓰기]·[새 쪽지])
function renderWrite(box) {
    const draft = draftFor('new');
    const write = composer({
        draft, people: state.people, tall: true,
        open: () => { startWrite([]); showHere(); },
        onSent: guarded(async () => {
            await loadMemos();
            if (state.writing && write.node.isConnected && isBlank(draft) && !waitingOf(draft).length) state.writing = false;   // 다음 쪽지를 쓰거나 남겨 둔 쪽지가 있으면 닫지 않음
            afterSent(write, draft);
        }),
    });
    bindDropZone(write.node, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => attachWorkFiles(draft, files) });
    clear(box,
        el('div.mcol-head',
            el('strong', '새 쪽지'),
            root.dataset.mode === 'one' ? popCloseBtn()   // 왼쪽 💬 칸 옆 팝업은 ✕
                : el('button.btn.small', { title: '쓰던 글은 남겨 둡니다', onclick: () => { stopWrite(); redrawDetail(); } }, '닫기')),
        el('div.md-scroll.mw-tip', el('p.small.muted',
            '받는 사람·내용·파일을 여기서 다 쓰고 [보내기]를 누르면 쿨메신저가 보냅니다 (쿨메신저 창은 앞으로 나오지 않음). ',
            '왼쪽 조직도에서 사람을 끌어 놓거나 이름으로 더하고, 파일은 끌어 놓거나 [파일 첨부]. 문서 창 위 아이콘을 끌어 놓아도 붙습니다.')),
        write.node);
    setTimeout(write.focus, 0);
}

// ---- 쪽지 팝업 (왼쪽 💬 칸 옆) ----
// 0.6.145 선생님 "메시지 클릭하면 팝업으로 해당 메세지 및 첨부파일 보이게": 칸은 목록·조직도 그대로 두고 쪽지·새 쪽지는 옆에 뜸.
// ✕·Esc·바깥 누르기(칸이 접힐 때)로 닫힘. 쓰던 글은 남음. 크게 보기(2·3칸)에서는 예전처럼 오른쪽 칸.
// 선생님 "진짜 쪽지처럼 플로팅 되고 크지 않게 화면 덜 가리게": 작은 쪽지 창, 머리를 끌어 옮김(자리 기억, 두 번 누르면 칸 옆)
const pop = el('aside#mpop.msgr.pop', { role: 'dialog', 'aria-label': '쪽지 — 위 머리를 끌어 옮김', hidden: true,
    onpointerdown: () => { msgDock.engage(); toFront(); } });
document.body.append(pop);
// 처음 자리: 💬 칸이 펼쳐져 있으면 칸 옆, 접혀 있으면(책갈피로 연 쪽지) 띠 옆
// (칸은 밀려나오는 중일 수 있어 화면 위 자리 대신 칸 너비로 셈 — 칸은 늘 왼쪽 끝에 붙음)
// 0.6.18x 선생님 "창 크기도 더 키울 수 있게": 가장자리를 끌어 넓히고, 머리 두 번(또는 [⤢])이면 크게 펼침
const note = floatNote(pop, { key: 'td-mpop-pos', resize: { minW: 340, minH: 260, bigW: 980, defaultSize: memoSize }, onBig: syncBigBtn, defaultPos: () => ({ x: firstX() }) });
// 왼쪽 메뉴 너비까지 더함(12-25: 빠져서 24인치에서 칸을 78px 덮었음). 브리핑이 보이면 받은 자료 목록도 안 가리게 그 오른쪽에, 자리가 없으면 띠 옆
function firstX() {
    const menu = document.getElementById('app')?.getBoundingClientRect().left || 0;
    if (msgDock.isShown()) return Math.round(menu + msgDock.panel.offsetWidth + 10);
    const list = document.querySelector('.inbox-card')?.getBoundingClientRect();
    if (list?.width && list.right + 10 + memoSize().w < window.innerWidth) return Math.round(list.right + 10);
    return Math.round(msgDock.rail.getBoundingClientRect().right + 10);
}
// 처음 크기: 24인치는 너비 560·높이 화면의 70%, 낮은 노트북 화면은 높이를 더 씀 (선생님 12-08 "메시지 창이 더 커도")
function memoSize() {
    const h = window.innerHeight;
    return { w: Math.min(560, window.innerWidth - 120), h: Math.round(h * (h < 800 ? 0.86 : 0.7)) };
}
function syncBigBtn(big, b = pop.querySelector('.mpop-big')) {
    if (b) { b.textContent = big ? '⤡' : '⤢'; b.title = big ? '원래 크기로 (머리 두 번 누르기)' : '크게 펼치기 (머리 두 번 누르기) — 가장자리를 끌어 넓혀도 됩니다'; }
}
// 앞뒤·Esc 는 공문 창과 같이 (floatstack.js). 답장 칸이 있는 이 창도 문서 창을 누르면 그 아래로
const stack = joinStack(pop, closePop);
const toFront = stack.front;

function showPop(section) {
    if (!section) {
        if (!pop.hidden) { pop.hidden = true; clear(pop); stack.closed(); }
        return;
    }
    if (section.parentElement === pop && !pop.hidden) return;   // 그대로 둔 쪽지 칸
    clear(pop, section);
    pop.hidden = false;
    toFront();
    note.place();
}
function closePop() {
    state.pick = null;
    stopWrite();
    if (note.isBig()) note.toggleBig();   // 다음에 열면 원래 크기
    showPop(null);
    for (const row of root.querySelectorAll('.mm-row.on')) row.classList.remove('on');
}
function popCloseBtn() {
    if (root.dataset.mode !== 'one') return null;
    const big = el('button.icon-btn.mpop-big', { type: 'button', 'aria-label': '쪽지 창 크기', onclick: () => note.toggleBig() });
    syncBigBtn(note.isBig(), big);
    return [big, el('button.icon-btn.mpop-x', { type: 'button', title: '닫기 (Esc) — 쓰던 글은 남겨 둡니다', 'aria-label': '쪽지 닫기', onclick: closePop }, '✕')];
}
// 이 쪽지·쓰기 칸이 지금 그려져 있는 곳 (없으면 null)
function detailEl() {
    if (!root.isConnected) return null;
    if (root.dataset.mode === 'one') return pop.hidden ? null : pop.querySelector('.mcol-detail');
    return root.querySelector('.mcol-detail');
}
// 그릴 곳 (한 칸 모양이면 팝업을 띄워서)
function detailHost() {
    if (root.isConnected && root.dataset.mode === 'one' && pop.hidden) showPop(el('section.mcol.mcol-detail'));
    return detailEl();
}
// 쪽지 두 번 누르기 = 쿨메신저 메시지관리함에서 그 쪽지 (선생님 결정 ①, 0.6.134)
const showInCool = guarded(async id => {
    toast('쿨메신저에서 그 쪽지를 찾는 중…');
    const r = await api.post('/api/messenger/show', { item_id: id });
    toast(r.text, 'info', 4000);
});

// 받은 일·브리핑·새 쪽지 알림에서 쿨메신저 쪽지를 누르면 자세히 페이지 대신 여기로 (0.6.134 선생님 "이 페이지도 필요 없지 않을까")
// 0.6.145 왼쪽 💬 칸에서 그 쪽지 (크게 보는 중이면 큰 화면에서). reply 면 답장 칸에 커서
export async function showMemo(it, { reply = false } = {}) {
    state.box = it.source === 'cool_sent' ? 'cool_sent' : 'cool';
    if (it.status === 'done' || it.status === 'archived') state.status = 'all';
    state.pick = it.id;
    stopWrite();
    state.side = 'list';
    showHere();
    await ensureLoaded();
    await loadMemos();
    if (!state.memos.some(x => x.id === it.id)) { state.status = 'all'; await loadMemos(); }
    state.pick = it.id;
    render();
    root.querySelector('.mm-row.on')?.scrollIntoView({ block: 'nearest' });
    if (reply) setTimeout(() => detailEl()?.querySelector('.mc-body')?.focus(), 400);
}

// 0.6.146 문서 창 [↩ 답장에 첨부] 뒤: 그 쪽지 창(답장 칸)을 앞으로, 답장 칸에 커서 (msgattach.js)
async function openReply(memo) {
    if (state.pick === memo.id && !state.writing && detailEl()) redrawDetail();
    else await openMemoNote({ id: memo.id, source: 'cool', status: memo.status });
    toFront();
    setTimeout(() => detailEl()?.querySelector('.mc-body')?.focus(), 80);
}
setupAttach({
    draftFor, openReply,
    beforeOpen: () => pop.classList.add('behind'),
    onFetched: id => { if (state.detail?.id === id) { state.detail = null; if (detailEl()) redrawDetail(); } },
});

// 💬 띠의 책갈피(보낸 사람)를 누르면: 칸은 접힌 채 그 쪽지만 작은 쪽지 창으로 (크게 보는 중이면 큰 화면에서)
export async function openMemoNote(it) {
    if (root.parentElement !== msgDock.body) mount(msgDock.body);   // 접힌 칸 안에 그려 두어야 한 칸 모양 + 쪽지 창
    await ensureLoaded();
    const box = it.source === 'cool_sent' ? 'cool_sent' : 'cool';   // 보낸 쪽지도 목록 화면 그대로 작은 창으로
    if (state.box !== box || !state.memos.some(x => x.id === it.id)) {
        if (state.box !== box) state.box = box; else state.status = 'all';
        await loadMemos();
        if (!state.memos.some(x => x.id === it.id)) { state.status = 'all'; await loadMemos(); }
        render();
    }
    pickMemo(it.id);
}

// ---- 한 화면 (왼쪽 💬 칸 ↔ 크게 보기 사이로 옮겨 씀) ----
const root = el('div.msgr');
let loading = null;
const observer = new ResizeObserver(() => applyMode());
observer.observe(root);

function ensureLoaded() {
    loading ??= Promise.all([loadPeople(), loadMemos(), kept.restore()]).then(() => { state.loaded = true; render(); });
    return loading;
}

// 너비에 맞는 모양: 한 칸(왼쪽 💬 칸) · 2칸(노트북 큰 화면) · 3칸(24인치 큰 화면)
function applyMode(force = false) {
    const w = root.clientWidth;
    if (!w) return;
    const mode = w < ONE_COLUMN_BELOW ? 'one' : w < TWO_COLUMNS_BELOW ? 'two' : 'three';
    if (mode === root.dataset.mode && !force) return;
    root.dataset.mode = mode;
    root.classList.toggle('one', mode === 'one');
    root.classList.toggle('two', mode === 'two');
    render();
}

function mount(container) {
    if (root.parentElement !== container) container.append(root);
    applyMode(true);
    guarded(ensureLoaded)();
}

// 큰 화면(크게 보기)이 보이고 있으면 그대로, 아니면 왼쪽 💬 칸을 열어 거기서
export function messengerVisible() {
    return root.isConnected && root.offsetParent !== null;
}
// 선생님 눈앞에 메신저가 있는지 (새 쪽지 알림을 띄울지 정할 때)
export function messengerOnScreen() {
    return root.parentElement === msgDock.body ? msgDock.isShown() : messengerVisible();
}
function showHere() {
    msgDock.open();
    mount(msgDock.body);
}

// 💬 칸 어디에 놓아도(띠에 대면 칸이 밀려나와 띠를 덮으므로) 새 쪽지에 붙임. 사람 이름에 놓으면 그분께 (이름 쪽이 먼저 받음)
bindDropZone(msgDock.panel, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: files => writeWithFiles(files) });

// 칸이 열릴 때 칸에 그림
msgDock.setHandlers({
    onShow() { mount(msgDock.body); },
    // 쪽지 창은 칸과 따로 떠 있음 (선생님 "진짜 쪽지처럼 플로팅"): 칸이 접혀도 ✕·Esc 로 닫을 때까지 그대로
    openMemo: m => guarded(openMemoNote)(m),
    newMemo() { startWrite([]); showHere(); },
});

// 보낸 뒤: 보낸 칸이 빈 채로 그대로면 화면 전체를 새로, 다른 쪽지를 쓰는 중이면 쓰는 칸은 두고 목록만
function afterSent(write, draft) {
    if (write.node.isConnected && isBlank(draft)) render(); else { renderKeepingWrite(); catchUp(detailEl()); }
}
function renderKeepingWrite(still = null) {
    if (!document.activeElement?.closest?.('.msgr .mc')) return render(false, still);
    const list = root.querySelector('.mcol-list');
    if (list) renderList(list);
}

function render(keepFocus = false, still = null) {   // still: 그대로 둘 쪽지 칸 (msgsame.js)
    if (!root.isConnected) return;
    if (!state.loaded) { clear(root, el('p.muted.mload', '불러오는 중…')); return; }
    const mode = root.dataset.mode || 'three';
    const inDetail = !!(state.writing || state.pick);
    const people = el('section.mcol.mcol-people');
    const list = el('section.mcol.mcol-list');
    const detail = still || el('section.mcol.mcol-detail');
    const search = mode !== 'one' || state.side === 'people' ? renderPeople(people) : null;   // 한 칸에서 안 보이는 쪽은 그리지 않음 (조직도는 수백 줄)
    if (mode !== 'one' || state.side !== 'people') renderList(list);
    if (!still && (mode !== 'one' || inDetail)) guarded(() => renderDetail(detail))();
    // 다시 그려도 사람·쪽지 목록이 보던 자리에 머물게 (끝냄·새로 읽기·자료 바뀜·한 칸에서 쪽지를 보고 돌아온 뒤에도)
    const spots = ['.mp-list', '.mm-list', ...(still ? ['.md-scroll:not([hidden])'] : [])];
    for (const sel of spots) {
        const box = root.querySelector(sel);
        if (box) state.scroll[sel] = box.scrollTop;
    }
    // 선생님 "왼쪽 칸에 조직도와 메세지를 전환": [쪽지 | 조직도]
    const stack = () => el('div.mcol-stack',
        // 12-09 결정 다: 이 수는 '안 읽은' 이 아니라 '안 끝낸' 쪽지 — 이름을 붙여 메신저 띠·브리핑의 안 읽은 수와 헷갈리지 않게
        seg([['list', [icon('messenger'), state.status === 'all' || state.box !== 'cool' ? `쪽지 ${memoCount(state)}` : `안 끝낸 쪽지 ${memoCount(state)}`]], ['people', [icon('users'), '조직도']]], state.side === 'people' ? 'people' : 'list',
            v => { state.side = v; render(); }),
        state.side === 'people' ? people : list);
    const cols = mode === 'one' ? [stack()] : mode === 'two' ? [stack(), detail] : [people, list, detail];
    clear(root, ...cols);
    showPop(mode === 'one' && inDetail ? detail : null);   // 한 칸 모양: 쪽지·쓰기는 옆 팝업
    for (const sel of spots) {
        const box = root.querySelector(sel);
        if (box && state.scroll[sel]) box.scrollTop = state.scroll[sel];
    }
    if (keepFocus && search?.isConnected) {
        search.focus();
        search.setSelectionRange(search.value.length, search.value.length);
    }
}

// 12-11 선생님 "메세지 크게 보기 기능 필요 없어": 큰 화면(3칸 탭)을 없앰. 다른 곳에서 '메신저'를 부르면(확인할 것 [이 화면 열기]·
// 찾기 등) 지금 화면은 그대로 두고 왼쪽 💬 칸을 엶 (popup: showView 가 화면을 바꾸지 않고 open 만 부름)
export function openMessenger() {
    showHere();
}

// 위쪽 메뉴에는 단추 없음 (noMenu) — 왼쪽 💬 띠로 엶
// 등록(id 'messenger')·칸 단추 자리표는 lazyviews.js — 💬 칸을 처음 열 때 이 파일을 받음 (12-11)

// 첨부를 폴더에 저장하면 그 쪽지의 첨부 칸을 새로 (받음·열기·새 자리)
on('attach-saved', r => {
    if (state.detail?.id !== r.item) return;
    state.detail = null;
    if (detailEl()) redrawDetail();
});

// 수집이 끝나 쪽지가 바뀌면 목록을 새로 (답장을 쓰는 중이면 쓰는 칸은 그대로 두고 목록만)
on('data-changed', guarded(async () => {
    if (!state.loaded) return;
    const still = await reloadKeeping(state, loadMemos, detailEl);
    if (root.isConnected) { renderKeepingWrite(still); catchUp(detailEl()); }   // 열어 둔 대화에 새로 오간 쪽지도
}));
