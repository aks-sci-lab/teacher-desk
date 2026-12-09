// 확인해 주실 것 (2026-12-09, 선생님 "나한테 응답이 필요한건 앱에다가 표시하고 응답도 자동으로 수집해")
// 개발자 모드에서만: 아래 상태 줄 '확인해 주실 것 N' → 팝업 하나에서 학교 PC 확인은 [됨]/[안 됨]+한 줄 메모,
// 여쭐 것(여러 안 중 고르기)은 선택지 단추로 답함. 답은 이 PC 의 data/asks-answers.json 에만 저장(desk/asks.py),
// 개발 쪽 Claude 가 앱 폴더 읽기로 가져감. 밖으로 보내지 않음.
import { api } from './api.js';
import { el, clear, modal, toast, whenLabel, loadingState, errorState, emptyState } from './ui.js';
import { statusItem, setStatus } from './statusbar.js';

const item = statusItem('asks', { dev: true, title: '확인해 주실 것 — 학교 PC 확인·여쭐 것에 답하기', onclick: () => openAsks() });
item.classList.add('sb-asks');
setStatus('asks', '확인해 주실 것');   // 숫자를 받기 전에도 빈 칸으로 숨지 않게

let data = null;
let filter = 'first';          // first(먼저 볼 것) · all(학교 PC 확인 전체) · done(답한 것)
const open = new Set();        // 펼친 항목(긴 설명)
const recent = new Set();      // 이 팝업에서 방금 답한 것: 메모를 쓸 수 있게 제자리에 남김
let focusId = null;            // '안 됨' 을 누른 줄: 다시 그린 뒤 메모 칸에 바로 글쇠를 둠

async function refresh() {
    try {
        data = await api.get('/api/asks');
    } catch {
        return;
    }
    const c = data.counts || {};
    const n = (c.urgent || 0) + (c.decisions || 0);
    setStatus('asks', data.off ? '확인해 주실 것' : `확인해 주실 것 ${n}`,
        data.off ? '' : `여쭐 것 ${c.decisions || 0} · 지금 꼭 볼 것 ${c.urgent || 0} · 학교 PC 확인 전체 ${c.checks || 0}`);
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

export async function openAsks() {
    const box = el('div.asks');
    recent.clear();
    const rerender = () => renderBody(box, rerender);
    modal({ title: '확인해 주실 것', body: box, size: 'wide', onClose: refresh });
    rerender();
    try {
        data = await api.get('/api/asks');
    } catch (e) {
        clear(box, errorState(e.message || '목록을 불러오지 못했어요', () => openAsks()));
        return;
    }
    if (data.off) {
        clear(box, emptyState('개발자 모드에서만 쓰는 기능이에요'));
        return;
    }
    rerender();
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
