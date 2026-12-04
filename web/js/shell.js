// 화면 틀: ① 활동 막대 ② 목록 패널 ③ 탭 ④ 작업 영역 ⑤ 하단 패널 ⑥ 상태 표시줄 + 🧩 화면 배치 모드
import { api } from './api.js';
import { el, clear, toast, guarded, modal } from './ui.js';
import { icon } from './icons.js';
import { logUse, setUseView } from './uselog.js';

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

export const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
export const on = (name, fn) => bus.addEventListener(name, e => fn(e.detail));

// ---------------------------------------------------------------- 활동 막대·목록 패널
// view = { id, icon, label, bottom?, noSide?(목록 패널 없이 작업 영역만), renderSide(body, actions), open?() }
export function registerView(view) {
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
    $(view.bottom ? 'activity-bottom' : 'activity-top').append(btn);
    view.button = btn;
}

// 활동 막대 버튼 순서 정하기 (모듈을 불러오는 순서와 상관없이)
export function orderViews(ids) {
    defaultViewOrder = ids.filter(id => views.has(id));
    applyViewOrder(layout.viewOrder);
}

function normalizedViewOrder(order) {
    const aliases = { passes: 'attendance', absence: 'attendance', week: 'calendar' };
    const migrated = Array.isArray(order) ? order.map(id => aliases[id] || id) : [];
    const known = migrated.filter((id, i) => views.has(id) && migrated.indexOf(id) === i);
    return [...known, ...defaultViewOrder.filter(id => !known.includes(id))];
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
        .filter(id => id !== 'search' && views.has(id))
        .map(id => {
            const v = views.get(id);
            return {
                id,
                label: menuLabel(v),
                defaultLabel: v.label,
                bottom: !!v.bottom,
                fixed: id === 'settings',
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

export function setMenusHidden(hiddenIds) {
    const clean = [...new Set((hiddenIds || []).filter(id => id && id !== 'settings' && views.has(id)))];
    setLayout({ menuHidden: clean });
}

export function moveMenuStep(id, delta) {
    const target = views.get(id);
    if (!target || !delta) return;
    const ids = normalizedViewOrder(layout.viewOrder);
    const sameGroup = ids.filter(x => x !== 'search' && views.get(x)?.bottom === target.bottom);
    const pos = sameGroup.indexOf(id);
    const nextPos = pos + (delta < 0 ? -1 : 1);
    if (pos < 0 || nextPos < 0 || nextPos >= sameGroup.length) return;
    const swapId = sameGroup[nextPos];
    const i1 = ids.indexOf(id);
    const i2 = ids.indexOf(swapId);
    if (i1 < 0 || i2 < 0) return;
    [ids[i1], ids[i2]] = [ids[i2], ids[i1]];
    setLayout({ viewOrder: ids });
}

export function setMenuLabel(id, value) {
    if (!views.has(id)) return;
    const menuLabels = { ...(layout.menuLabels || {}) };
    const text = String(value || '').trim().slice(0, 20);
    if (text && text !== views.get(id).label) menuLabels[id] = text;
    else delete menuLabels[id];
    setLayout({ menuLabels });
}

export function resetMenus() {
    setLayout({ menuHidden: [], viewOrder: [], menuLabels: {} });
}

function moveView(sourceId, targetId, after) {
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
        const hide = !!(t.view && t.view !== currentView);
        t.head.hidden = hide;
        if (!hide) visible += 1;
    }
    $('tabs')?.classList.toggle('single-tab', visible <= 1);
}

function enterView(id) {
    const view = views.get(id);
    if (!view) return false;
    app.classList.remove('side-hidden');
    app.classList.toggle('no-side', !!view.noSide);   // 목록이 필요 없는 화면은 빈 목록 패널을 숨김
    if (app.dataset) app.dataset.view = id;
    const changed = currentView !== id;
    if (changed) setUseView(id);   // 사용 기록 (0.6.13)
    currentView = id;
    for (const v of views.values()) v.button.classList.toggle('on', v.id === id);
    $('side-title').textContent = menuLabel(view);
    clear($('side-actions'));
    clear($('side-body'));
    view.renderSide($('side-body'), $('side-actions'));
    syncTabBar();
    if (changed) emit('view', id);   // 0.6.140 AI 채팅창이 메뉴별 대화로 바꿈
    return true;
}

// 지금 메뉴 id 와 이름 (0.6.140 AI 채팅창 메뉴별 대화)
export const currentViewId = () => currentView;
export function viewLabel(id) {
    const v = views.get(id);
    return v ? menuLabel(v) : '';
}

export function showView(id, fromClick = false) {
    const subMode = id === 'week' && !views.has('week') ? 'week' : null;
    const realId = subMode ? 'calendar' : id;
    const view = views.get(realId);
    if (!view) return;
    // 같은 버튼을 다시 누르면 목록 패널 접기/펴기 (VS Code 와 같은 동작)
    if (fromClick && currentView === realId && !isNarrow() && !view.noSide && !subMode) {
        app.classList.toggle('side-hidden');
        return;
    }
    const prevView = currentView;
    enterView(realId);
    const restore = prevView !== realId && !subMode ? lastViewTab.get(realId) : null;
    if (view.open && (!isNarrow() || !fromClick || view.noSide || subMode)) view.open(subMode || undefined);
    if (restore && tabs.has(restore) && currentView === realId) activate(restore);
    if (isNarrow()) app.classList.toggle('show-main', !!view.noSide);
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

// openTab({ id, title, render(pane, tab), wide?, menu?, view?, background? }) — 메뉴는 공용 탭 하나를 씀, view 를 주면 그 메뉴 안에서만 보임
export function openTab(spec) {
    if (!spec.background) {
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
        const pane = el('div.pane', { role: 'tabpanel' });
        if (spec.wide) pane.classList.add('wide');
        const label = el('span.t', plainTitle(spec.title));
        const head = el('button.tab', { role: 'tab', title: plainTitle(spec.title), onclick: () => activate(tab.id) },
            label, el('span.x', { title: '닫기', onclick: e => { e.stopPropagation(); closeTab(tab.id); } }, '✕'));
        head.addEventListener('auxclick', e => { if (e.button === 1) closeTab(tab.id); });
        $('tab-list').append(head);
        $('editor').append(pane);
        tab = {
            id, pane, head, spec, itemId: spec.itemId, doc: spec.doc || null, view: ownerView,
            setTitle(t) { label.textContent = plainTitle(t); head.title = plainTitle(t); },
            setDoc(d) { tab.doc = d || null; if (activeTab === tab.id) emit('tab', tab.id); },
            setPreview(on) { head.classList.toggle('preview', !!on); },
            close: () => closeTab(tab.id),
            rerender: () => { clear(pane); tab.spec.render(pane, tab); },
        };
        tab.setPreview(spec.preview);
        tabs.set(id, tab);
        spec.render(pane, tab);
    } else if (spec.menu && tab.spec.id !== spec.id) {
        tab.spec.onClose?.();
        tab.spec = spec;
        tab.itemId = spec.itemId;
        tab.doc = spec.doc || null;
        tab.view = null;
        tab.setTitle(spec.title);
        tab.setPreview(spec.preview);
        tab.pane.classList.toggle('wide', !!spec.wide);
        tab.rerender();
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
// 같은 id 가 열려 있으면 그 팝업을 앞으로 (refresh 면 새 내용으로). 바깥을 눌러도 닫히지 않음 (✕·Esc·양식의 닫기 단추로)
const popups = new Map();
export const popupOpen = id => popups.has(id);

export function openPopup(spec) {
    const open = popups.get(spec.id);
    if (open) {
        if (spec.refresh) {
            open.spec = spec;
            open.setTitle(spec.title);
            open.rerender();
        }
        open.box.focus();
        return open;
    }
    const pane = el('div.pane.on.popup-pane');
    const tab = {
        id: spec.id, pane, spec, popup: true,
        setTitle(t) { const h = m.box.querySelector('.modal-head h2'); if (h) h.textContent = plainTitle(t); },
        close: () => m.close(),
        rerender: () => { clear(pane); tab.spec.render(pane, tab); },
    };
    const m = modal({ title: plainTitle(spec.title), body: pane, wide: spec.wide !== false, backdropClose: false,
        onClose: () => { popups.delete(spec.id); spec.onClose?.(); emit('popup-closed', spec.id); } });
    tab.box = m.box;
    popups.set(spec.id, tab);
    spec.render(pane, tab);
    return tab;
}

function activate(id) {
    activeTab = id;
    const cur = tabs.get(id);
    if (cur?.view) lastViewTab.set(cur.view, id);
    else if (id === MENU_TAB_ID && currentView) lastViewTab.delete(currentView);
    for (const t of tabs.values()) {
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
    tab.spec.onClose?.();
    if (tab.view && lastViewTab.get(tab.view) === id) lastViewTab.delete(tab.view);
    tab.head.remove();
    tab.pane.remove();
    tabs.delete(id);
    syncTabBar();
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

// 이미 열린 탭 가운데 조건에 맞는 것을 앞으로 (메뉴를 바꿀 때 그 메뉴의 탭을 보여 주려고, 0.6.20)
export function showTabWhere(test) {
    const tab = [...tabs.values()].reverse().find(t => !t.head.hidden && test(t));
    if (tab) activate(tab.id);
    return !!tab;
}

// 지금 앞에 있는 탭 (0.6.38 AI 채팅창: 수신함에서 연 쪽지에 '답장 보내 줘', 0.6.66 문서 단위 채팅)
export function activeTabInfo() {
    const tab = tabs.get(activeTab);
    return tab ? { id: tab.id, itemId: tab.itemId ?? null, doc: tab.doc ?? null, view: currentView } : null;
}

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

export function isNarrow() {
    return matchMedia('(max-width: 760px)').matches;
}

// ---------------------------------------------------------------- 하단 패널 (기록)
let lastLog = 0;
export async function pollLogs() {
    try {
        const rows = await api.get(`/api/logs?after=${lastLog}`);
        const box = $('log');
        const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
        for (const r of rows) {
            lastLog = Math.max(lastLog, r.id);
            box.append(el('div', { className: `l ${r.level}` }, el('time', r.at.slice(5, 16)), r.message));
        }
        while (box.children.length > 300) box.firstChild.remove();
        if (stick) box.scrollTop = box.scrollHeight;
    } catch (e) { /* 상태 표시줄에서 연결 끊김을 보여 줌 */ }
}
$('bottom-close').addEventListener('click', () => setLayout({ bottomVisible: false }));

// ---------------------------------------------------------------- 상태 표시줄
const status = {};
export function statusItem(id, opts = {}) {
    const node = el(opts.onclick ? 'button.sb' : 'span.sb', { title: opts.title || '', onclick: opts.onclick });
    node.dataset.id = id;
    if (opts.dev) node.classList.add('dev-only');   // 0.6.42 개발자 모드에서만 보임 (선생님 "개발자용 기능은 나만 보이게")
    $('statusbar').append(node);
    status[id] = node;
    return node;
}
export function setStatus(id, text, title) {
    const n = status[id];
    if (!n) return;
    n.textContent = text;
    if (title != null) n.title = title;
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

// 위쪽 메뉴가 폭 안에 다 들어가면 오른쪽 흐림(더 있음 표시)을 끔 (0.6.20 → 0.6.42 위 메뉴)
const menuFits = () => { const t = $('activity-top'); if (t) t.classList.toggle('fits', t.scrollWidth <= t.clientWidth + 1); };
window.addEventListener('resize', menuFits);
setTimeout(menuFits, 0);
new MutationObserver(menuFits).observe($('activity-top'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

// 끌어서 크기 조절
function dragSplitter(splitter, onMove) {
    splitter.addEventListener('pointerdown', e => {
        e.preventDefault();
        splitter.setPointerCapture(e.pointerId);
        splitter.classList.add('drag');
        const move = ev => onMove(ev);
        const up = () => {
            splitter.classList.remove('drag');
            splitter.removeEventListener('pointermove', move);
            splitter.removeEventListener('pointerup', up);
            applyLayout(layout); // 저장
        };
        splitter.addEventListener('pointermove', move);
        splitter.addEventListener('pointerup', up);
    });
}
dragSplitter($('split-side'), ev => {
    const w = layout.sidePosition === 'right' ? window.innerWidth - ev.clientX : ev.clientX;   // 0.6.42 메뉴가 위로 가서 목록이 맨 왼쪽부터
    layout.sideWidth = Math.round(Math.min(Math.max(w, 200), window.innerWidth * 0.6));
    document.documentElement.style.setProperty('--side-w', `${layout.sideWidth}px`);
});
dragSplitter($('split-dock'), ev => {
    layout.dockWidth = Math.round(Math.min(Math.max(window.innerWidth - ev.clientX, 260), window.innerWidth * 0.45));
    document.documentElement.style.setProperty('--dock-w', `${layout.dockWidth}px`);
});
dragSplitter($('split-bottom'), ev => {
    const rect = $('main').getBoundingClientRect();
    layout.bottomHeight = Math.round(Math.min(Math.max(rect.bottom - ev.clientY, 60), rect.height * 0.7));
    document.documentElement.style.setProperty('--bottom-h', `${layout.bottomHeight}px`);
});

// 🧩 화면 배치 모드: 영역마다 번호 표시 + 설정 패널 + "배치 설명 복사"
export function describeLayout(l = layout) {
    return [
        '[업무 데스크 화면 배치]',
        `② 목록 패널: ${l.sidePosition === 'right' ? '오른쪽' : '왼쪽'}, 너비 ${l.sideWidth}px`,
        `⑤ 하단 패널: ${l.bottomVisible ? `보임, 높이 ${l.bottomHeight}px` : '숨김'}`,
        `⑦ AI 채팅: ${l.dockPinned ? '📌 고정(늘 붙어 있음)' : '오른쪽 끝에서 밀려나옴'}, 너비 ${l.dockWidth}px`,
        `① 활동 막대 글자: ${l.labels ? '보임' : '숨김'}`,
        `글자 크기: ${Math.round(l.fontScale * 100)}%, 간격: ${l.compact ? '촘촘하게' : '넉넉하게'}`,
        `메뉴 순서: ${normalizedViewOrder(l.viewOrder).map(id => menuLabel(views.get(id))).join(' → ')}`,
        `창 크기: ${window.innerWidth}×${window.innerHeight}`,
        '바라는 점: (여기에 적어 주세요. 예: ④ 작업 영역의 오늘 카드를 2줄로)',
    ].join('\n');
}

export function toggleLayoutMode() {
    const open = document.body.classList.toggle('layout-edit');
    $('layout-panel')?.remove();
    if (!open) return;
    const panel = el('div#layout-panel');
    const render = () => {
        const l = getLayout();
        const viewOrder = normalizedViewOrder(l.viewOrder);
        const updateMenuLabel = (id, value) => {
            const menuLabels = { ...(layout.menuLabels || {}) };
            const text = value.trim().slice(0, 20);
            if (text) menuLabels[id] = text;
            else delete menuLabels[id];
            setLayout({ menuLabels });
        };
        const seg = (key, options) => el('div.seg', options.map(([v, label]) =>
            el('button', { className: l[key] === v ? 'on' : '', onclick: () => { setLayout({ [key]: v }); render(); } }, label)));
        const fontScaleLabel = el('output', `${Math.round(l.fontScale * 100)}%`);
        const menuRows = viewOrder.map(id => {
            const view = views.get(id);
            return el('div.layout-menu-row',
                el('label', { className: 'layout-menu-name' },
                    el('span', view.label),
                    el('input', {
                        type: 'text', maxlength: 20, value: l.menuLabels?.[id] || '',
                        placeholder: view.label, 'aria-label': `${view.label} 메뉴 이름`,
                        oninput: e => updateMenuLabel(id, e.target.value),
                    })));
        });
        clear(panel,
            el('h3', '화면 배치'),
            el('p.small.muted', '점선 영역의 번호(①~⑥)로 부르면 바꾸고 싶은 곳을 정확히 전달할 수 있습니다. 경계선을 끌어 크기를 조절하세요.'),
            el('div.field', el('span', '② 목록 패널 위치'), seg('sidePosition', [['left', '왼쪽'], ['right', '오른쪽']])),
            el('div.field', el('span', '⑤ 하단 패널(기록)'), seg('bottomVisible', [[true, '보이기'], [false, '숨기기']])),
            el('div.field', el('span', '① 활동 막대 글자'), seg('labels', [[true, '보이기'], [false, '아이콘만']])),
            el('label.field.layout-font', el('span', '글자 크기'), fontScaleLabel,
                el('input', {
                    type: 'range', min: 0.8, max: 1.5, step: 0.05, value: l.fontScale,
                    'aria-label': '글자 크기',
                    oninput: e => {
                        const fontScale = Math.round(Number(e.target.value) * 100) / 100;
                        fontScaleLabel.value = `${Math.round(fontScale * 100)}%`;
                        fontScaleLabel.textContent = fontScaleLabel.value;
                        setLayout({ fontScale });
                    },
                })),
            el('div.field', el('span', '간격'), seg('compact', [[false, '넉넉하게'], [true, '촘촘하게']])),
            el('div.field.layout-menus', el('span', '메뉴 이름과 순서'),
                el('p.small.muted', '메뉴 순서는 왼쪽 메뉴를 같은 묶음 안에서 끌어 바꾸세요. 이름을 비우면 원래대로 돌아옵니다.'),
                ...menuRows),
            el('div.row',
                el('button.btn', { onclick: async () => {
                    const text = describeLayout();
                    try {
                        await navigator.clipboard.writeText(text);
                        toast('배치 설명을 복사했습니다. Claude Code 에게 붙여넣고 바라는 점을 적어 주세요.');
                    } catch (e) {
                        prompt('아래 글을 복사하세요', text);
                    }
                } }, '배치 설명 복사'),
                el('button.btn', { onclick: () => { applyLayout(DEFAULT_LAYOUT); render(); } }, '처음대로'),
                el('button.btn.primary', { onclick: toggleLayoutMode }, '완료')));
    };
    render();
    document.body.append(panel);
}
document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.classList.contains('layout-edit')) toggleLayoutMode();
});
