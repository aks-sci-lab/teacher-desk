// 📥 업무 수신함: 쿨메신저·에듀파인·직접 입력 → 날짜·마감 추출 → 분류 → 일정
import { api } from '../api.js';
import { el, clear, toast, guarded, dayLabel, debounce, catBadge, srcBadge, todayIso, parseIso, ddayInfo, markDates, modal, WD, CATEGORIES, SOURCE_NAMES, askConfirm, whenLabel } from '../ui.js';
import { icon } from '../icons.js';
import { registerView, openTab, pinTab, refreshSide, findTab, setBadge, emit, on, openPopup, showTabWhere } from '../shell.js';
import { loadState, store } from '../store.js';
import { startFormChat } from '../aidock.js';

let filter = { status: 'active', source: '' };
let items = [];
// 골라서 지우기 (목록 위 🗑 → 고르기 → [n건 지우기])
let pickMode = false;
const picked = new Set();

export async function loadItems() {
    const q = new URLSearchParams({ status: filter.status });
    if (filter.source) q.set('source', filter.source);
    items = await api.get(`/api/items?${q}`);
    return items;
}

export const collectNow = guarded(async () => {
    toast('수집을 시작합니다…');
    const s = await api.post('/api/collect');
    toast(s.sources.length
        ? `수집 완료: 새 항목 ${s.items}건, 일정 ${s.events}건${s.errors.length ? ` (문제 ${s.errors.length}건 — 오른쪽 아래 '기록' 참고)` : ''}`
        : '수집할 폴더가 없습니다. 설정에서 폴더를 지정하세요.', s.errors.length ? 'error' : 'info', 6000);
    emit('data-changed');
});

// 체크 = 이 메시지의 일정을 달력·브리핑에 등록 (체크를 풀면 빠짐, 일정 자체는 남음)
const setRegistered = guarded(async (id, on) => {
    await api.patch(`/api/items/${id}`, { registered: on });
    toast(on ? '일정을 달력에 넣었습니다' : '일정을 달력에서 뺐습니다');
    emit('data-changed');
    findTab(`item-${id}`)?.rerender();
});

// ---------------------------------------------------------------- 목록 패널
function renderSide(body, actions) {
    actions.append(
        el('button.icon-btn', { title: '직접 붙여넣기', onclick: openPaste }, icon('plus')),
        el('button.icon-btn', { title: '지금 수집', onclick: collectNow }, icon('refresh')),
        el('button.icon-btn', { title: pickMode ? '고르기 끝내기' : '골라서 지우기', className: pickMode ? 'icon-btn on' : 'icon-btn',
            onclick: () => { pickMode = !pickMode; picked.clear(); refreshSide(); } }, icon('trash')));
    const chip = (key, value, label) => el('button.chip', {
        className: filter[key] === value ? 'chip on' : 'chip',
        onclick: guarded(async () => { filter[key] = value; await loadItems(); refreshSide(); }),
    }, label);
    body.append(
        el('div.filters', chip('status', 'active', '진행 중'), chip('status', 'done', '완료'), chip('status', 'archived', '보관'), chip('status', 'all', '전체')),
        el('div.filters', chip('source', '', '받은 자료 전체'), chip('source', 'cool', '쿨메신저 받음'), chip('source', 'cool_sent', '쿨메신저 보냄'), chip('source', 'edufine', '공문'), chip('source', 'paste', '직접')));
    const unread = items.filter(it => it.status === 'new');
    if (unread.length) {
        const label = [filter.source && (SOURCE_NAMES[filter.source] || filter.source), `안 읽은 ${unread.length}건`].filter(Boolean).join(' ');
        body.append(el('div.row', { style: 'padding: 2px 4px 6px' },
            el('button.btn.small', { title: '지금 목록에 보이는 안 읽은 항목만 읽음으로 바꿉니다. 일정 등록·완료 처리는 바뀌지 않습니다.',
                onclick: guarded(async () => {
                    if (!(await askConfirm(`${label}을 모두 읽음으로 바꿀까요?\n(일정 등록·업무 완료는 바뀌지 않고, 이후 새로 도착한 자료는 안 읽음으로 남습니다)`, { title: '모두 읽음으로', ok: '읽음으로' }))) return;
                    const r = await api.post('/api/items/mark-read', { ids: unread.map(it => it.id) });
                    toast(`${r.marked}건을 읽음으로 바꿨습니다`);
                    await loadItems();
                    refreshSide();
                    emit('data-changed');
                }) }, `${unread.length}건 모두 읽음`)));
    }
    if (pickMode) {   // 고르기 줄: 몇 건 골랐는지 · 모두 고르기 · 지우기 · 취소
        const deleteNow = guarded(async () => {
            if (!picked.size) return toast('지울 항목을 먼저 고르세요');
            if (!(await askConfirm(`고른 ${picked.size}건을 지울까요?\n각 항목의 일정 후보도 함께 지워지고, 되돌릴 수 없습니다.\n(같은 파일·쪽지를 다시 가져오지는 않습니다)`, { title: '고른 자료 지우기', ok: '지우기', danger: true }))) return;
            const r = await api.post('/api/items/delete', { ids: [...picked] });
            toast(`${r.deleted}건을 지웠습니다`);
            pickMode = false;
            picked.clear();
            await loadItems();
            refreshSide();
            emit('data-changed');
        });
        body.append(el('div.pick-bar',
            el('span', `${picked.size}건 고름`),
            el('button.btn.small', { onclick: () => { (picked.size === items.length ? picked.clear() : items.forEach(it => picked.add(it.id))); refreshSide(); } },
                picked.size === items.length && items.length ? '모두 풀기' : '모두 고르기'),
            el('button.btn.small.danger', { onclick: deleteNow, disabled: !picked.size }, icon('trash'), `${picked.size}건 지우기`),
            el('button.btn.small', { onclick: () => { pickMode = false; picked.clear(); refreshSide(); } }, '취소')));
    }
    const list = el('ul.list');
    if (!items.length) {
        list.append(el('li.empty', filter.status === 'active'
            ? '처리할 항목이 없습니다. 위의 + 로 메시지를 붙여넣거나 ↻ 로 수집하세요.' : '항목이 없습니다.'));
    }
    for (const it of items) {
        const togglePick = () => { picked.has(it.id) ? picked.delete(it.id) : picked.add(it.id); refreshSide(); };
        list.append(el('li', {
            className: ['reg', it.status === 'new' && 'unread', !pickMode && findTab(`item-${it.id}`) && 'on', pickMode && picked.has(it.id) && 'picked'].filter(Boolean).join(' '),
            onclick: pickMode ? togglePick : () => openItem(it.id),
        },
        pickMode
            ? el('input.pick', { type: 'checkbox', checked: picked.has(it.id), title: '삭제할 항목으로 고르기 (체크한 항목을 아래 [지우기]로 지웁니다)', 'aria-label': '삭제할 항목으로 고르기',
                onclick: e => e.stopPropagation(), onchange: togglePick })
            : null,
        !pickMode && el('button.row-del', { title: '이 항목 지우기', onclick: guarded(async e => {
            e.stopPropagation();
            if (!(await askConfirm(`「${it.title}」을(를) 지울까요?\n일정 후보도 함께 지워지고, 되돌릴 수 없습니다.`, { title: '자료 지우기', ok: '지우기', danger: true }))) return;
            await api.del(`/api/items/${it.id}`);
            closeItemTabs(it.id);
            await loadItems();
            refreshSide();
            emit('data-changed');
        }) }, icon('trash')),
        el('div.body',
            // 0.6.52 맨 위 줄: 어디서(출처) · 누가(보낸 사람) · 언제 — 메일 프로그램처럼 보낸 사람을 먼저
            el('div.from-row', srcBadge(it.source), whoInline(it.who, it.source === 'edufine'), el('span.when', whenLabel(it.received_at))),
            el('span.ttl', it.title),
            (it.ai_line || it.preview) && el('span', { className: it.ai_line ? 'ai-line' : 'ai-line preview' }, it.ai_line || it.preview),
            el('span.meta', catBadge(it.category),
                // 달력에 넣기: 예전 체크 칸은 '고르기'로 헷갈려서 글자 단추로 (0.6.20). 일정이 있는 자료에만
                !pickMode && (it.event_count || it.registered) ? el('button', {
                    className: `cal-chip${it.registered ? ' on' : ''}`, 'aria-pressed': it.registered ? 'true' : 'false',
                    title: it.registered ? '달력·브리핑에 들어가 있습니다. 누르면 뺍니다' : `누르면 일정 ${it.event_count}건을 달력·브리핑에 넣습니다 (자료는 그대로)`,
                    onclick: e => { e.stopPropagation(); setRegistered(it.id, !it.registered); },
                }, icon('calendar'), it.registered ? `달력에 있음 ${it.event_count || ''}`.trim() : `달력에 넣기 ${it.event_count}`) : null,
                it.next_deadline && el('span.dl', `마감 ${dayLabel(it.next_deadline)}`)))));
    }
    body.append(el('p.small.muted', { style: 'margin: 6px var(--pad)' }, '[달력에 넣기]를 누른 자료의 일정만 달력·브리핑에 들어갑니다.'), list);
}

// 보낸 사람 (보낸 쪽지는 받는 사람): 목록 한 줄용. '이창헌(이창헌)' 은 서버에서 한 번만으로 정리됨
function whoInline(who, compact = false) {
    if (!who) return null;   // 직접 입력·보낸 사람 칸이 없는 자료는 출처만
    return el('span.who', { title: `${who.role === 'to' ? '받는 사람' : '보낸 사람'}: ${who.name}${who.detail ? ` (${who.detail})` : ''}` },
        who.role === 'to' && el('span.who-lbl', { 'aria-label': '받는 사람' }, '→'),   // 좁은 목록이라 화살표만 (마우스를 올리면 '받는 사람')
        el('b.who-name', who.name),
        // 공문은 기관 이름이 길어 목록에서는 기관만 (부서는 마우스를 올리면·열어 보면)
        who.detail && !compact && el('span.who-detail', who.detail));
}

// 열어 본 화면의 보낸 사람 줄: 이름 첫 글자 동그라미 + 이름(굵게) + 부서·직위
const stripWhoLine = body => (body || '').replace(/\n*\((?:보낸|받는) 사람:\s*[^\n]*\)\s*$/, '');

function whoBlock(it) {
    const who = it.who;
    if (!who) return null;
    const to = who.role === 'to';
    return el('div.item-from',
        el('span', { className: `who-avatar${to ? ' to' : ''}${it.source === 'edufine' ? ' org' : ''}`, 'aria-hidden': 'true' }, to ? '→' : who.name.slice(0, 1)),
        el('div.who-text',
            el('span.who-lbl', to ? '받는 사람 (내가 보낸 쪽지)' : '보낸 사람'),
            el('span.who-line', el('b.who-name', who.name), who.detail && el('span.who-detail', who.detail))));
}

// ---------------------------------------------------------------- 분석 결과 미리보기 (붙여넣기 화면)
function analysisPreview(a) {
    return el('div',
        el('h2', '분석 결과 미리보기'),
        el('div.row', catBadge(a.category), el('b', a.title)),
        a.summary.length ? el('ul.summary', a.summary.map(s => el('li', s))) : null,
        el('h2', `찾은 일정 ${a.events.length}건`),
        a.events.length
            ? el('div', a.events.map(e => el('div', { className: `ev ${e.kind}` },
                el('span.when', (e.kind === 'deadline' ? '마감 ' : '') + dayLabel(e.date) + (e.end_date ? `~${dayLabel(e.end_date, false)}` : '') + (e.time ? ` ${e.time}` : '')),
                catBadge(e.category), el('span', e.text))))
            : el('p.muted', '날짜를 찾지 못했습니다. 저장한 뒤 일정을 직접 추가할 수 있습니다.'),
        a.doc_numbers.length ? el('p.small.muted', `문서번호: ${a.doc_numbers.join(', ')}`) : null);
}

export function openPaste() {
    openPopup({
        id: 'paste', title: '＋ 붙여넣기',
        render(pane, tab) {
            const src = el('select', ['paste', 'cool', 'edufine'].map(s => el('option', { value: s }, SOURCE_NAMES[s])));
            const title = el('input', { type: 'text', placeholder: '비워 두면 첫 줄이 제목이 됩니다' });
            const preview = el('div');
            const area = el('textarea', { rows: 14, placeholder: '쿨메신저 메시지나 공문 내용을 복사해 붙여넣으세요' });
            const analyze = debounce(guarded(async () => {
                if (!area.value.trim()) return clear(preview);
                clear(preview, analysisPreview(await api.post('/api/analyze', { text: area.value })));
            }), 400);
            area.addEventListener('input', analyze);
            pane.append(
                el('h1', '메시지·공문 붙여넣기'),
                el('p.sub', '날짜·마감·시각을 자동으로 찾아 일정으로 만듭니다. 내용은 이 PC 에만 저장됩니다.'),
                el('div.grid2', el('label.field', el('span', '출처'), src), el('label.field', el('span', '제목 (선택)'), title)),
                el('label.field', el('span', '내용'), area),
                el('div.row', el('button.btn.primary', { onclick: guarded(async () => {
                    const it = await api.post('/api/items', { text: area.value, source: src.value, title: title.value });
                    toast(`수신함에 저장했습니다 (일정 ${it.events.length}건)`);
                    tab.close();
                    emit('data-changed');
                    openItem(it.id);
                }) }, '수신함에 저장')),
                preview);
            setTimeout(() => area.focus(), 0);
        },
    });
}

// ---------------------------------------------------------------- 항목 화면
// 0.6.134 쿨메신저 쪽지는 자세히 페이지 대신 💬 메신저에서 그 쪽지를 골라 보여 줌 (선생님 "이 페이지도 필요 없지 않을까").
// 공문·직접 넣은 자료·쿨메신저 받은 파일 폴더의 파일은 그대로 이 페이지.
export function openItem(id) {
    guarded(async () => {
        const it = await api.get(`/api/items/${id}`);
        if (it.memo) {
            // 0.6.200 목록은 그대로 두고 떠 있는 작은 쪽지 창으로 (메신저 칸을 열어 목록을 덮지 않음)
            const { openMemoNote } = await import('./messenger.js');
            await openMemoNote(it);
            emit('item-read', id);
            return;
        }
        openItemPage(id, it);
    })();
}

// 공문·직접 넣은 자료는 떠 있는 팝업으로 (수신함 화면으로 안 넘어감, 12-08 선생님 "찾기로 충분" → 수신함 화면 길 끊음)
function openItemPage(id, first) {
    const spec = {
        id: `item-${id}`, itemId: id, title: '…', refresh: true,
        render(pane, tab) {
            pane.append(el('p.muted', '불러오는 중…'));
            guarded(async () => {
                const it = first || await api.get(`/api/items/${id}`);
                first = null;
                tab.setTitle(it.title);
                clear(pane);
                renderItem(pane, tab, it);
                emit('item-read', id);
            })();
        },
    };
    return openPopup(spec);
}

// 쓰지 않음(12-08): 예전 수신함 화면의 탭으로 열기. 살릴 때 openItem 이 이 함수를 부르게 되돌리고, 수신함 화면(registerView)에 메뉴 단추(noMenu)를 다시 달 것
function openItemTab(id, first) {
    const pinnedId = `item-${id}`;
    const pinned = findTab(pinnedId);
    const tabId = pinned?.id === pinnedId ? pinnedId : 'item-preview';
    const spec = {
        id: tabId, itemId: id, title: '…', view: 'inbox', preview: tabId === 'item-preview', refresh: true,
        doc: { key: `item:${id}`, path: '', title: '수신함 문서' },
        render(pane, tab) {
            pane.append(el('p.muted', '불러오는 중…'));
            guarded(async () => {
                const it = first || await api.get(`/api/items/${id}`);
                first = null;   // 다시 그릴 때(새로 고침)는 새로 받음
                if (tab.spec !== spec) return;
                tab.setTitle(it.title);
                tab.setDoc?.({ key: `item:${id}`, path: '', title: it.title });
                clear(pane);
                renderItem(pane, tab, it);
                emit('item-read', id);
            })();
        },
    };
    return openTab(spec);
}

// 보고서 초안의 할 작업: 「제목」 보고서 작성 (기한: AI 요약의 마감, 없으면 일정의 마감 날짜)
export function reportTask(it) {
    const text = (it.ai && it.ai.text) || '';
    const m = text.match(/(?:마감\s*기한|날짜·기한)\s*[:：]\s*(.+)/);
    let due = m && !/^(없음|모름|-)\.?$/.test(m[1].trim()) ? m[1].trim() : '';
    if (!due) {
        const d = (it.events || []).find(e => e.kind === 'deadline' && !e.done);
        if (d) due = d.date;
    }
    return `「${it.title}」 보고서 작성${due ? ` (기한: ${due})` : ''}`.slice(0, 300);
}

function closeItemTabs(id) {
    const itemTabId = `item-${id}`;
    const pinned = findTab(itemTabId);
    if (pinned?.id === itemTabId) pinned.close();
    const preview = findTab('item-preview');
    if (preview && String(preview.itemId) === String(id)) preview.close();
}

function renderItem(pane, tab, it) {
    const patch = guarded(async change => {
        await api.patch(`/api/items/${it.id}`, change);
        emit('data-changed');
        tab.rerender();
    });
    const catSel = el('select.quiet', { title: '분류 바꾸기', onchange: e => patch({ category: e.target.value }) },
        CATEGORIES.map(c => el('option', { value: c, selected: c === it.category }, c)));

    // 제목: 글자로 크게, ✎ 를 누르면 고치기
    const titleBox = el('div.item-title');
    const showTitle = () => clear(titleBox,
        el('h1', it.title),
        el('button.icon-btn', { title: '제목 고치기', onclick: editTitle }, icon('edit')));
    const editTitle = () => {
        const input = el('input', { type: 'text', value: it.title,
            onkeydown: e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = it.title; input.blur(); } },
            onblur: () => (input.value.trim() && input.value !== it.title ? patch({ title: input.value.trim() }) : showTitle()) });
        clear(titleBox, input);
        input.focus();
        input.select();
    };
    showTitle();

    const pinned = tab.id === `item-${it.id}`;
    const actions = el('div.item-actions',
        !pinned && el('button.btn', { title: '이 항목을 고정된 탭으로 남겨 둡니다', onclick: () => {
            if (pinTab(tab.id, `item-${it.id}`) === tab) tab.rerender();
        } }, icon('pin'), '고정'),
        it.registered
            ? el('button.btn.ok', { onclick: () => patch({ registered: false }), title: '누르면 이 메시지의 일정을 달력·브리핑에서 뺍니다' }, icon('check'), '달력에 넣음')
            // 0.6.134 일정 후보가 없으면 단추를 숨김 (선생님 2026-12-04: 답장 속 원글 날짜 때문에 넣으라는 것처럼 보임). ＋ 일정 추가 뒤에는 나타남
            : it.events.length > 0 && el('button.btn.primary', { onclick: () => patch({ registered: true }), title: '이 메시지의 일정을 달력·브리핑에 넣습니다' }, icon('calendar'), '달력에 넣기'),
        it.status !== 'done'
            ? el('button.btn', { onclick: () => patch({ status: 'done' }) }, icon('check'), '처리 완료')
            : el('button.btn', { onclick: () => patch({ status: 'read' }) }, '↺ 다시 진행 중으로'),
        it.status !== 'archived' && el('button.btn', { onclick: () => patch({ status: 'archived' }) }, icon('archive'), '보관'),
        // 0.6.83 공문으로 보고서 초안: 공문을 본 채로 오른쪽 AI 채팅창을 열어 바로 작성·양식 채우기
        ['edufine', 'cool', 'paste'].includes(it.source) && el('button.btn', { title: '이 공문을 보면서 오른쪽 AI 채팅창에서 보고서 초안을 쓰거나 양식을 채웁니다',
            onclick: () => startFormChat({ useScreen: true, prompt: `${reportTask(it)} — 지금 보고 있는 공문을 참고해서 작성해 줘. 양식이 필요하면 끌어다 놓을게.` }) }, '📝 보고서 초안'),
        el('button.btn.danger', { title: '이 항목과 일정 지우기', onclick: guarded(async () => {
            if (!(await askConfirm('이 항목과 일정을 지울까요?', { title: '항목 지우기', ok: '지우기', danger: true }))) return;
            await api.del(`/api/items/${it.id}`);
            closeItemTabs(it.id);
            if (tab.popup) tab.close();
            emit('data-changed');
        }) }, icon('trash'), '삭제'));

    const head = el('header.item-head',
        el('div.item-kicker', srcBadge(it.source), catSel, el('span', `받은 때 ${whenLabel(it.received_at)}`)),
        titleBox, whoBlock(it), actions);

    // ---- 일정 후보 (내용 아래)
    const open = it.events.filter(e => !e.done).length;
    const evSec = el('section.item-sec',
        el('div.sec-head',
            el('h2', it.registered ? '일정' : '일정 후보', el('span.count', it.events.length)),
            it.events.length > 0 && (it.registered
                ? el('span.pill.ok', '달력·브리핑에 들어감')
                : el('span.pill.warn', '아직 달력에 넣지 않음')),
            el('span.spacer'),
            el('button.btn.small', { onclick: guarded(async () => {
                await api.post('/api/events', { item_id: it.id, date: todayIso(), kind: 'event', category: it.category, text: it.title });
                emit('data-changed');
                tab.rerender();
            }) }, icon('plus'), '일정 추가')),
        it.events.length
            ? el('div.evcs', it.events.map(e => eventCard(e, it, tab)))
            : el('p.muted', '글에서 날짜를 찾지 못했습니다. 필요하면 ＋ 일정 추가로 직접 넣으세요.'),
        !it.registered && open > 0 && el('p.small.muted', '맞으면 위의 [달력에 넣기]를 누르세요. 틀린 것은 ✎ 고치기·지우기, 끝난 일정은 오른쪽 체크 칸(끝냄).'));

    // ---- 내용 요약
    const rules = it.summary.length
        ? el('ul.item-summary', it.summary.map(s => el('li', markDates(s))))
        : el('p.muted', '요약할 줄을 찾지 못했습니다. 원문 보기로 확인하세요.');
    const a = it.ai || {};
    // AI 요약이 최신으로 있으면 그것을 먼저 보이고, 규칙으로 뽑은 줄은 접어 둠 (AI 가 없거나 실패·예전 것이면 그대로 펼침)
    const aiFirst = store.settings.ai_enabled && a.text && !a.stale && !a.error && !a.running;
    // ---- 내용 (맨 위, 이 화면의 중심): AI 요약 → 원문 글 → (접어 둔) 규칙 요약
    const BODY_PREVIEW = 1500;
    // 끝의 '(보낸 사람: …)' 줄은 위 보낸 사람 줄에 크게 나오므로 본문에서는 뺌 (원문 보기에는 그대로)
    const bodyText = (it.who ? stripWhoLine(it.body) : it.body || '').trim();
    const bodyBox = el('div.item-body');
    const showBody = full => clear(bodyBox, markDates(full ? bodyText : bodyText.slice(0, BODY_PREVIEW)),
        bodyText.length > BODY_PREVIEW && el('button.btn.small.link', { onclick: () => showBody(!full) },
            full ? '접기' : `… 전체 보기 (${bodyText.length.toLocaleString()}자)`));
    showBody(false);
    const sumSec = el('section.item-sec.content-sec',
        el('div.sec-head', el('h2', '내용'), el('span.spacer'),
            el('button.btn.small', { onclick: () => openOriginal(it) }, icon('doc'), '원문 보기')),
        aiSummaryBox(it, tab),
        bodyText ? bodyBox : el('p.muted', '글자가 없습니다. 원문 보기로 확인하세요.'),
        aiFirst || bodyText ? el('details.rule-sum', el('summary.small.muted', '기본 요약 (날짜·마감을 규칙으로 뽑은 줄) 보기'), rules) : rules);

    // ---- 오른쪽: 원문·파일·문서번호·관련 항목·사진
    const f = it.file;
    const side = el('aside.item-side',
        el('section.card.info',
            el('h3', '원문'),
            el('div.info-btns',
                el('button.btn', { onclick: () => openOriginal(it, { text: true }) }, icon('doc'), `추출한 글자 (${it.body.length.toLocaleString()}자)`),
                f && f.preview && el('button.btn', { onclick: () => openOriginal(it) }, icon('doc'), '원본 서식 보기'),
                f && f.can_open && el('button.btn', { onclick: () => openFile(it) }, icon('open'), '원본 프로그램으로 열기')),
            f && el('div.kv', el('span', '파일'), el('span.path', { title: it.file_path }, f.name)),
            it.doc_numbers.length > 0 && el('div.kv', el('span', '문서번호'), el('span', it.doc_numbers.map(n => el('span.tag', n))))),
        it.related.length > 0 && el('section.card.info',
            el('h3', '관련 항목 (같은 문서번호)'),
            el('ul.list.compact', it.related.map(r => el('li', { onclick: () => openItem(r.id) },
                el('span.ttl', r.title), el('span.meta', srcBadge(r.source), whenLabel(r.received_at)))))),
        it.images && it.images.length > 0 && el('section.card.info', el('h3', `사진 ${it.images.length}장`), imageGrid(it)),
        // 0.6.36 받은 첨부가 업무 폴더 어디로 분류됐는지
        it.attach_files && it.attach_files.length > 0 && el('section.card.info',
            el('h3', `받은 첨부 ${it.attach_files.length}개 · 업무 폴더`),
            el('ul.list.compact', it.attach_files.map(f => el('li',
                el('span.ttl', { title: f.path }, `📁 ${f.where}`),
                el('span.meta', f.how === 'AI' ? 'AI 분류' : f.how === '낱말' ? '낱말로 분류' : f.how,
                    ' ', f.exists ? el('button.btn.small', { onclick: guarded(async () => {
                        await api.post(`/api/attach-files/${f.id}/open`);
                    }) }, '폴더 열기') : el('span.muted', '(그 자리에 없음)')))))));

    pane.append(el('div.item-view', head, el('div.item-grid', el('div.item-main', sumSec, evSec), side)));
}

// 이 항목의 AI 요약 (이 PC 의 LM Studio, 원문은 그대로 두고 따로 보여 줌).
// 자동 요약이 켜져 있으면 새 항목은 뒤에서 저절로 만들고, 연 항목은 맨 앞으로 끌어올림
const askedAi = new Set();
function aiSummaryBox(it, tab) {
    if (!store.settings.ai_enabled) return null;
    const a = it.ai || {};
    const auto = store.settings.ai_auto_item !== false;
    const again = () => { setTimeout(() => { if (tab.pane.isConnected) tab.rerender(); }, 3000); };   // 끝났는지 몇 초마다 확인
    const start = (force = false) => guarded(async () => {
        await api.post(`/api/items/${it.id}/ai-summary`, { force });
        tab.rerender();
    });
    if (a.running) {
        again();
        // 0.5.99 긴 자료는 조각으로 나눠 읽은 뒤 합침: 몇 번째 조각인지 보임
        const part = Array.isArray(a.part) && a.part[1] ? ` 긴 자료라 나눠 읽는 중 (${Math.min(a.part[0] + 1, a.part[1])}/${a.part[1]}단계)…` : '';
        return el('div.ai-item-sum', el('span.spin'), ' AI 가 이 항목을 요약하는 중…' + part + ' (이 PC 에서 돌아 20~30초, 길면 몇 분 걸립니다. 다른 화면을 써도 됩니다)');
    }
    if (a.queued) {
        again();
        return el('div.ai-item-sum', el('span.spin'), a.queued > 1 ? ` AI 요약 차례를 기다리는 중 (앞에 ${a.queued - 1}건)…` : ' AI 요약을 곧 시작합니다…');
    }
    if (a.error) {
        return el('div.ai-item-sum.bad', el('p', `AI 요약 실패: ${a.error}`),
            el('button.btn.small', { onclick: start(true) }, '다시 요약'));
    }
    if (a.text) {
        return el('div.ai-item-sum',
            el('div.ai-item-head', el('b', 'AI 요약'), el('span.muted.small', `${a.at || ''} · 틀릴 수 있으니 중요한 날짜·숫자는 원문 확인`),
                el('span.spacer'), el('button.btn.small', { onclick: start(true) }, '다시 요약')),
            a.stale && el('p.small', { style: 'color: var(--warn)' }, '원문이 바뀐 뒤에 만든 요약이 아닙니다. 다시 요약을 눌러 갱신하세요.'),
            el('div.ai-item-text', a.text));
    }
    if (auto && !askedAi.has(it.id)) {   // 아직 없으면 이 항목을 맨 앞에 세우고 곧 결과를 보여 줌
        askedAi.add(it.id);
        api.post(`/api/items/${it.id}/ai-summary`, {}).then(r => { if (r.started && tab.pane.isConnected) tab.rerender(); }).catch(() => {});
        return el('div.ai-item-sum', el('span.spin'), ' AI 요약을 준비하는 중…');
    }
    return el('div.ai-item-sum', el('button.btn.small', { onclick: start(false) }, icon('spark'), 'AI 로 요약하기'),
        el('span.muted.small', ' 이 항목 하나만, 이 PC 의 AI 로 요약합니다 (원문은 그대로).'));
}

// 일정 후보 한 줄 (사용자 지적: 카드가 커서 비효율): 날짜·시각·D-day | 내용·분류 | 원문 한 줄 | 끝냄·고치기·지우기
function eventCard(e, it, tab) {
    const card = el('div', { className: `evc ${e.kind}${e.done ? ' done' : ''}` });
    const save = guarded(async change => {
        await api.patch(`/api/events/${e.id}`, change);
        emit('data-changed');
        tab.rerender();
    });
    const short = iso => { const d = parseIso(iso); return `${d.getMonth() + 1}.${d.getDate()}(${WD[d.getDay()]})`; };
    // 마감 기간은 끝 날짜까지 남은 날, 행사 기간은 진행 중이면 '진행 중'
    const today = todayIso();
    const dd = e.end_date && e.date <= today && today <= e.end_date && e.kind !== 'deadline'
        ? { label: '진행 중', cls: 'soon' } : ddayInfo(e.kind === 'deadline' && e.end_date ? e.end_date : e.date);
    const time = e.time ? (e.kind === 'deadline' ? `${e.time}까지` : e.time) : (e.kind === 'deadline' ? '까지' : '');
    const ctx = e.context;
    const view = () => clear(card,
        el('div.evc-when',
            el('span.md', short(e.date) + (e.end_date ? `~${short(e.end_date)}` : '')),
            time && el('span.evc-time', time),
            !e.done && el('span', { className: `dday ${dd.cls}` }, dd.label)),
        el('div.evc-body',
            el('div.evc-top',
                el('span', { className: `kind ${e.kind}` }, e.kind === 'deadline' ? '마감' : '일정'),
                el('span.evc-text', e.text),
                catBadge(e.category),
                e.source === 'ai' && el('span.ai-mark', { title: '브리핑 AI 요약에서 찾은 일정입니다' }, icon('spark'), 'AI')),
            ctx && el('button.evc-ctx', { title: [ctx.before, ctx.line, ctx.after].filter(Boolean).join('\n') + '\n\n누르면 원문에서 이 줄을 보여 줍니다',
                onclick: () => openOriginal(it, { line: ctx.index }) }, el('span.c-from', '원문'), markDates(ctx.line))),
        el('div.evc-tools',
            el('label.evc-done', { title: '끝난 일정으로 표시' },
                el('input', { type: 'checkbox', checked: !!e.done, onchange: ev => save({ done: ev.target.checked }) }), '끝냄'),
            el('button.icon-btn', { title: '고치기', onclick: edit }, icon('edit')),
            el('button.icon-btn', { title: '이 일정 지우기', onclick: guarded(async () => {
                await api.del(`/api/events/${e.id}`);
                emit('data-changed');
                tab.rerender();
            }) }, icon('trash'))));
    const edit = () => {
        const f = {
            date: el('input', { type: 'date', value: e.date }),
            time: el('input', { type: 'time', value: e.time || '' }),
            kind: el('select', el('option', { value: 'deadline', selected: e.kind === 'deadline' }, '마감'),
                el('option', { value: 'event', selected: e.kind === 'event' }, '일정')),
            category: el('select', CATEGORIES.map(c => el('option', { value: c, selected: c === e.category }, c))),
            text: el('input', { type: 'text', value: e.text }),
        };
        clear(card,
            el('div.evc-edit',
                el('label.field', el('span', '날짜'), f.date),
                el('label.field', el('span', '시각'), f.time),
                el('label.field', el('span', '종류'), f.kind),
                el('label.field', el('span', '분류'), f.category),
                el('label.field.wide', el('span', '내용'), f.text),
                el('div.row',
                    el('button.btn.primary.small', { onclick: () => save({ date: f.date.value, time: f.time.value || null, kind: f.kind.value, category: f.category.value, text: f.text.value }) }, '저장'),
                    el('button.btn.small', { onclick: view }, '취소'))));
        f.text.focus();
    };
    view();
    return card;
}

// 첨부파일은 PDF로 원래 서식, 일정의 원문 줄을 누르면 추출한 글자로.
function openOriginal(it, opts = {}) {
    const textBox = el('div.raw-text');
    let n = -1;
    let target = null;
    for (const raw of it.body.split('\n')) {
        const line = raw.replace(/\s+$/, '');
        if (!line.trim()) { textBox.append(el('div.rl.blank')); continue; }
        n += 1;
        const row = el('div.rl', markDates(line));
        if (n === opts.line) { row.classList.add('hl'); target = row; }
        textBox.append(row);
    }
    const body = el('div.raw-wrap', textBox);
    const f = it.file;
    let url = null;
    let request = 0;
    const release = () => {
        request += 1;
        if (url) {
            const previous = url;
            url = null;
            body.querySelector('iframe.pdf')?.remove();
            // PDF 보기가 주소를 쓰는 동안 해제하지 않도록 프레임을 먼저 분리.
            setTimeout(() => URL.revokeObjectURL(previous), 0);
        }
    };
    const showPdf = async () => {
        release();
        const current = request;
        clear(body, el('p.muted', f.pdf ? '원본을 여는 중…' : '이 PC에서 PDF로 변환 중… 최대 90초. 한글의 파일 접근 허용 창이 뜨면 확인해 주세요.'));
        seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === 1));
        try {
            const res = f.pdf ? await api.get(`/api/items/${it.id}/file`) : await api.post(`/api/items/${it.id}/preview`);
            const blob = await res.blob();
            if (request !== current || !body.isConnected) return;
            url = URL.createObjectURL(blob);
            clear(body, el('iframe.pdf', { src: url, title: '원본 서식' }));
        } catch (e) {
            if (request === current && body.isConnected) {
                clear(body, el('p', e.message), el('p.muted', '위의 [추출한 글자] 또는 [원본 프로그램으로 열기]로 확인할 수 있습니다.'));
            }
        }
    };
    const showText = () => {
        release();
        clear(body, textBox);
        seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', i === 0));
    };
    const seg = f && f.preview ? el('div.seg', el('button.on', { onclick: showText }, '추출한 글자'), el('button', { onclick: showPdf }, '원본 서식')) : null;
    modal({
        title: it.title, wide: true, body, onClose: release,
        actions: [
            seg,
            el('button.btn.small', { onclick: guarded(async () => { await navigator.clipboard.writeText(it.body); toast('원문을 복사했습니다'); }) }, icon('copy'), '복사'),
            f && f.can_open && el('button.btn.small', { onclick: () => openFile(it) }, icon('open'), '원본 프로그램으로 열기'),
        ],
    });
    if (f?.preview && !opts.text && opts.line === undefined) showPdf();
    else if (target) setTimeout(() => target.scrollIntoView({ block: 'center' }), 0);
}

const openFile = guarded(async it => {
    await api.post(`/api/items/${it.id}/open`);
    toast('원본 파일을 열었습니다 (작업 표시줄의 새 창을 확인하세요)');
});

// 쿨메신저 사진: 인터넷 주소는 바로, 쪽지 안 그림·PC 파일은 업무 데스크에서 받아 보여 줌. 누르면 크게
function imageGrid(it) {
    const grid = el('div.img-grid');
    for (const im of it.images) {
        const img = el('img', { alt: `사진 ${im.n + 1}`, loading: 'lazy', referrerPolicy: 'no-referrer',
            onclick: () => img.classList.toggle('big'),
            onerror: () => img.replaceWith(el('div.img-missing', '사진을 불러올 수 없습니다')) });
        grid.append(img);
        if (im.url) {
            img.src = im.url;
        } else {
            api.get(`/api/items/${it.id}/images/${im.n}`)
                .then(res => res.blob())
                .then(b => { img.src = URL.createObjectURL(b); })
                .catch(e => img.replaceWith(el('div.img-missing', e.message)));
        }
    }
    return grid;
}

// 수신함 메뉴를 누르면 오른쪽에도 수신함 것을: 열어 둔 자료가 있으면 그것, 없으면 안내 (예전 화면이 남아 헷갈리지 않게, 0.6.20)
function openInboxHome() {
    if (showTabWhere(t => String(t.id).startsWith('item-'))) return;
    openTab({ id: 'inbox-home', menu: true, title: '수신함', render(pane) {
        const n = store.state?.counts?.new_items || 0;
        pane.append(el('h1', '수신함'),
            el('p.sub', n ? `새로 받은 자료 ${n}건이 있습니다. 왼쪽 목록에서 자료를 누르면 여기에 열립니다.` : '왼쪽 목록에서 자료를 누르면 여기에 열립니다.'),
            el('div.row',
                el('button.btn', { onclick: () => openPaste() }, icon('plus'), '메시지·공문 붙여넣기'),
                el('button.btn', { onclick: () => collectNow() }, icon('refresh'), '지금 수집')));
    } });
}

// 0.6.146 선생님 "수신함 기능은 없어도 될거 같은데" → 결정 '위쪽 메뉴에서만 빼기': 쪽지는 왼쪽 💬 메신저, 새 쪽지·공문은 브리핑
// '새로 받은 자료' 칸에 뜨므로 위쪽 메뉴 단추는 없앰(noMenu). 지난 자료 전체 목록은 그 칸의 [전체 보기 ›]로 이 화면. 수집은 그대로
// 쓰지 않음(12-08, 선생님 "찾기로 충분"): 이 화면으로 부르는 길(브리핑 [전체 보기]·상태줄·쪽지·공문 열기)을 모두 끊어 둠. 지우지 않고 남김.
// 살릴 때: today-inbox.js [전체 보기]·main.js 상태줄을 showView('inbox') 로, openItem 이 쪽지는 showMemo·공문은 openItemTab 을 부르게
registerView({
    id: 'inbox', icon: '📥', label: '수신함', noMenu: true,
    renderSide,
    open: openInboxHome,
});

async function refresh() {
    await loadItems();
    const st = await loadState();
    setBadge('inbox', st.counts.new_items);
    refreshSide();
}

on('data-changed', guarded(refresh));
on('item-read', guarded(refresh));

export async function initInbox() {
    await loadItems();
}
