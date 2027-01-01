// 확인해 주실 것 (2026-12-09, 선생님 "나한테 응답이 필요한건 앱에다가 표시하고 응답도 자동으로 수집해")
// 개발자 모드에서만: 아래 상태 줄 '확인해 주실 것 N' → 팝업 하나에서 학교 PC 확인은 [됨]/[안 됨]+한 줄 메모,
// 여쭐 것(여러 안 중 고르기)은 선택지 단추로 답함. 답은 이 PC 의 data/asks-answers.json 에만 저장(desk/asks.py),
// 개발 쪽 Claude 가 앱 폴더 읽기로 가져감. 밖으로 보내지 않음.
// 12-11 선생님 "확인해볼것은 계속 팝업 유지할 수 있게 해서 연속성 있게 확인되도록": 가운데 팝업 대신 떠 있는 창.
// 답해도·다른 메뉴를 써도·Esc 를 눌러도 안 닫히고 ✕ 로만 닫힘(앱을 다시 켜도 열려 있던 그대로). 기본은 '한 장씩' —
// 답하면 바로 다음 항목, [건너뛰기]·[← 앞], [목록]으로 예전 목록 보기. 머리를 끌어 옮기고 가장자리로 크기, [–] 접기.
import { api } from './api.js';
import { el, clear, toast, whenLabel, loadingState, errorState, emptyState } from './ui.js';
import { statusItem, setStatus } from './statusbar.js';
import { floatNote } from './floatnote.js';
import { renderCheck, statusText, due } from './appcheck.js';

const item = statusItem('asks', { dev: true, title: '확인해 주실 것 — 학교 PC 확인·여쭐 것에 답하기', onclick: () => (win.hidden ? openAsks() : setFold(false)) });
item.classList.add('sb-asks');
setStatus('asks', '확인해 주실 것');   // 숫자를 받기 전에도 빈 칸으로 숨지 않게

let data = null;
let filter = 'first';          // first(먼저 볼 것) · all(학교 PC 확인 전체) · done(답한 것)
const open = new Set();        // 펼친 항목(긴 설명)
const recent = new Set();      // 이 팝업에서 방금 답한 것: 메모를 쓸 수 있게 제자리에 남김
let focusId = null;            // '안 됨' 을 누른 줄: 다시 그린 뒤 메모 칸에 바로 글쇠를 둠
const KEY_OPEN = 'desk.asks.open', KEY_MODE = 'desk.asks.mode';
const mem = { get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* 기억 못 해도 됨 */ } } };
let tab = 'check';             // check: 앱 점검(기록으로 저절로, 2027-01-02) · ask: 직접 보실 것·여쭐 것
const KEY_SEEN = 'desk.asks.checkSeen';
let mode = mem.get(KEY_MODE) === 'list' ? 'list' : 'card';   // card: 한 장씩 · list: 목록
let curId = null;              // 한 장씩: 지금 보는 항목
const skipped = [];            // 건너뛴 것(뒤로 보냄)
const back = [];               // [← 앞] 으로 돌아갈 차례

// ---- 떠 있는 창 ----
const winBody = el('div.asks-body');
const tabChip = id => el('button.chip', { type: 'button', role: 'tab', onclick: () => { tab = id; render(); } });
const tabCheck = tabChip('check'), tabAsk = tabChip('ask');
const tabs = el('div.asks-tabs', { role: 'tablist' }, tabCheck, tabAsk);
const countEl = el('span.asks-count');
const modeBtn = el('button.btn.small', { type: 'button', onclick: () => setMode(mode === 'card' ? 'list' : 'card') });
const foldBtn = el('button.icon-btn', { type: 'button', onclick: () => setFold(!win.classList.contains('folded')) });
const win = el('aside#asks-win', { hidden: true, role: 'dialog', 'aria-label': '확인해 주실 것 — 위 머리를 끌어 옮김' },
    el('header.asks-head', el('b', '확인해 주실 것'), countEl, el('span.asks-gap'), modeBtn, foldBtn,
        el('button.icon-btn', { type: 'button', title: '닫기', 'aria-label': '닫기', onclick: closeAsks }, '✕')),
    tabs, winBody);
document.body.append(win);
const note = floatNote(win, { key: 'desk.asks.pos', handle: '.asks-head',
    resize: { minW: 340, minH: 220, bigW: 900, defaultSize: () => ({ w: Math.min(440, window.innerWidth - 32), h: null }) },
    defaultPos: () => ({ x: window.innerWidth - Math.min(440, window.innerWidth - 32) - 16, y: 16 }) });

function setMode(m) {
    mode = m;
    mem.set(KEY_MODE, m);
    render();
}
function setFold(on) {
    win.classList.toggle('folded', on);
    foldBtn.textContent = on ? '▢' : '–';
    foldBtn.title = on ? '펼치기' : '접기 (머리만 남김)';
    note.place();
}
function render() {
    modeBtn.textContent = mode === 'card' ? '목록' : '한 장씩';
    modeBtn.title = mode === 'card' ? '목록으로 보기' : '하나씩 차례로 답하기';
    const c = data && !data.off ? data.counts : null, seen = tab === 'check';
    tabCheck.textContent = `앱 점검${c && data.report.todo ? ` ${data.report.todo}` : ''}`;
    tabAsk.textContent = `직접 보실 것${c ? ` ${c.decisions + c.urgent}` : ''}`;
    for (const [b, on] of [[tabCheck, seen], [tabAsk, !seen]]) { b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
    modeBtn.hidden = seen;
    countEl.textContent = '';
    if (seen) renderReport(winBody); else if (mode === 'card') renderCard(winBody); else renderBody(winBody, render);
    note.place();
}

function renderReport(box) {
    if (!data) return clear(box, loadingState('불러오는 중…'));
    clear(box, renderCheck(data.report, {
        answer: async (it, status) => { if (await send(`r-${it.key}`, { status })) { await refresh(); render(); } },
        retryUpdate: async () => (await import('./views/settings.js')).openSettings('update'),
    }));
}

async function refresh() {
    try {
        data = await api.get('/api/asks');
    } catch {
        return;
    }
    const c = data.counts || {};
    item.classList.toggle('due', !data.off && !!data.report.todo && due(mem.get(KEY_SEEN)));
    setStatus('asks', data.off ? '확인해 주실 것' : statusText(data),
        data.off ? '' : `앱 점검에서 보실 것 ${data.report.todo} · 여쭐 것 ${c.decisions || 0} · 지금 꼭 볼 것 ${c.urgent || 0} · 학교 PC 확인 전체 ${c.checks || 0}`);
}

async function send(id, body) {
    try {
        const r = await api.post('/api/asks/answer', { id, ...body });
        const all = [...data.checks, ...data.decisions];
        const it = all.find(x => x.id === id);
        if (it) {
            it.answer = body.status === 'clear' ? null : r.answer;
            it.todo = body.status === 'clear';
            it.changed = false;
            recent.add(id);
        }
        return true;
    } catch (e) {
        toast(e.message || '저장하지 못했어요', 'error');
        return false;
    }
}

function memoBox(it, save) {
    const input = el('input.asks-memo', {
        type: 'text', maxLength: 300, value: it.answer?.memo || '',
        placeholder: it.answer?.status === 'fail' ? '어떻게 안 됐는지 한 줄 (선택)' : '메모 한 줄 (선택)',
        onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } },
        onchange: () => save(input.value),
    });
    return input;
}

function checkRow(it, rerender) {
    const a = it.answer;
    const long = !!it.text;
    const row = el('li', { className: `asks-row${a && !it.changed ? ' answered' : ''}` });
    const answer = async status => {
        if (!await send(it.id, { status, memo: a?.memo || '' })) return;
        if (status === 'fail') focusId = it.id;
        rerender(); refresh();
    };
    const head = el('div.asks-main',
        el('div.asks-title', it.title, it.tag ? el('span.asks-tag', it.tag) : null,
            it.changed ? el('span.asks-tag.warn', '고쳤어요 · 다시 봐 주세요') : null),
        long ? el('div', { className: `asks-text${open.has(it.id) ? ' open' : ''}`,
            title: open.has(it.id) ? '' : '누르면 다 보기',
            onclick: () => { open.has(it.id) ? open.delete(it.id) : open.add(it.id); rerender(); } }, it.text) : null);
    const side = a && !it.changed
        ? el('div.asks-side',
            el('span', { className: `asks-done ${a.status}` }, a.status === 'ok' ? '✓ 됨' : '! 안 됨'),
            el('span.asks-when', whenLabel(a.at)),
            el('button.btn.small', { type: 'button', onclick: async () => { if (await send(it.id, { status: 'clear' })) { rerender(); refresh(); } } }, '답 바꾸기'))
        : el('div.asks-side',
            el('button.btn.small', { type: 'button', onclick: () => answer('ok') }, '✓ 됨'),
            el('button.btn.small', { type: 'button', onclick: () => answer('fail') }, '! 안 됨'));
    row.append(head, side);
    if (a && !it.changed && (recent.has(it.id) || a.memo)) {
        const memo = memoBox(it, m => send(it.id, { status: a.status, memo: m }));
        row.append(memo);
        if (focusId === it.id) { focusId = null; requestAnimationFrame(() => memo.focus()); }
    }
    return row;
}

function decisionRow(it, rerender) {
    const a = it.todo ? null : it.answer;
    const pick = async i => { if (await send(it.id, { choice: i, memo: it.answer?.memo || '' })) { rerender(); refresh(); } };
    const row = el('li', { className: `asks-row decide${a ? ' answered' : ''}` },
        el('div.asks-main',
            el('div.asks-title', it.question),
            it.note ? el('div.asks-text.open', it.note) : null,
            el('div.asks-choices', it.choices.map((c, i) => el('button', {
                type: 'button', className: `chip${a && a.choice === i + 1 ? ' on' : ''}`, onclick: () => pick(i),
            }, c.label, c.recommended ? el('span.asks-rec', '권함') : null)))),
        a ? el('div.asks-side', el('span.asks-done.ok', '✓ 골랐어요'), el('span.asks-when', whenLabel(a.at))) : null);
    if (a && (recent.has(it.id) || a.memo)) row.append(memoBox(it, memo => send(it.id, { choice: a.choice - 1, memo })));
    return row;
}

function grouped(list, rerender) {
    const out = [];
    let sec = null;
    for (const it of list) {
        if (it.section !== sec) { sec = it.section; out.push(el('li.asks-sec', sec)); }
        out.push(checkRow(it, rerender));
    }
    return out;
}

function renderBody(box, rerender) {
    if (!data) return clear(box, loadingState('불러오는 중…'));
    const left = x => x.todo || recent.has(x.id);
    const decisions = data.decisions.filter(d => filter === 'done' ? !d.todo : left(d));
    let checks = data.checks;
    if (filter === 'first') checks = checks.filter(c => c.urgent && left(c));
    else if (filter === 'all') checks = checks.filter(left);
    else checks = checks.filter(c => !c.todo);
    const c = data.counts;
    const doneN = data.checks.filter(x => !x.todo).length + data.decisions.filter(x => !x.todo).length;
    const chip = (id, label) => el('button', { type: 'button', className: `chip${filter === id ? ' on' : ''}`,
        onclick: () => { filter = id; rerender(); } }, label);
    const list = el('ul.asks-list',
        decisions.length && filter !== 'all' ? [el('li.asks-sec', '여쭐 것'), ...decisions.map(d => decisionRow(d, rerender))] : null,
        grouped(checks, rerender));
    clear(box,
        el('div.asks-filters',
            chip('first', `먼저 볼 것 ${c.decisions + c.urgent}`),
            chip('all', `학교 PC 확인 전체 ${c.checks}`),
            chip('done', `답한 것 ${doneN}`),
            el('span.asks-where', { title: data.file }, '답은 이 PC 에만 저장돼요')),
        list.children.length ? list : emptyState(filter === 'done' ? '아직 답한 것이 없어요' : '지금은 확인해 주실 것이 없어요',
            filter === 'first' && c.checks ? { label: `학교 PC 확인 전체 ${c.checks}개 보기`, onClick: () => { filter = 'all'; rerender(); } } : {}));
}

// 한 장씩: 여쭐 것 → 지금 꼭 볼 것 → 나머지 학교 PC 확인, 건너뛴 것은 맨 뒤
function queue() {
    if (!data) return [];
    const todo = [...data.decisions.filter(d => d.todo), ...data.checks.filter(c => c.urgent && c.todo), ...data.checks.filter(c => !c.urgent && c.todo)];
    return [...todo.filter(x => !skipped.includes(x.id)), ...skipped.map(id => todo.find(x => x.id === id)).filter(Boolean)];
}
const findItem = id => data && [...data.decisions, ...data.checks].find(x => x.id === id);
function goNext() {
    if (curId) back.push(curId);
    curId = queue().find(x => x.id !== curId)?.id || null;
    mem.set('desk.asks.cur', curId);
    render();
}

// 12-11 선생님 "확인해줄것도 너무 안읽혀서 잘 못하겠어 / 쉽게 할 수 있도록 전체 내용을 시퀀스로 구성해줘":
// PC-CHECKS 를 앱 쓰는 순서대로 칸을 두고, 줄마다 '① 누를 것 → 이렇게 보이면 됨'. 카드는 칸 번호·차례와
// 단계 줄을 보여 주고, 그 화면으로 가는 [이 화면 열기] 를 붙임(창은 그대로 떠 있어 보면서 따라 함).
const topOf = sec => (sec || '').split(' · ')[0];
function sectionNo(it) {
    const tops = [...new Set(data.checks.map(c => topOf(c.section)))];
    return tops.indexOf(topOf(it.section)) + 1;
}
const SCREENS = [   // [칸·제목에서 찾을 말, 단추 이름, 여는 법] — 위에서부터 먼저 맞는 것
    [/텔레그램|나이스|에듀파인 (공문|화면)|확장|쇼핑몰|동기화|전자칠판|태블릿|코드|학생 페이지|한컴|성적 입력|마우스/, null],
    [/교육과정|수강신청/, '교육과정', () => show('curriculum')],
    [/설정|내 자료|AI 연결|규칙/, '설정', () => show('settings')],
    [/출석부/, '이달 출석부', () => show('attendance')],
    [/학급|증 쓰기|결석계/, '학사', () => show('classroom')],
    [/브리핑|끝냄|할 일|오늘 수업/, '브리핑', () => show('today')],
    [/업무 폴더|파일·폴더|폴더|정리/, '업무 폴더', async () => (await import('./views/files.js')).openFolderWin()],
    [/쪽지|쿨메신저|메신저|첨부|원문|공문/, '메신저', () => show('messenger')],
    [/진도|시간표|수업 교체/, '시간표', () => show('timetable')],
    [/평가|채점|계획서/, '평가', () => show('exam')],
    [/품의|에듀파인 엑셀|기안/, '에듀파인', () => show('edufine')],   // 12-11 EF0 품의·기안은 [에듀파인] 메뉴
    [/문서|한글|양식|빈칸/, '문서 작성', () => show('documents')],
];
async function show(id) { (await import('./shell.js')).showView(id); }
function screenFor(it) {
    const hit = SCREENS.find(([re]) => re.test(it.title)) || SCREENS.find(([re]) => re.test(topOf(it.section)));   // 제목 먼저, 없으면 칸
    return hit && hit[1] ? { label: hit[1], open: hit[2] } : null;
}
function stepList(it) {
    if (!it.steps?.length) return it.text ? el('div.asks-text.open', it.text) : null;
    return el('ol.asks-steps', it.steps.map((st, i) => el('li',
        el('span.asks-num', String(i + 1)),
        el('div', el('div.asks-do', st.do), st.see ? el('div.asks-see', '→ ', st.see) : null))));
}

function renderCard(box) {
    if (!data) return clear(box, loadingState('불러오는 중…'));
    let it = findItem(curId);
    if (!it) { it = queue()[0]; curId = it?.id || null; }
    if (!it) {
        return clear(box, emptyState('지금은 확인해 주실 것이 없어요', { label: '답한 것 보기', onClick: () => { filter = 'done'; setMode('list'); } }));
    }
    const at = queue().findIndex(x => x.id === it.id);
    const a = it.todo ? null : it.answer;
    const isDecide = it.id.startsWith('d-');
    const memo = el('input.asks-memo', { type: 'text', maxLength: 300, value: it.answer?.memo || '',
        placeholder: a?.status === 'fail' ? '어떻게 안 됐는지 한 줄 — Enter 로 저장하고 다음' : '메모 한 줄 (선택)',
        onkeydown: async e => {
            if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;   // 한글 조합 중 Enter 는 건너뜀
            e.preventDefault();
            if (a) { await send(it.id, isDecide ? { choice: a.choice - 1, memo: memo.value } : { status: a.status, memo: memo.value }); refresh(); goNext(); }
        } });
    const answer = async body => {
        if (!await send(it.id, { ...body, memo: memo.value })) return;
        refresh();
        if (body.status === 'fail') { render(); requestAnimationFrame(() => winBody.querySelector('.asks-memo')?.focus()); return; }
        goNext();
    };
    const prev = el('button.btn.small', { type: 'button', disabled: !back.length, title: '앞에 본 항목으로', onclick: () => {
        curId = back.pop(); render(); } }, '← 앞');
    const acts = a
        ? [el('span', { className: `asks-done ${isDecide ? 'ok' : a.status}` }, isDecide ? `✓ ${a.choice_text}` : a.status === 'ok' ? '✓ 됨' : '! 안 됨'),
            el('span.asks-when', whenLabel(a.at)),
            el('button.btn.small', { type: 'button', onclick: async () => { if (await send(it.id, { status: 'clear' })) { refresh(); render(); } } }, '답 바꾸기'),
            el('span.asks-gap'), prev,
            el('button.btn.small.primary', { type: 'button', onclick: async () => {
                if (memo.value !== (it.answer?.memo || '')) await send(it.id, isDecide ? { choice: a.choice - 1, memo: memo.value } : { status: a.status, memo: memo.value });
                refresh(); goNext(); } }, '다음 →')]
        : isDecide
            ? [el('span.asks-gap'), prev, el('button.btn.small', { type: 'button', onclick: () => { if (!skipped.includes(it.id)) skipped.push(it.id); goNext(); } }, '건너뛰기')]
            : [el('button.btn.primary', { type: 'button', onclick: () => answer({ status: 'ok' }) }, '✓ 됨'),
                el('button.btn', { type: 'button', onclick: () => answer({ status: 'fail' }) }, '! 안 됨'),
                el('span.asks-gap'), prev,
                el('button.btn.small', { type: 'button', title: '나중에 보기 (맨 뒤로)', onclick: () => {
                    const i = skipped.indexOf(it.id);
                    if (i >= 0) skipped.splice(i, 1);
                    skipped.push(it.id);
                    goNext(); } }, '건너뛰기')];
    const all = [...data.decisions, ...data.checks];            // 파일 차례 그대로 — 답해도 번호가 안 바뀜
    const doneN = all.filter(x => !x.todo).length;
    const scr = isDecide ? null : screenFor(it);
    const inSec = isDecide ? [] : data.checks.filter(c => c.section === it.section);
    clear(box, el('div.asks-card',
        el('div.asks-prog', { title: `${all.length}개 중 ${doneN}개 답함` }, el('span', { style: `width:${Math.round(doneN / Math.max(1, all.length) * 100)}%` })),
        el('div.asks-where',
            `${all.indexOf(it) + 1} / ${all.length}`, at >= 0 ? '' : ' · 답한 항목',
            ' · ', isDecide ? '여쭐 것' : `${sectionNo(it)}. ${it.section}`,
            isDecide ? '' : ` (${inSec.indexOf(it) + 1}/${inSec.length})`,
            scr ? el('button.btn.small.asks-go', { type: 'button', title: '창은 그대로 두고 그 화면으로 가요', onclick: scr.open }, `↗ ${scr.label} 화면 열기`) : null),
        el('div.asks-title', isDecide ? it.question : it.title, it.tag ? el('span.asks-tag', it.tag) : null,
            it.changed ? el('span.asks-tag.warn', '고쳤어요 · 다시 봐 주세요') : null),
        !isDecide && it.about ? el('div.asks-about', it.about) : null,   // 12-11 어디서·무슨 기능 한 줄
        isDecide ? (it.note ? el('div.asks-text.open', it.note) : null) : stepList(it),
        isDecide ? el('div.asks-choices', it.choices.map((c, i) => el('button', {
            type: 'button', className: `chip${a && a.choice === i + 1 ? ' on' : ''}`, onclick: () => answer({ choice: i }),
        }, c.label, c.recommended ? el('span.asks-rec', '권함') : null))) : null,
        memo,
        el('div.asks-acts', acts)));
}

export async function openAsks() {
    recent.clear();
    win.hidden = false;
    tab = 'check';
    mem.set(KEY_OPEN, '1');
    mem.set(KEY_SEEN, String(Date.now()));
    item.classList.remove('due');
    setFold(false);
    curId = curId || mem.get('desk.asks.cur');
    render();
    try {
        data = await api.get('/api/asks');
    } catch (e) {
        clear(winBody, errorState(e.message || '목록을 불러오지 못했어요', () => openAsks()));
        return;
    }
    if (data.off) {
        tabs.hidden = true;
        clear(winBody, emptyState('개발자 모드에서만 쓰는 기능이에요'));
        return;
    }
    tabs.hidden = false;
    render();
}

function closeAsks() {
    win.hidden = true;
    mem.set(KEY_OPEN, null);
    refresh();
}

refresh();
setInterval(refresh, 10 * 60 * 1000);
// 개발자 모드를 방금 켰을 때(설정 '지금 버전' 7번) 10분을 기다리지 않고 바로 숫자를 받음
let wasDev = document.body.classList.contains('dev');
new MutationObserver(() => {
    const dev = document.body.classList.contains('dev');
    if (dev && !wasDev) refresh();
    wasDev = dev;
}).observe(document.body, { attributes: true, attributeFilter: ['class'] });

// 앱을 다시 켜거나 새로 고쳐도 열려 있던 창은 그대로(개발자 모드일 때만)
if (mem.get(KEY_OPEN) && document.body.classList.contains('dev')) openAsks();
else if (mem.get(KEY_OPEN)) setTimeout(() => { if (document.body.classList.contains('dev')) openAsks(); }, 3000);
