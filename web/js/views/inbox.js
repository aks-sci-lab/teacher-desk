// 📥 업무 수신함: 쿨메신저·에듀파인·직접 입력 → 날짜·마감 추출 → 분류 → 일정
import { api } from '../api.js';
import { el, clear, toast, guarded, dayLabel, debounce, catBadge, srcBadge, todayIso, parseIso, ddayInfo, markDates, modal, WD, CATEGORIES, SOURCE_NAMES, askConfirm, whenLabel } from '../ui.js';
import { icon } from '../icons.js';
import { registerView, openTab, refreshSide, findTab, setBadge, emit, on, openPopup, showTabWhere } from '../shell.js';
import { loadState, store } from '../store.js';
import { itemActs, madeLine } from './itemacts.js';
import { openItemWin } from './itemwin.js';
import { markDatesIn, forgetDates } from './msgdates.js';
import { itemReader, aiSummary, openItemFile } from '../readable.js';
import { openOriginal, openFile, imageGrid } from './inbox-original.js';
import { undoToast } from '../undo.js';
import { josa } from '../josa.js';
import { openEventPop } from '../eventpop.js';
import { eventEditor } from './evcedit.js';
import { openDocument } from './fileview.js';
import { fileMark } from './msgcompose.js';

// 에듀파인에서 받은 파일 이름 앞 '(학교-123 (붙임1) 기관) ' → '붙임1 ' (desk/collect.py P_EDU_PREFIX 와 같게)
const EDU_PREFIX = /^\([^()]*\((본문|붙임\s*\d*|첨부\s*\d*)\)[^)]*\)\s*/;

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
    toast(on ? '일정 후보를 모두 달력에 넣었어요' : '이 자료의 일정을 달력에서 뺐어요');
    emit('data-changed');
    findTab(`item-${id}`)?.rerender();
});

// 이 자료의 일정이 모두 달력에 있는지: 통째로 넣었거나(registered), 날짜를 하나씩 골라 모두 넣었거나(picked)
const allIn = (it, total, picked) => !!it.registered || (total > 0 && picked === total);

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
        el('div.filters', chip('status', 'active', '안 끝냄'), chip('status', 'done', '끝냄'), chip('status', 'archived', '숨긴 것'), chip('status', 'all', '전체')),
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
        const inCal = allIn(it, it.event_count, it.picked_count);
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
            if (!(await askConfirm(`${josa(`「${it.title}」`, '을')} 지울까요?\n일정 후보도 함께 지워지고, 되돌릴 수 없습니다.`, { title: '자료 지우기', ok: '지우기', danger: true }))) return;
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
                    className: `cal-chip${inCal ? ' on' : ''}`, 'aria-pressed': inCal ? 'true' : 'false',
                    title: inCal ? '달력·브리핑에 들어가 있습니다. 누르면 뺍니다' : `누르면 일정 후보 ${it.event_count}건을 모두 달력·브리핑에 넣습니다 (자료는 그대로)`,
                    onclick: e => { e.stopPropagation(); setRegistered(it.id, !inCal); },
                }, icon('calendar'), inCal ? `달력에 있음 ${it.event_count || ''}`.trim()
                    // 날짜 하나씩 골라 넣은 자료는 몇 개 넣었는지 (누르면 나머지도 모두 넣기)
                    : it.picked_count ? `${it.picked_count}/${it.event_count} 넣음` : `모두 넣기 ${it.event_count}`) : null,
                it.next_deadline && el('span.dl', `마감 ${dayLabel(it.next_deadline)}`)))));
    }
    body.append(el('p.small.muted', { style: 'margin: 6px var(--pad)' }, '넣은 일정만 달력·브리핑에 들어갑니다. 자료를 열어 날짜마다 [넣기], 또는 여기서 [모두 넣기].'), list);
}

// 보낸 사람 (보낸 쪽지는 받는 사람): 목록 한 줄용. '이도윤(이도윤)' 은 서버에서 한 번만으로 정리됨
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
                    toast(`받은 자료에 저장했습니다 (일정 ${it.events.length}건)`);
                    tab.close();
                    emit('data-changed');
                    openItem(it.id);
                }) }, '받은 자료에 저장')),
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

// 공문·직접 넣은 자료는 쪽지처럼 옆에 떠 있는 창으로 (12-25, itemwin.js). 가운데 팝업 안에서 눌렀으면 그 위에 팝업으로(창은 막 뒤에 가려짐)
function openItemPage(id, first) {
    const spec = {
        id: `item-${id}`, itemId: id, title: '…', refresh: true,
        async render(pane, tab) {
            if (!pane.firstChild) pane.append(el('p.muted', '불러오는 중…'));
            await guarded(async () => {
                const it = first || await api.get(`/api/items/${id}`);
                first = null;
                tab.setKind?.(it.source === 'edufine' ? '공문' : '받은 자료');
                tab.setTitle(it.title);
                clear(pane);
                renderItem(pane, tab, it);
                emit('item-read', id);
            })();
        },
    };
    return document.querySelector('.modal-back') ? openPopup(spec) : openItemWin(spec);
}

// 쓰지 않음(12-08): 예전 수신함 화면의 탭으로 열기. 살릴 때 openItem 이 이 함수를 부르게 되돌리고, 수신함 화면(registerView)에 메뉴 단추(noMenu)를 다시 달 것
function openItemTab(id, first) {
    const pinnedId = `item-${id}`;
    const pinned = findTab(pinnedId);
    const tabId = pinned?.id === pinnedId ? pinnedId : 'item-preview';
    const spec = {
        id: tabId, itemId: id, title: '…', view: 'inbox', preview: tabId === 'item-preview', refresh: true,
        doc: { key: `item:${id}`, path: '', title: '받은 자료' },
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

function closeItemTabs(id) {
    const itemTabId = `item-${id}`;
    const pinned = findTab(itemTabId);
    if (pinned?.id === itemTabId) pinned.close();
    const preview = findTab('item-preview');
    if (preview && String(preview.itemId) === String(id)) preview.close();
}

// ⋯ 안 (규칙 3): 숨기기(예전 '보관', 되돌리기 붙음) · 지우기는 맨 끝 (되돌릴 수 없어 확인 창)
function moreRows(it, tab) {
    const hide = async () => {
        const r = await api.post(`/api/items/${it.id}/hide`, {});
        emit('data-changed');
        await tab.rerender();
        undoToast('숨겼어요', r.undo, () => tab.rerender());
    };
    const unhide = async () => { await api.patch(`/api/items/${it.id}`, { status: 'read' }); emit('data-changed'); await tab.rerender(); };
    const remove = async () => {
        if (!(await askConfirm('이 항목과 일정을 지울까요? 지우면 되돌릴 수 없어요.', { title: '항목 지우기', ok: '지우기', danger: true }))) return;
        await api.del(`/api/items/${it.id}`);
        closeItemTabs(it.id);
        if (tab.popup) tab.close();
        emit('data-changed');
    };
    return [it.status === 'archived' ? { label: '다시 보이기', onclick: unhide } : { label: '숨기기', onclick: hide },
        '-', { label: '지우기…', danger: true, onclick: remove }];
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
            dataset: { ownEsc: '' }, onkeydown: e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') { input.value = it.title; input.blur(); } },
            onblur: () => (input.value.trim() && input.value !== it.title ? patch({ title: input.value.trim() }) : showTitle()) });
        clear(titleBox, input);
        input.focus();
        input.select();
    };
    showTitle();

    const nPicked = it.events.filter(e => e.picked).length;   // 날짜 하나씩 골라 넣은 것 (나머지는 그대로 후보)
    const inCal = allIn(it, it.events.length, nPicked);
    const again = () => tab.rerender();
    // 한글 문서 창이 이 창에 가려지지 않게: 떠 있는 창은 그 아래로, 가운데 팝업이면 닫음 (문서 창 위 [↩ 공문으로]로 돌아옴)
    const toWin = () => { if (tab.behind) tab.behind(); else if (tab.popup) tab.close(); };
    const actions = el('div.item-actions', itemActs(it, { reload: again, beforeDoc: toWin, more: () => moreRows(it, tab) }));
    // 한꺼번에 넣기·빼기는 일정 후보 칸 안에 (날짜 하나는 후보 줄의 [넣기])
    const putAll = guarded(async () => {
        const before = it.events.filter(e => e.picked);
        await api.patch(`/api/items/${it.id}`, { registered: true });
        emit('data-changed');
        await again();
        toast(`📅 일정 ${it.events.length}개를 모두 넣었어요`, 'ok', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
            await api.patch(`/api/items/${it.id}`, { registered: false });
            for (const e of before) await api.patch(`/api/events/${e.id}`, { picked: true });   // 먼저 골라 넣은 날짜는 그대로
            emit('data-changed');
            await again();
        }) } });
    });

    const head = el('header.item-head',
        el('div.item-kicker', srcBadge(it.source), catSel, el('span', `받은 때 ${whenLabel(it.received_at)}`)),
        titleBox, whoBlock(it), actions, madeLine(it, { events: false }));

    // ---- 일정 후보 (내용 아래)
    const open = it.events.filter(e => !e.done && !e.picked).length;
    const addBtn = el('button.btn.small', { type: 'button', title: '이 자료에 일정·마감·할 일을 직접 넣습니다',
        onclick: () => openEventPop(addBtn, { item_id: it.id, date: todayIso(), kind: 'event', category: it.category, text: it.title,
            onDone: () => tab.rerender(), onUndo: () => tab.rerender() }) }, icon('plus'), '일정·할 일');
    const evSec = el('section.item-sec',
        el('div.sec-head',
            el('h2', inCal ? '일정' : '일정 후보', el('span.count', it.events.length)),
            it.events.length > 0 && (inCal
                ? el('span.pill.ok', '달력·브리핑에 들어감')
                : nPicked ? el('span.pill.ok', `${nPicked}개 달력에 넣음`)
                    : el('span.pill.warn', '아직 달력에 넣지 않음')),
            el('span.spacer'),
            inCal ? el('button.btn.small', { type: 'button', title: '이 자료의 일정을 달력·브리핑에서 모두 뺍니다 (후보로 남아요)', onclick: () => patch({ registered: false }) }, '모두 빼기')
                : it.events.length > 1 && el('button.btn.small', { type: 'button', title: '아래 날짜를 모두 달력·브리핑에 넣습니다', onclick: putAll }, '모두 넣기'),
            addBtn),
        it.events.length
            ? el('div.evcs', it.events.map(e => eventCard(e, it, tab)))
            : el('p.muted', '글에서 날짜를 찾지 못했습니다. 필요하면 [+ 일정·할 일]로 직접 넣으세요.'),
        !inCal && open > 0 && el('p.small.muted', '넣을 날짜의 [넣기]를 누르면 그 날짜만 달력에 들어가요. 틀린 것은 ✎ 고치기·지우기.'));

    // ---- 내용 요약
    const rules = it.summary.length
        ? el('ul.item-summary', it.summary.map(s => el('li', markDates(s))))
        : el('p.muted', '요약할 줄을 찾지 못했습니다. 원문 보기로 확인하세요.');
    const a = it.ai || {};
    // AI 요약이 최신으로 있으면 그것을 먼저 보이고, 규칙으로 뽑은 줄은 접어 둠 (AI 가 없거나 실패·예전 것이면 그대로 펼침)
    const aiFirst = store.settings.ai_enabled && a.text && !a.stale && !a.error && !a.running;
    // ---- 내용 (맨 위, 이 화면의 중심): AI 요약 → 원문 글 → (접어 둔) 규칙 요약
    // 끝의 '(보낸 사람: …)' 줄은 위 보낸 사람 줄에 크게 나오므로 본문에서는 뺌 (원문 보기에는 그대로)
    const bodyText = (it.who ? stripWhoLine(it.body) : it.body || '').trim();
    // 12-08 표·제목·글머리를 살려 읽기 좋게 (한글·ODT 원본은 표 모양 그대로, readable.js)
    const bodyBox = itemReader(it, bodyText, { openOriginal, beforeWin: toWin });
    const aiBox = aiSummaryHost(it, tab);
    const sumSec = el('section.item-sec.content-sec',
        el('div.sec-head', el('h2', '내용'), el('span.spacer'),
            el('button.btn.small', { onclick: () => openItemFile(it, openOriginal, toWin).catch(e => openOriginal(it, { error: e.message })) }, icon('doc'), '원문 보기')),
        it.file_lost && el('p.small.muted', '원본 파일을 받은 자리에서 찾지 못해 글자만 보여 드려요. 파일을 옮겼다면 [지금 수집] 뒤에 다시 열어 보세요.'),
        aiBox,
        bodyText || it.file ? bodyBox : el('p.muted', '글자가 없습니다. 원문 보기로 확인하세요.'),
        a.short && bodyText ? null : aiFirst || bodyText ? el('details.rule-sum', el('summary.small.muted', '기본 요약 (날짜·마감을 규칙으로 뽑은 줄) 보기'), rules) : rules);

    // 글 속 날짜를 누르면 같은 일정 창 (쪽지와 같음, msgdates.js)
    forgetDates(it.id);
    for (const part of [aiBox, bodyBox, rules]) markDatesIn(it, part, { onChange: again });

    // ---- 오른쪽: 원문·파일·문서번호·관련 항목·사진
    const f = it.file;
    const side = el('aside.item-side',
        el('section.card.info',
            el('h3', '원문'),
            el('div.info-btns',
                el('button.btn', { onclick: () => openOriginal(it, { text: true }) }, icon('doc'), `추출한 글자 (${it.body.length.toLocaleString()}자)`),
                f && f.ext === '.xlsx' ? el('button.btn', { onclick: () => openItemFile(it, openOriginal, toWin).catch(e => openOriginal(it, { error: e.message })) }, icon('doc'), '원본 보기')
                    : f && f.preview && el('button.btn', { onclick: () => openOriginal(it) }, icon('doc'), '원본 서식 보기'),
                f && f.can_open && el('button.btn', { onclick: () => openFile(it) }, icon('open'), '원본 프로그램으로 열기')),
            f && el('div.kv', el('span', '파일'), el('span.path', { title: it.file_path }, f.name)),
            it.doc_own && el('div.kv', el('span', '문서번호'), el('span', el('span.tag', it.doc_own))),
            it.doc_numbers.some(n => n !== it.doc_own) && el('div.kv', el('span', it.doc_own ? '관련 번호' : '글 속 번호'), el('span', it.doc_numbers.filter(n => n !== it.doc_own).map(n => el('span.tag', n))))),
        it.related.length > 0 && el('section.card.info',
            el('h3', '관련 항목 (같은 문서번호)'),
            el('ul.list.compact', it.related.map(r => el('li', { onclick: () => openItem(r.id) },
                el('span.ttl', r.title), el('span.meta', srcBadge(r.source), whenLabel(r.received_at)))))),
        it.images && it.images.length > 0 && el('section.card.info', el('h3', `사진 ${it.images.length}장`), imageGrid(it)),
        // 0.6.36 받은 첨부가 업무 폴더 어디로 분류됐는지
        it.attach_files && it.attach_files.length > 0 && el('section.card.info',
            el('h3', `받은 첨부 ${it.attach_files.length}개 · 업무 폴더`),
            // 12-28 점검 G13: 파일 이름 먼저, 누르면 쪽지 첨부처럼 앱에서 엶 (예전엔 폴더 이름만 잘려 보이고 눌러도 그대로)
            el('ul.list.compact.item-atts', it.attach_files.map(f => el('li', {
                title: `${f.name}\n📁 ${f.where}`, className: f.exists ? '' : 'off', onclick: f.exists ? () => openAtt(f, toWin) : null },
                el('span.ttl', fileMark(f.name), ' ', f.name.replace(EDU_PREFIX, '$1 ')),
                el('span.meta', `📁 ${f.where.split('/').slice(-2, -1)[0] || f.where}`,
                    ' ', f.exists ? el('button.btn.small', { type: 'button', onclick: e => { e.stopPropagation(); guarded(() => api.post(`/api/attach-files/${f.id}/open`))(); } }, '폴더에서 보기')
                        : el('span.muted', '(그 자리에 없음)')))))));

    pane.append(el('div.item-view', head, el('div.item-grid', el('div.item-main', sumSec, evSec), side)));
}

// 이 항목의 AI 요약 (이 PC 의 LM Studio, 원문은 그대로 두고 따로 보여 줌).
// 자동 요약이 켜져 있으면 새 항목은 뒤에서 저절로 만들고, 연 항목은 맨 앞으로 끌어올림
const askedAi = new Set();
// 요약이 도는 동안에는 이 칸만 다시 그림 (12-28 점검 G4: 화면을 통째로 그려 고치던 일정·제목 칸이 3초마다 사라졌음).
// 요약이 끝나면 AI 가 찾은 날짜도 보이게 통째로 그리되, 무엇을 고치는 중이면 이 칸만.
const editing = pane => !!pane.querySelector('.evc-edit') || !!pane.querySelector('.item-title')?.querySelector('input');
function aiSummaryHost(it, tab) {
    const host = el('div');
    const redraw = guarded(async () => {
        const got = await api.get(`/api/items/${it.id}`);
        if (!host.isConnected) return;
        if (!got.ai?.running && !got.ai?.queued && !editing(tab.pane)) return tab.rerender();
        it.ai = got.ai;
        clear(host, aiSummaryBox(it, redraw));
        markDatesIn(it, host, { onChange: () => tab.rerender() });
    });
    clear(host, aiSummaryBox(it, redraw));
    return host;
}

function aiSummaryBox(it, redraw) {
    if (!store.settings.ai_enabled || it.ai?.short) return null;   // 짧은 쪽지는 원문만
    const a = it.ai || {};
    const auto = store.settings.ai_auto_item !== false;
    const again = () => { setTimeout(redraw, 3000); };   // 끝났는지 몇 초마다 확인
    const start = (force = false) => guarded(async () => {
        await api.post(`/api/items/${it.id}/ai-summary`, { force });
        redraw();
    });
    if (a.running) {
        again();
        // 0.5.99 긴 자료는 조각으로 나눠 읽은 뒤 합침: 몇 번째 조각인지 보임
        const part = Array.isArray(a.part) && a.part[1] ? ` 긴 자료라 나눠 읽는 중 (${Math.min(a.part[0] + 1, a.part[1])}/${a.part[1]}단계)…` : '';
        return el('div.ai-item-sum', el('span.spin'), ' AI 가 이 항목을 요약하는 중…' + part + ' (보통 20~30초, 길면 몇 분 걸립니다. 다른 화면을 써도 됩니다)');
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
            el('div.ai-item-text', aiSummary(a.text)));
    }
    if (auto && !askedAi.has(it.id)) {   // 아직 없으면 이 항목을 맨 앞에 세우고 곧 결과를 보여 줌
        askedAi.add(it.id);
        api.post(`/api/items/${it.id}/ai-summary`, {}).then(r => { if (r.started) redraw(); }).catch(() => {});
        return el('div.ai-item-sum', el('span.spin'), ' AI 요약을 준비하는 중…');
    }
    return el('div.ai-item-sum', el('button.btn.small', { onclick: start(false) }, icon('spark'), 'AI 로 요약하기'),
        el('span.muted.small', ' 이 항목 하나만, 이 PC 의 AI 로 요약합니다 (원문은 그대로).'));
}

// 공문 붙임 한 개 열기: 앱에서 보는 종류는 문서 창으로, 그림·압축은 서버가 이 PC 의 원래 프로그램으로
const openAtt = guarded(async (f, before) => {
    const r = await api.post(`/api/attach-files/${f.id}/open`, { view: true });
    if (!r.viewable) return toast(`'${r.name}' 을 이 PC 의 원래 프로그램으로 열었어요`);
    before();
    await openDocument({ path: r.path, name: r.name, ext: r.ext }, { canOpen: true });
});

// 일정 후보 한 줄 (사용자 지적: 카드가 커서 비효율): 날짜·시각·D-day | 내용·분류 | 원문 한 줄 | 끝냄·고치기·지우기
function eventCard(e, it, tab) {
    const card = el('div', { className: `evc ${e.kind}${e.done ? ' done' : ''}` });
    const save = guarded(async change => {
        await api.patch(`/api/events/${e.id}`, { ...change, from: { item_id: it.id, date: e.date, text: e.text } });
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
    const putBtn = el('button.btn.small', { type: 'button', title: '이 날짜 넣기 (내용을 고쳐서 넣을 수 있어요)',
        onclick: () => openEventPop(putBtn, { item_id: it.id, candidate: e, date: e.date, end_date: e.end_date, time: e.time,
            kind: e.kind, category: e.category, text: e.text, onDone: () => tab.rerender(),
            onUndo: () => tab.rerender() }) }, '넣기');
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
            // 후보 한 줄마다 [넣기] → 같은 일정 창(내용 고쳐서 넣기), 넣은 줄은 ✓
            it.registered || e.picked ? el('span.evc-in', { title: '달력·브리핑에 들어가 있어요' }, '✓ 달력')
                : e.done ? null : putBtn,
            el('label.evc-done', { title: '이 일정 하나만 끝난 것으로 (공문 전체는 위 [✓ 끝냄])' },
                el('input', { type: 'checkbox', checked: !!e.done, onchange: ev => save({ done: ev.target.checked }) }), '이 날짜만 끝냄'),
            el('button.icon-btn', { title: '고치기', onclick: edit }, icon('edit')),
            el('button.icon-btn', { title: '이 일정 지우기', onclick: guarded(async () => {
                // 날짜·글을 함께 보냄: 그 사이 번호가 바뀌었으면 지우지 않음
                const gone = await api.del(`/api/events/${e.id}?date=${e.date}&text=${encodeURIComponent(e.text || '')}`);
                undoToast('일정을 지웠어요', gone.undo, () => tab.rerender());
                emit('data-changed');
                tab.rerender();
            }) }, icon('trash'))));
    // 고치는 대로 저장, 끝나면 다시 그림 (evcedit.js)
    const edit = () => { clear(card, eventEditor(e, { onEnd: () => tab.rerender() })); };
    view();
    return card;
}

// 첨부파일은 PDF로 원래 서식, 일정의 원문 줄을 누르면 추출한 글자로.
// 수신함 메뉴를 누르면 오른쪽에도 수신함 것을: 열어 둔 자료가 있으면 그것, 없으면 안내 (예전 화면이 남아 헷갈리지 않게, 0.6.20)
function openInboxHome() {
    if (showTabWhere(t => String(t.id).startsWith('item-'))) return;
    openTab({ id: 'inbox-home', menu: true, title: '받은 자료', render(pane) {
        const n = store.state?.counts?.new_items || 0;
        pane.append(el('h1', '받은 자료'),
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
    id: 'inbox', icon: '📥', label: '받은 자료', noMenu: true,
    renderSide,
    open: openInboxHome,
});

async function refresh() {
    await loadItems();
    const st = await loadState();
    setBadge('inbox', st.counts.new_items);
    refreshSide();
}

// 쓰지 않는 화면이라 수신함이 보일 때만 새로 받음 (안 보일 때 바뀐 것은 열 때 한 번)
let inboxShown = false, inboxStale = false;
const refreshShown = guarded(async () => { if (!inboxShown) { inboxStale = true; return; } inboxStale = false; await refresh(); });
on('view', id => { inboxShown = id === 'inbox'; if (inboxShown && inboxStale) refreshShown(); });
on('data-changed', refreshShown);
on('item-read', refreshShown);

export async function initInbox() {
    await loadItems();
}
