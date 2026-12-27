// 화면 틀: ① 왼쪽 세로 메뉴(leftmenu.js, 0.6.163) ② 목록 패널 ③ 탭 ④ 작업 영역 ⑤ 하단 패널 ⑥ 상태 표시줄
import { api } from './api.js';
import { el, clear, guarded, modal, closeModals } from './ui.js';
import { icon } from './icons.js';
import { logUse, setUseView } from './uselog.js';
import { bus, emit, on } from './bus.js';

const $ = id => document.getElementById(id);
const app = $('app');
const views = new Map();
const tabs = new Map();
const lastViewTab = new Map();   // 특정 메뉴 전용 탭(예: 문서 작성의 한글 문서 탭)의 마지막 활성 탭 기억
const MENU_TAB_ID = 'menu';
let currentView = null;
let activeTab = null;
let defaultViewOrder = [];
let draggingViewId = null;

export { bus, emit, on };   // 알림 길은 bus.js (on() 은 그만 듣기 함수를 돌려줌, 자료 바뀜은 모아서)

// ---------------------------------------------------------------- 활동 막대·목록 패널
// view = { id, icon, label, bottom?, noSide?(목록 패널 없이 작업 영역만), renderSide(body, actions), open?() }
// popup: 메뉴 단추 없이 팝업으로만 뜨는 화면(12-09 학사: 시간표·달력). showView 로 불러도 지금 화면은 그대로 두고 open() 만
export function registerView(view) {
    if (view.popup) view.noMenu = true;
    views.set(view.id, view);
    const label = menuLabel(view);
    const btn = el('button.act', {
        title: label, 'aria-label': label, draggable: true, dataset: { view: view.id },
        onclick: () => showView(view.id, true),
        ondragstart: e => {
            if (!document.body.classList.contains('layout-edit')) {
                e.preventDefault();
                return;
            }
            draggingViewId = view.id;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', view.id);
            btn.classList.add('dragging');
        },
        ondragover: e => {
            const source = views.get(draggingViewId);
            if (!source || source.button.parentElement !== btn.parentElement || source === view) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            btn.classList.toggle('drop-after', e.clientY > btn.getBoundingClientRect().top + btn.offsetHeight / 2);
            btn.classList.toggle('drop-before', !btn.classList.contains('drop-after'));
        },
        ondragleave: () => btn.classList.remove('drop-before', 'drop-after'),
        ondrop: e => {
            const sourceId = e.dataTransfer.getData('text/plain') || draggingViewId;
            const after = btn.classList.contains('drop-after');
            e.preventDefault();
            btn.classList.remove('drop-before', 'drop-after');
            moveView(sourceId, view.id, after);
        },
        ondragend: () => {
            draggingViewId = null;
            for (const item of views.values()) item.button.classList.remove('dragging', 'drop-before', 'drop-after');
        },
    },
        el('span.ico', icon(view.id) || view.icon), el('span.lbl', label), el('span.badge', { hidden: true }));
    // dev: 개발 중 기능(12-09 선생님 "개발자 모드에서 개발한 뒤 필요한 메뉴에 넣기") — 개발자 모드에서만 메뉴에 보이고 '개발 중' 이 붙음
    if (view.dev) { btn.classList.add('dev-only'); btn.dataset.dev = '1'; }
    if (!view.noMenu) $(view.bottom ? 'activity-bottom' : 'activity-top').append(btn);   // noMenu: 위쪽 메뉴에 단추 없음 (💬 메신저는 왼쪽 칸)
    view.button = btn;
}

// 활동 막대 버튼 순서 정하기 (모듈을 불러오는 순서와 상관없이)
export const viewById = id => views.get(id);
export const devViews = () => [...views.values()].filter(v => v.dev);   // 설정 '개발 중 기능' 목록

export function orderViews(ids) {
    defaultViewOrder = ids.filter(id => views.has(id));
    applyViewOrder(layout.viewOrder);
}

function normalizedViewOrder(order) {
    const aliases = { passes: 'attendance', absence: 'attendance', week: 'calendar' };
    const migrated = Array.isArray(order) ? order.map(id => aliases[id] || id) : [];
    const known = migrated.filter((id, i) => views.has(id) && migrated.indexOf(id) === i);
    // 순서를 저장해 둔 뒤 새로 생긴 메뉴는 맨 끝이 아니라 기본 순서의 앞 메뉴 바로 다음에 (12-24 [수업] 은 학사 다음)
    defaultViewOrder.forEach((id, i) => {
        if (known.includes(id)) return;
        const prev = defaultViewOrder.slice(0, i).reverse().find(x => known.includes(x));
        known.splice(prev ? known.indexOf(prev) + 1 : known.length, 0, id);
    });
    return known;
}

function applyViewOrder(order) {
    const ids = normalizedViewOrder(order);
    for (const parent of [$('activity-top'), $('activity-bottom')]) {
        for (const id of ids) {
            const view = views.get(id);
            if (view?.button.parentElement === parent) parent.append(view.button);
        }
    }
}

// 설정에서 끈 메뉴는 활동 막대에서만 숨김 (화면에 열린 탭은 그대로). 설정 메뉴는 항상 보임.
function applyMenuVisibility() {
    const off = new Set(layout.menuHidden || []);
    for (const [id, view] of views) view.button?.classList.toggle('menu-off', off.has(id) && id !== 'settings');
}

// 설정 화면에서 쓰는 목록: 메뉴 id·이름·원래 이름·지금 켜짐 여부 ('search' 는 위쪽 검색 칸 고정이라 제외)
export function menuList() {
    const off = new Set(layout.menuHidden || []);
    return normalizedViewOrder(layout.viewOrder)
        .filter(id => id !== 'search' && views.has(id) && !views.get(id).noMenu)
        .map(id => {
            const v = views.get(id);
            return {
                id,
                label: menuLabel(v),
                defaultLabel: v.label,
                bottom: !!v.bottom,
                fixed: id === 'settings',
                dev: !!v.dev,
                on: !off.has(id) || id === 'settings',
            };
        });
}

export function setMenuOn(id, on) {
    if (id === 'settings') return;
    const off = new Set(layout.menuHidden || []);
    if (on) off.delete(id); else off.add(id);
    setLayout({ menuHidden: [...off] });
}

export function resetMenus() {
    setLayout({ menuHidden: [], viewOrder: [], menuLabels: {} });
}

export function moveView(sourceId, targetId, after) {
    const source = views.get(sourceId);
    const target = views.get(targetId);
    if (!source || !target || source === target || source.button.parentElement !== target.button.parentElement) return;
    const ids = normalizedViewOrder(layout.viewOrder);
    ids.splice(ids.indexOf(sourceId), 1);
    const targetIndex = ids.indexOf(targetId);
    ids.splice(targetIndex + Number(after), 0, sourceId);
    setLayout({ viewOrder: ids });
}

function menuLabel(view) {
    const custom = layout?.menuLabels?.[view.id];
    return typeof custom === 'string' && custom.trim() ? custom.trim().slice(0, 20) : view.label;
}

function applyMenuLabels() {
    for (const view of views.values()) {
        const label = menuLabel(view);
        view.button.title = label;
        view.button.setAttribute('aria-label', label);
        view.button.querySelector('.lbl').textContent = label;
    }
    if (currentView) $('side-title').textContent = menuLabel(views.get(currentView));
}

export function setBadge(viewId, n) {
    const b = views.get(viewId)?.button.querySelector('.badge');
    if (!b) return;
    b.hidden = !n;
    b.textContent = n > 99 ? '99+' : n;
}

function viewOfMenu(spec) {
    if (!spec?.menu) return null;
    if (views.has(spec.id)) return spec.id;
    if (spec.id === 'inbox-home' && views.has('inbox')) return 'inbox';
    return null;
}

// 특정 메뉴 전용 탭(예: 문서 작성의 한글 편집기 탭)은 그 메뉴 안에서만 보이고, 보이는 탭이 하나뿐이면 탭 막대를 숨김
function syncTabBar() {
    let visible = 0;
    for (const t of tabs.values()) {
        const hide = !!(t.float || (t.view && t.view !== currentView));
        t.head.hidden = hide;
        if (!hide) visible += 1;
    }
    $('tabs')?.classList.toggle('single-tab', visible <= 1);
}

function enterView(id) {
    const view = views.get(id);
    if (!view) return false;
    app.classList.remove('side-hidden');
    app.classList.toggle('no-side', noSideOf(view));   // 목록이 필요 없는 화면은 빈 목록 패널을 숨김
    if (app.dataset) app.dataset.view = id;
    if (currentView && currentView !== id) closeModals();   // B2: 메뉴를 바꾸면 앞 메뉴의 팝업은 닫음(입력 중인 것은 남김, UI 규칙 3)
    if (currentView !== id) { setUseView(id); queueMicrotask(() => emit('view', id)); }   // 사용 기록 (0.6.13), 0.6.142 AI 채팅창 메뉴별 대화
    currentView = id;
    for (const v of views.values()) v.button.classList.toggle('on', v.id === id || v.id === view.parent);   // parent: 메뉴 단추 없는 화면이 어느 메뉴 안인지
    $('side-title').textContent = menuLabel(view);
    clear($('side-actions'));
    clear($('side-body'));
    view.renderSide($('side-body'), $('side-actions'));
    syncTabBar();
    return true;
}

export function showView(id, fromClick = false) {
    const subMode = id === 'week' && !views.has('week') ? 'week' : null;
    const realId = subMode ? 'calendar' : id;
    const view = views.get(realId);
    if (!view) return;
    if (view.popup) { view.open?.(subMode || undefined); return; }
    // 같은 버튼을 다시 누르면 목록 패널 접기/펴기 (VS Code 와 같은 동작)
    if (fromClick && currentView === realId && !isNarrow() && !noSideOf(view) && !subMode) {
        app.classList.toggle('side-hidden');
        return;
    }
    if (fromClick && currentView === realId && view.again?.()) return;   // 목록 칸이 없는 화면: 스마트폰 아래 탭처럼 그 메뉴의 첫 화면으로(점검 160)
    const prevView = currentView;
    enterView(realId);
    const restore = prevView !== realId && !subMode ? lastViewTab.get(realId) : null;
    if (view.open && (!isNarrow() || !fromClick || noSideOf(view) || subMode)) view.open(subMode || undefined);
    if (restore && tabs.has(restore) && currentView === realId) activate(restore);
    if (isNarrow()) app.classList.toggle('show-main', noSideOf(view));
}

// noSide 는 참·거짓 또는 함수(학급처럼 첫 화면만 목록 칸 없이). 바뀌면 syncSide() 로 다시 맞춤
const noSideOf = view => (typeof view.noSide === 'function' ? !!view.noSide() : !!view.noSide);
export function syncSide() {
    const view = views.get(currentView);
    if (!view) return;
    app.classList.toggle('no-side', noSideOf(view));
    if (isNarrow()) app.classList.toggle('show-main', noSideOf(view));
}

export function refreshSide() {
    if (currentView) {
        const view = views.get(currentView);
        const body = $('side-body');
        const scroll = body.scrollTop;
        clear($('side-actions'));
        clear(body);
        view.renderSide(body, $('side-actions'));
        body.scrollTop = scroll;
    }
}

export function sideButton(label, title, onclick) {
    $('side-actions').append(el('button.icon-btn', { title, onclick }, label));
}

// ---------------------------------------------------------------- 탭
// 탭 이름 앞의 이모지는 떼고 글자만 (화면이 어수선하지 않게)
const P_LEAD_ICON = /^(?:\p{Extended_Pictographic}|[＋✎⚙☑✔↺])\uFE0F?\s*/u;
const plainTitle = t => String(t).replace(P_LEAD_ICON, '');

// 메뉴는 탭 하나를 같이 써서 다른 메뉴로 가면 앞 메뉴 화면을 지움. spec.keep() 이 참이면(채점이 도는 중) 지우지 않고 그 자리에 숨겨 뒀다가
// 그 메뉴로 돌아오면 다시 그리지 않고 그대로 보임(12-28). 칸을 다른 자리로 옮겨 붙이면 그 안의 채점 앱이 다시 불려 오므로 옮기지 않음
const newPane = spec => el(spec.wide ? 'div.pane.wide' : 'div.pane', { role: 'tabpanel' });
const parked = new Map();   // spec.id → { spec, pane }
function leaveMenu(tab) {
    const { spec, pane } = tab;
    if (!spec.menu || !spec.keep?.()) { spec.onClose?.(); pane.remove(); return; }
    pane.classList.remove('on');
    parked.set(spec.id, { spec, pane });
    spec.onPark?.();
}
function takeParked(id) {
    const p = parked.get(id);
    parked.delete(id);
    return p;
}

// openTab({ id, title, render(pane, tab), wide?, menu?, view?, background?, float?, floatable?, file? }) — 메뉴는 공용 탭 하나를 씀, view 를 주면 그 메뉴 안에서만 보임
// float: 탭 대신 떠 있는 문서 창으로 (0.6.136, docwin.js). 좁은 화면이면 그냥 탭.
export function openTab(spec) {
    const existing = tabs.get(spec.menu ? MENU_TAB_ID : spec.id);
    const floatNew = !existing && !!spec.float && canFloat();
    if (!spec.background && !floatNew && !existing?.float) {
        if (spec.view && currentView !== spec.view) {
            showView(spec.view);
        } else {
            const mv = viewOfMenu(spec);
            if (mv && currentView !== mv) enterView(mv);
        }
    }
    const id = spec.menu ? MENU_TAB_ID : spec.id;
    const ownerView = spec.menu ? null : (spec.view || currentView || null);
    let tab = tabs.get(id);
    if (!tab) {
        logUse('tab', String(id).replace(/\d+/g, '#'));   // 사용 기록: 탭 종류만 (제목은 남기지 않음)
        const back = spec.menu ? takeParked(spec.id) : null;
        if (back) spec = back.spec;
        const pane = back?.pane || newPane(spec);
        const label = el('span.t', plainTitle(spec.title));
        const head = el('button.tab', { role: 'tab', title: plainTitle(spec.title), onclick: () => activate(tab.id) },
            label, el('span.x', { title: '닫기', onclick: e => { e.stopPropagation(); closeTab(tab.id); } }, '✕'));
        head.addEventListener('auxclick', e => { if (e.button === 1) closeTab(tab.id); });
        $('tab-list').append(head);
        tab = {
            id, pane, head, spec, itemId: spec.itemId, doc: spec.doc || null, view: ownerView,
            file: 'file' in spec ? spec.file : docFile(spec.doc), float: floatNew, win: null,
            setTitle(t) { label.textContent = plainTitle(t); head.title = plainTitle(t); tab.win?.setTitle(plainTitle(t)); },
            setDoc(d) { tab.doc = d || null; if (activeTab === tab.id || floatFocus === tab.id) emit('tab', tab.id); },
            // 쪽지·AI 로 보낼 업무 폴더 파일 (한글 편집기에서 업무 폴더에 저장하면 그 파일로 바뀜)
            setFile(f) { tab.file = f && f.path ? f : null; tab.win?.setFile(tab.file); },
            setPreview(on) { head.classList.toggle('preview', !!on); },
            close: () => closeTab(tab.id),
            rerender: () => { clear(tab.pane); tab.spec.render(tab.pane, tab); },
        };
        tab.setPreview(spec.preview);
        tabs.set(id, tab);
        if (floatNew) {
            pane.classList.add('on');
            floatHost.attach(tab);   // 창 틀 안으로 (렌더 전에 넣어 크기를 바로 잴 수 있게)
            syncTabBar();
        } else if (!back) {
            $('editor').append(pane);
        }
        if (spec.floatable || spec.float) head.addEventListener('contextmenu', e => floatMenu?.(e, tab));   // ⧉ 창으로 띄우기
        if (back) spec.onBack?.();
        else spec.render(pane, tab);
    } else if (spec.menu && tab.spec.id !== spec.id) {
        const back = takeParked(spec.id);
        if (back) spec = back.spec;
        leaveMenu(tab);
        tab.pane = back?.pane || newPane(spec);
        if (!back) $('editor').append(tab.pane);
        tab.spec = spec;
        tab.itemId = spec.itemId;
        tab.doc = spec.doc || null;
        tab.view = null;
        tab.setTitle(spec.title);
        tab.setPreview(spec.preview);
        if (back) spec.onBack?.();
        else spec.render(tab.pane, tab);
    } else if (spec.refresh) {
        tab.spec = spec;
        tab.itemId = spec.itemId;
        tab.doc = spec.doc || null;
        tab.view = ownerView;
        tab.setTitle(spec.title);
        tab.setPreview(spec.preview);
        tab.pane.classList.toggle('wide', !!spec.wide);
        tab.rerender();
    }
    if (spec.background) syncTabBar();
    else activate(id);
    return tab;
}

export function pinTab(id, pinnedId) {
    const tab = tabs.get(id);
    if (!tab) return null;
    const pinned = tabs.get(pinnedId);
    if (pinned && pinned !== tab) {
        closeTab(id);
        activate(pinnedId);
        return pinned;
    }
    tabs.delete(id);
    tab.id = pinnedId;
    tabs.set(pinnedId, tab);
    if (tab.view && lastViewTab.get(tab.view) === id) lastViewTab.set(tab.view, pinnedId);
    tab.setPreview(false);
    if (activeTab === id) activeTab = pinnedId;
    activate(pinnedId);
    return tab;
}

// ---------------------------------------------------------------- 팝업
// openPopup({ id, title, render(pane, tab), wide?, refresh? }) — 입력·보기 양식은 탭을 늘리지 않고 팝업으로 (0.5.58)
// render 가 받는 tab 은 탭과 같은 모양(close·rerender·setTitle·pane)이라 양식 코드는 그대로 씀.
// 같은 id 가 열려 있으면 그 팝업을 앞으로 (refresh 면 새 내용으로). 바깥을 눌러도 닫히지 않음 (✕·Esc·양식의 닫기 단추로. backdropClose: 고치면 바로 저장되는 설정 창만 바깥을 눌러 닫음)
const popups = new Map();
export const popupOpen = id => popups.has(id);
export const findPopup = id => popups.get(id) || null;

export function openPopup(spec) {
    const open = popups.get(spec.id);
    if (open) {
        if (spec.refresh) {
            open.spec = spec;
            open.setTitle(spec.title);
            open.rerender();
        }
        open.front();   // 다른 창 아래에 숨어 있었으면 맨 위로 (디자인 개편 P2)
        open.box.focus();
        return open;
    }
    const pane = el('div.pane.on.popup-pane');
    const tab = {
        id: spec.id, pane, spec, popup: true,
        setTitle(t) { const h = m.box.querySelector('.modal-head h2'); if (h) h.textContent = plainTitle(t); },
        close: () => m.close(),
        front: () => m.front(),
        setFoot: (...nodes) => m.setFoot(...nodes),   // B2: 아래 단추 줄(늘 보임) — render 안에서 tab.setFoot(취소, 저장)
        rerender: () => { clear(pane); m.setFoot(); tab.spec.render(pane, tab); },
    };
    const m = modal({ title: plainTitle(spec.title), body: pane, wide: spec.wide !== false, size: spec.size || '', backdropClose: !!spec.backdropClose, keep: !!spec.keep, actions: spec.actions || [],
        onClose: () => { popups.delete(spec.id); spec.onClose?.(); emit('popup-closed', spec.id); } });
    tab.box = m.box;
    popups.set(spec.id, tab);
    spec.render(pane, tab);
    return tab;
}

function activate(id) {
    const cur = tabs.get(id);
    if (cur?.float) {   // 떠 있는 창은 앞으로만 (아래 탭은 그대로)
        floatHost?.focus(cur);
        floatFocus = id;
        emit('tab', id);
        return;
    }
    floatFocus = null;
    activeTab = id;
    if (cur?.view) lastViewTab.set(cur.view, id);
    else if (id === MENU_TAB_ID && currentView) lastViewTab.delete(currentView);
    for (const t of tabs.values()) {
        if (t.float) continue;
        const onNow = t.id === id;
        t.head.classList.toggle('on', onNow);
        t.pane.classList.toggle('on', onNow);
        t.head.setAttribute('aria-selected', onNow);
    }
    syncTabBar();
    cur?.head.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (isNarrow()) app.classList.add('show-main');
    emit('tab', id);
}

export function closeTab(id) {
    const tab = tabs.get(id);
    if (!tab) return;
    if (tab.spec.beforeClose?.() === false) return;   // 저장 안 한 것이 있으면 물어보고 그대로 둘 수 있게 (한글 편집기)
    if (tab.spec.menu) leaveMenu(tab);
    else tab.spec.onClose?.();
    if (tab.view && lastViewTab.get(tab.view) === id) lastViewTab.delete(tab.view);
    if (tab.float) floatHost?.detach(tab);
    tab.head.remove();
    if (!tab.spec.menu) tab.pane.remove();
    tabs.delete(id);
    syncTabBar();
    if (floatFocus === id) {
        floatFocus = null;
        emit('tab', activeTab);
    }
    if (activeTab === id) {
        const last = [...tabs.values()].filter(t => !t.head.hidden).pop()?.id;
        if (last) activate(last);
        else {
            activeTab = null;
            if (isNarrow()) app.classList.remove('show-main');
            emit('tab', null);
        }
    }
}

// ---------------------------------------------------------------- 떠 있는 문서 창 (0.6.136, 창 틀은 docwin.js)
// 선생님 2026-12-04 "문서가 여러 개 팝업 … 위쪽 가운데 아이콘 … 드래그해서 메신저에". 탭의 내용(pane)을 창 틀로 옮겨 띄움.
// floatFocus: 마지막으로 누른 떠 있는 창 (AI 채팅창·한글 편집기 도우미가 그 문서를 봄). 창 밖을 누르면 아래 탭으로.
let floatHost = null, floatMenu = null, floatFocus = null;   // 창 틀 { attach, detach, focus } · 탭 머리 오른쪽 클릭 메뉴(⧉ 창으로)
const docFile = d => (d?.path ? { path: d.path, name: d.path.split('/').pop() } : null);
function canFloat() { return !!floatHost && !isNarrow(); }
export function setFloatHost(host, menu = null) { floatHost = host; floatMenu = menu; }
export function focusFloatTab(id) { if (floatFocus !== id && tabs.get(id)?.float) { floatFocus = id; emit('tab', id); } }
export function blurFloatTabs() { if (floatFocus) { floatFocus = null; emit('tab', activeTab); } }
// 아래 탭 → 떠 있는 창
export function floatTab(id) {
    const tab = tabs.get(id);
    if (!tab || tab.float || !canFloat()) return;
    tab.float = true;
    tab.pane.classList.add('on');
    floatHost.attach(tab);
    syncTabBar();
    if (activeTab === id) {
        activeTab = null;
        const next = [...tabs.values()].filter(t => !t.float && !t.head.hidden).pop();
        if (next) activate(next.id);
    }
    activate(id);
}
// 떠 있는 창 → 원래 메뉴의 탭으로 (한글 편집기는 '문서 작성')
export function dockTab(id) {
    const tab = tabs.get(id);
    if (!tab?.float) return;
    tab.float = false;
    $('editor').append(tab.pane);
    floatHost?.detach(tab);
    if (floatFocus === id) floatFocus = null;
    if (tab.view && currentView !== tab.view) showView(tab.view);
    activate(id);
}

// 이미 열린 탭 가운데 조건에 맞는 것을 앞으로 (메뉴를 바꿀 때 그 메뉴의 탭을 보여 주려고, 0.6.20)
export function showTabWhere(test) {
    const tab = [...tabs.values()].reverse().find(t => !t.head.hidden && test(t));
    if (tab) activate(tab.id);
    return !!tab;
}

// 지금 앞에 있는 탭 (0.6.38 AI 채팅창: 수신함에서 연 쪽지에 '답장 보내 줘', 0.6.66 문서 단위 채팅)
export function activeTabInfo() {
    const tab = tabs.get(floatFocus) || tabs.get(activeTab);
    return tab ? { id: tab.id, itemId: tab.itemId ?? null, doc: tab.doc ?? null, view: currentView } : null;
}

export const listTabs = () => [...tabs.values()];   // D-a 쪽지 쓰기 칸 '📎 열린 문서 첨부' (msgattach.js)
export function findTab(id) {
    const tab = tabs.get(id);
    if (tab) return tab;
    const menu = tabs.get(MENU_TAB_ID);
    if (menu?.spec.menu && menu.spec.id === id) return menu;
    if (id.startsWith('item-')) {
        const preview = tabs.get('item-preview');
        if (preview && String(preview.itemId) === id.slice(5)) return preview;
    }
}

export function rerenderTabs(prefix) {
    for (const t of tabs.values()) {
        if (t.id.startsWith(prefix) || (t.spec.menu && t.spec.id.startsWith(prefix))) t.rerender();
    }
}

$('back').addEventListener('click', () => app.classList.remove('show-main'));
$('bottom-close').addEventListener('click', () => setLayout({ bottomVisible: false }));

export function isNarrow() {
    return matchMedia('(max-width: 760px)').matches;
}

// ---------------------------------------------------------------- 화면 배치
export const DEFAULT_LAYOUT = {
    sidePosition: 'left',
    sideWidth: 300,
    bottomVisible: false,   // 기록은 상태 표시줄의 '기록' 을 누르면 보임 (0.5.13 부터 기본 숨김)
    v: 2,
    bottomHeight: 150,
    fontScale: 1,
    compact: false,
    labels: true,
    menuLabels: {},
    viewOrder: [],
    menuHidden: [],   // 설정에서 끈 메뉴 (활동 막대에서 숨김, 설정은 항상 보임)
    // 0.6.51 오른쪽 AI 채팅창: 기본은 오른쪽 끝에서 밀려나오는 창, 📌 고정하면 예전처럼 늘 붙어 있는 칸 (예전 dockOpen 은 안 씀)
    dockPinned: false,
    dockWidth: 340,
    menuFold: 'auto',   // 0.6.163 왼쪽 메뉴: 'auto'(노트북은 아이콘만) · 'open' · 'fold'
};
let layout = { ...DEFAULT_LAYOUT };
let saveTimer;

export function getLayout() {
    return { ...layout };
}

export function applyLayout(next, save = true) {
    layout = { ...DEFAULT_LAYOUT, ...next };
    layout.fontScale = Math.min(1.5, Math.max(0.8, Number(layout.fontScale) || DEFAULT_LAYOUT.fontScale));
    const root = document.documentElement;
    app.classList.toggle('side-right', layout.sidePosition === 'right');
    app.classList.toggle('side-left', layout.sidePosition !== 'right');
    app.classList.toggle('bottom-hidden', !layout.bottomVisible);
    app.classList.toggle('hide-labels', !layout.labels);
    root.classList.toggle('compact', !!layout.compact);
    root.style.setProperty('--side-w', `${layout.sideWidth}px`);
    root.style.setProperty('--bottom-h', `${layout.bottomHeight}px`);
    app.classList.toggle('dock-float', !layout.dockPinned);
    layout.dockWidth = Math.min(900, Math.max(260, Number(layout.dockWidth) || DEFAULT_LAYOUT.dockWidth));
    root.style.setProperty('--dock-w', `${layout.dockWidth}px`);
    root.style.setProperty('--font-scale', layout.fontScale);
    applyMenuLabels();
    applyViewOrder(layout.viewOrder);
    applyMenuVisibility();
    root.dataset.theme = 'light';   // 0.6.42 어두운 화면은 없앰 (선생님 "다크모드는 필요없어")
    if (save) {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(guarded(() => api.put('/api/settings', { layout })), 500);
    }
    emit('layout', layout);
}

export function setLayout(change) {
    applyLayout({ ...layout, ...change });
}
