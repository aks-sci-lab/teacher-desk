const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 12-11 알림 길(bus/emit/on)은 bus.js 로 나뉨 → 같이 읽어 붙임
const strip = f => fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8')
    .replace(/^import .*;\n/gm, '').replace(/^export \{[^}]*\};.*\n/gm, '').replace(/^export /gm, '');
const source = strip('bus.js') + strip('shell.js');

function makeNode(tag = 'div') {
    const classes = new Set();
    const attrs = {};
    const node = {
        tag,
        hidden: false,
        textContent: '',
        title: '',
        children: [],
        parentElement: null,
        scrollTop: 0,
        scrollWidth: 100,
        clientWidth: 100,
        dataset: {},
        style: { setProperty() {}, removeProperty() {} },
        classList: {
            add: (...xs) => xs.forEach(x => classes.add(x)),
            remove: (...xs) => xs.forEach(x => classes.delete(x)),
            toggle: (x, force) => {
                const on = force === undefined ? !classes.has(x) : !!force;
                if (on) classes.add(x); else classes.delete(x);
                return on;
            },
            contains: x => classes.has(x),
        },
        append(...kids) {
            for (const k of kids.flat(Infinity)) {
                if (k == null || k === false) continue;
                if (typeof k === 'object') {
                    if (k.parentElement) {
                        const prev = k.parentElement.children.indexOf(k);
                        if (prev >= 0) k.parentElement.children.splice(prev, 1);
                    }
                    k.parentElement = node;
                    node.children.push(k);
                } else {
                    node.textContent += String(k);
                }
            }
        },
        remove() {
            if (!node.parentElement) return;
            const i = node.parentElement.children.indexOf(node);
            if (i >= 0) node.parentElement.children.splice(i, 1);
            node.parentElement = null;
        },
        addEventListener() {},
        removeEventListener() {},
        setAttribute(k, v) { attrs[k] = String(v); },
        getAttribute: k => attrs[k],
        scrollIntoView() {},
        querySelector: () => makeNode('span'),
        getBoundingClientRect: () => ({ bottom: 500, height: 500 }),
    };
    return node;
}

function setup() {
    const ids = new Map();
    for (const id of ['app', 'activity-top', 'activity-bottom', 'side-title', 'side-actions', 'side-body',
        'tabs', 'tab-list', 'editor', 'back', 'log', 'bottom-close', 'statusbar', 'split-side', 'split-dock', 'split-bottom', 'main']) {
        ids.set(id, makeNode('div'));
    }
    const el = (spec, attrs, ...children) => {
        const node = makeNode(spec);
        if (typeof attrs !== 'object' || attrs === null || Array.isArray(attrs) || attrs.classList) {
            children.unshift(attrs);
            attrs = {};
        }
        for (const [k, v] of Object.entries(attrs || {})) {
            if (k === 'onclick') node.onclick = v;
            else if (k === 'title') node.title = v;
            else if (k === 'hidden') node.hidden = !!v;
            else node[k] = v;
        }
        node.append(...children);
        return node;
    };
    const context = vm.createContext({
        el,
        clear: (node, ...kids) => { node.children = []; node.textContent = ''; node.append(...kids); },
        api: { get: async () => [], post: async () => ({}) },
        toast() {}, guarded: fn => fn, modal: () => ({ box: makeNode(), close() {}, setFoot() {} }), closeModals: () => {},
        icon: () => '', logUse() {}, setUseView() {},
        EventTarget, CustomEvent,
        MutationObserver: class { observe() {} },
        matchMedia: () => ({ matches: false }),
        setTimeout: () => 0, clearTimeout() {},
        queueMicrotask,   // 브라우저에 있는 것 (0.6.142 shell.js 가 화면 바뀜 알림을 미뤄 보냄)
        window: { addEventListener() {}, innerWidth: 1400, innerHeight: 900 },
        document: {
            getElementById: id => ids.get(id) || null,
            documentElement: makeNode('html'),
            body: makeNode('body'),
            addEventListener() {},
        },
    });
    vm.runInContext(source, context);
    return { context, ids };
}

test('0.6.71 문서 탭은 문서 작성 안에서만 보이고 돌아오면 마지막 문서를 복원', () => {
    const { context, ids } = setup();
    vm.runInContext(`
        registerView({ id: 'calendar', icon: '', label: '달력', renderSide() {},
            open: () => openTab({ id: 'calendar', title: '달력', menu: true, render() {} }) });
        registerView({ id: 'files', icon: '', label: '파일 탐색기', noSide: true, renderSide() {},
            open: () => openTab({ id: 'files', title: '파일 탐색기', menu: true, render() {} }) });
        registerView({ id: 'documents', icon: '', label: '문서 작성', noSide: true, renderSide() {},
            open: () => openTab({ id: 'documents', title: '문서 작성', menu: true, render() {} }) });
        showView('files');
    `, context);

    // 1) 파일 탐색기에서 문서 탭을 열면 메뉴가 '문서 작성'으로 바뀌고 문서 탭이 보임
    vm.runInContext(`openTab({ id: 'hwpedit-1', title: '✎ 공문.hwpx', view: 'documents', render() {} });`, context);
    assert.equal(vm.runInContext('currentView', context), 'documents');
    assert.equal(vm.runInContext('activeTab', context), 'hwpedit-1');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);
    assert.equal(vm.runInContext("tabs.get('menu').spec.id", context), 'documents');
    assert.equal(ids.get('tabs').classList.contains('single-tab'), false);

    // 2) 달력으로 옮기면 문서 탭은 숨겨지고(닫히지 않음), 탭 막대도 하나뿐이라 숨겨짐
    vm.runInContext(`showView('calendar', true);`, context);
    assert.equal(vm.runInContext('currentView', context), 'calendar');
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    assert.equal(vm.runInContext("tabs.has('hwpedit-1')", context), true);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), true);
    assert.equal(ids.get('tabs').classList.contains('single-tab'), true);

    // 3) 문서 작성으로 돌아오면 문서 탭이 다시 보이고, 직전 작업 문서(hwpedit-1)가 바로 열림
    vm.runInContext(`showView('documents', true);`, context);
    assert.equal(vm.runInContext('currentView', context), 'documents');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);
    assert.equal(vm.runInContext("tabs.get('menu').spec.id", context), 'documents');
    assert.equal(vm.runInContext('activeTab', context), 'hwpedit-1');
    assert.equal(ids.get('tabs').classList.contains('single-tab'), false);

    // 4) 문서 작성 안에서 '문서 작성' 메뉴를 한 번 더 누르면 홈 화면(menu)으로 돌아옴
    vm.runInContext(`showView('documents', true);`, context);
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);

    // 5) 문서 작성 홈에서 파일 탐색기 공용 탭을 바로 열어도 메뉴가 바뀌고 문서 탭이 숨겨짐
    vm.runInContext(`openTab({ id: 'files', title: '파일 탐색기', menu: true, render() {} });`, context);
    assert.equal(vm.runInContext('currentView', context), 'files');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), true);
    assert.equal(ids.get('tabs').classList.contains('single-tab'), true);

    // 6) 문서 탭을 닫으면 보이는 탭(문서 작성)으로 돌아오고 탭 막대도 다시 숨겨짐
    vm.runInContext(`showView('documents', true); openTab({ id: 'hwpedit-1', title: '✎ 공문.hwpx', view: 'documents', render() {} }); closeTab('hwpedit-1');`, context);
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    assert.equal(ids.get('tabs').classList.contains('single-tab'), true);
});

test('0.6.77 background 옵션은 현재 화면을 바꾸지 않고 문서 탭을 순서대로 복원', () => {
    const { context, ids } = setup();
    vm.runInContext(`
        registerView({ id: 'files', icon: '', label: '파일 탐색기', noSide: true, renderSide() {},
            open: () => openTab({ id: 'files', title: '파일 탐색기', menu: true, render() {} }) });
        registerView({ id: 'documents', icon: '', label: '문서 작성', noSide: true, renderSide() {},
            open: () => openTab({ id: 'documents', title: '문서 작성', menu: true, render() {} }) });
        showView('files');
    `, context);

    // 1) 파일 탐색기에 있는 상태에서 문서 작성 탭 2개를 배경으로 복원해도 화면은 파일 탐색기 그대로, 탭 막대는 숨김
    vm.runInContext(`
        openTab({ id: 'hwpedit-1', title: '✎ 가.hwpx', view: 'documents', background: true, render() {} });
        openTab({ id: 'hwpedit-2', title: '✎ 나.hwpx', view: 'documents', background: true, render() {} });
    `, context);
    assert.equal(vm.runInContext('currentView', context), 'files');
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    assert.equal(vm.runInContext('activeTabInfo().view', context), 'files');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), true);
    assert.equal(vm.runInContext("tabs.get('hwpedit-2').head.hidden", context), true);
    assert.equal(ids.get('tabs').classList.contains('single-tab'), true);

    // 2) 문서 작성으로 들어가면 배경 복원된 탭들이 순서대로 보이고, 지정한 탭(hwpedit-1)을 활성화할 수 있음
    vm.runInContext(`
        showView('documents', true);
        showTabWhere(t => t.id === 'hwpedit-1');
    `, context);
    assert.equal(vm.runInContext('currentView', context), 'documents');
    assert.equal(vm.runInContext('activeTab', context), 'hwpedit-1');
    assert.equal(vm.runInContext('activeTabInfo().view', context), 'documents');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);
    assert.equal(vm.runInContext("tabs.get('hwpedit-2').head.hidden", context), false);
    assert.equal(ids.get('tabs').classList.contains('single-tab'), false);
    const titles = Array.from(vm.runInContext("Array.from(document.getElementById('tab-list').children, c => c.title)", context));
    assert.deepEqual(titles, ['문서 작성', '가.hwpx', '나.hwpx']);
});

test('0.6.85 메뉴 편집(menuList · setMenuOn · moveView · 예전에 바꾼 이름 · resetMenus)', () => {
    const { context } = setup();
    vm.runInContext(`
        registerView({ id: 'brief', icon: '', label: '브리핑', noSide: true, renderSide() {}, open() {} });
        registerView({ id: 'calendar', icon: '', label: '달력', noSide: true, renderSide() {}, open() {} });
        registerView({ id: 'files', icon: '', label: '파일 탐색기', noSide: true, renderSide() {}, open() {} });
        registerView({ id: 'search', icon: '', label: '찾기', noSide: true, renderSide() {}, open() {} });
        registerView({ id: 'settings', icon: '', label: '설정', bottom: true, noSide: true, renderSide() {}, open() {} });
        orderViews(['brief', 'calendar', 'files', 'search', 'settings']);
    `, context);

    // 1) search 는 위쪽 검색 칸 고정이라 menuList 에서 제외
    const ids0 = Array.from(vm.runInContext('menuList().map(m => m.id)', context));
    assert.deepEqual(ids0, ['brief', 'calendar', 'files', 'settings']);

    // 2) 메뉴 끄기·설정 고정 보호
    vm.runInContext(`setMenuOn('calendar', false); setMenuOn('settings', false);`, context);
    assert.equal(vm.runInContext("views.get('calendar').button.classList.contains('menu-off')", context), true);
    assert.equal(vm.runInContext("views.get('settings').button.classList.contains('menu-off')", context), false);

    // 3) 순서 옮기기 (files 를 calendar 앞으로). 이름 바꾸는 칸은 없어졌지만(2026-12-25 네 칸) 예전에 바꿔 둔 이름은 그대로 보임
    vm.runInContext(`moveView('files', 'calendar', false); setLayout({ menuLabels: { files: '내 자료' } });`, context);
    const ids1 = Array.from(vm.runInContext('menuList().map(m => m.id)', context));
    assert.deepEqual(ids1, ['brief', 'files', 'calendar', 'settings']);
    assert.equal(vm.runInContext("menuList().find(m => m.id === 'files').label", context), '내 자료');

    // 4) 여럿 숨기기 및 [처음대로]
    vm.runInContext(`setMenuOn('calendar', false); setMenuOn('files', false);`, context);
    assert.equal(vm.runInContext("menuList().filter(m => m.on).map(m => m.id).join(',')", context), 'brief,settings');
    vm.runInContext(`resetMenus();`, context);
    assert.deepEqual(Array.from(vm.runInContext('menuList().map(m => m.id)', context)), ['brief', 'calendar', 'files', 'settings']);
    assert.equal(vm.runInContext("menuList().every(m => m.on)", context), true);
    assert.equal(vm.runInContext("menuList().find(m => m.id === 'files').label", context), '파일 탐색기');
});

test('12-24 메뉴 순서를 저장해 둔 PC 에 새 메뉴가 생기면 맨 끝이 아니라 기본 순서의 앞 메뉴 바로 다음', () => {
    const { context } = setup();
    vm.runInContext(`
        for (const id of ['today', 'classroom', 'lessons', 'documents', 'exam'])
            registerView({ id, icon: '', label: id, noSide: true, renderSide() {}, open() {} });
        orderViews(['today', 'classroom', 'lessons', 'documents', 'exam']);
        applyLayout({ viewOrder: ['exam', 'today', 'classroom', 'documents'] }, false);
    `, context);
    assert.deepEqual(Array.from(vm.runInContext('menuList().map(m => m.id)', context)), ['exam', 'today', 'classroom', 'lessons', 'documents']);
});

test('0.6.145 noMenu 화면(💬 메신저 — 왼쪽 칸에서 엶)은 위쪽 메뉴·메뉴 편집 목록에 없음', () => {
    const { context } = setup();
    vm.runInContext(`
        registerView({ id: 'brief', icon: '', label: '브리핑', noSide: true, renderSide() {}, open() {} });
        registerView({ id: 'messenger', icon: '', label: '메신저', noSide: true, noMenu: true, renderSide() {}, open() {} });
        orderViews(['brief', 'messenger']);
    `, context);
    assert.deepEqual(Array.from(vm.runInContext('menuList().map(m => m.id)', context)), ['brief']);
    assert.equal(vm.runInContext("views.get('brief').button.parentElement === document.getElementById('activity-top')", context), true);
    assert.equal(vm.runInContext("views.get('messenger').button.parentElement === document.getElementById('activity-top')", context), false);
});

test('0.6.86 작업 탭은 기능별로 분류돼 문서 작성에 수신함·검색 탭이 섞이지 않고 week 은 달력 주간 모드로 열림', () => {
    const { context } = setup();
    let calOpenedWith = null;
    context.recordCalMode = m => { calOpenedWith = m; };
    vm.runInContext(`
        registerView({ id: 'inbox', icon: '', label: '수신함', noSide: true, renderSide() {},
            open: () => openTab({ id: 'inbox-home', title: '수신함', menu: true, render() {} }) });
        registerView({ id: 'documents', icon: '', label: '문서 작성', noSide: true, renderSide() {},
            open: () => openTab({ id: 'documents', title: '문서 작성', menu: true, render() {} }) });
        registerView({ id: 'search', icon: '', label: '검색', noSide: true, renderSide() {},
            open: () => openTab({ id: 'search', title: '검색', menu: true, render() {} }) });
        registerView({ id: 'calendar', icon: '', label: '달력', noSide: true, renderSide() {},
            open: mode => { recordCalMode(mode || 'month'); openTab({ id: 'calendar', title: '달력', menu: true, render() {} }); } });
        showView('search');
        openTab({ id: 'search-sub', title: '검색 상세', render() {} });
        openTab({ id: 'item-1', title: '지금 교육과정 위원회 있습니다', view: 'inbox', render() {} });
        showView('documents');
        openTab({ id: 'hwpedit-1', title: '새 문서.hwpx', view: 'documents', render() {} });
    `, context);

    // 문서 작성에서는 문서 작성 + 새 문서.hwpx 만 보임 (검색·수신함 탭은 숨김)
    assert.equal(vm.runInContext("document.getElementById('app').dataset.view", context), 'documents');
    assert.equal(vm.runInContext("tabs.get('search-sub').head.hidden", context), true);
    assert.equal(vm.runInContext("tabs.get('item-1').head.hidden", context), true);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);

    // 수신함으로 가면 item-1 만 보이고 hwpedit-1·search-sub 는 숨김
    vm.runInContext(`showView('inbox');`, context);
    assert.equal(vm.runInContext("document.getElementById('app').dataset.view", context), 'inbox');
    assert.equal(vm.runInContext("tabs.get('item-1').head.hidden", context), false);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), true);
    assert.equal(vm.runInContext("tabs.get('search-sub').head.hidden", context), true);

    // showView('week') 는 통합된 calendar 의 'week' 모드로 열림
    vm.runInContext(`showView('week');`, context);
    assert.equal(vm.runInContext('currentView', context), 'calendar');
    assert.equal(calOpenedWith, 'week');
});



test('0.6.136 떠 있는 문서 창: float 탭은 화면을 바꾸지 않고 창으로, 창을 누르면 AI 채팅이 그 문서를 봄, 탭으로 옮기기·닫기', () => {
    const { context, ids } = setup();
    vm.runInContext(`
        registerView({ id: 'files', icon: '', label: '파일 탐색기', noSide: true, renderSide() {},
            open: () => openTab({ id: 'files', title: '파일 탐색기', menu: true, render() {} }) });
        registerView({ id: 'documents', icon: '', label: '문서 작성', noSide: true, renderSide() {},
            open: () => openTab({ id: 'documents', title: '문서 작성', menu: true, render() {} }) });
        showView('files');
        var hostLog = [];
        setFloatHost({
            attach(tab) { hostLog.push('attach:' + tab.id); tab.win = { setTitle(t) { hostLog.push('title:' + t); }, setFile(f) { hostLog.push('file:' + (f && f.path)); } }; },
            detach(tab) { hostLog.push('detach:' + tab.id); tab.win = null; },
            focus(tab) { hostLog.push('focus:' + tab.id); },
        });
        var seen = [];
        on('tab', id => seen.push(id));
        openTab({ id: 'hwpedit-1', title: '✎ 계획.hwpx', view: 'documents', float: true, doc: { key: '평가/계획.hwpx', path: '평가/계획.hwpx', title: '계획.hwpx' }, render() {} });
    `, context);
    // 화면(파일 탐색기)·아래 탭은 그대로, 문서는 창으로
    assert.equal(vm.runInContext('currentView', context), 'files');
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').float", context), true);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), true);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').file.path", context), '평가/계획.hwpx');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').file.name", context), '계획.hwpx');
    assert.deepEqual(Array.from(vm.runInContext('hostLog', context)), ['attach:hwpedit-1', 'focus:hwpedit-1']);
    // 창이 앞에 있으면 AI 채팅창·편집기 도우미는 그 문서를 봄
    assert.equal(vm.runInContext('activeTabInfo().id', context), 'hwpedit-1');
    assert.equal(vm.runInContext('seen[seen.length - 1]', context), 'hwpedit-1');
    // 창 밖(아래 화면)을 누르면 아래 탭으로
    vm.runInContext('blurFloatTabs();', context);
    assert.equal(vm.runInContext('activeTabInfo().id', context), 'menu');
    vm.runInContext("focusFloatTab('hwpedit-1');", context);
    assert.equal(vm.runInContext('activeTabInfo().id', context), 'hwpedit-1');
    // 제목·보낼 파일이 바뀌면 창에도
    vm.runInContext(`tabs.get('hwpedit-1').setTitle('● 계획.hwpx'); tabs.get('hwpedit-1').setFile({ path: '평가/계획_고침.hwpx', name: '계획_고침.hwpx' });`, context);
    assert.deepEqual(Array.from(vm.runInContext('hostLog.slice(2)', context)), ['title:● 계획.hwpx', 'file:평가/계획_고침.hwpx']);
    // 같은 파일을 다시 열면 새 창 대신 그 창을 앞으로
    vm.runInContext(`openTab({ id: 'hwpedit-1', title: '✎ 계획.hwpx', view: 'documents', float: true, render() {} });`, context);
    assert.equal(vm.runInContext("hostLog.filter(x => x === 'attach:hwpedit-1').length", context), 1);
    assert.equal(vm.runInContext('currentView', context), 'files');
    // ⇲ 문서 작성 탭으로 옮기기
    vm.runInContext(`dockTab('hwpedit-1');`, context);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').float", context), false);
    assert.equal(vm.runInContext('currentView', context), 'documents');
    assert.equal(vm.runInContext('activeTab', context), 'hwpedit-1');
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').head.hidden", context), false);
    assert.ok(vm.runInContext("hostLog.includes('detach:hwpedit-1')", context));
    assert.equal(ids.get('editor').children.includes(vm.runInContext("tabs.get('hwpedit-1').pane", context)), true);
    // 다시 창으로 띄우고 닫으면 창도 사라지고 아래 탭으로
    vm.runInContext(`floatTab('hwpedit-1');`, context);
    assert.equal(vm.runInContext("tabs.get('hwpedit-1').float", context), true);
    assert.equal(vm.runInContext('activeTab', context), 'menu');
    vm.runInContext(`closeTab('hwpedit-1');`, context);
    assert.equal(vm.runInContext("tabs.has('hwpedit-1')", context), false);
    assert.equal(vm.runInContext("hostLog.filter(x => x === 'detach:hwpedit-1').length", context), 2);
    assert.equal(vm.runInContext('activeTabInfo().id', context), 'menu');
});

test('0.6.136 좁은 화면(휴대폰)이면 float 를 줘도 예전처럼 탭', () => {
    const { context } = setup();
    vm.runInContext(`
        registerView({ id: 'documents', icon: '', label: '문서 작성', noSide: true, renderSide() {},
            open: () => openTab({ id: 'documents', title: '문서 작성', menu: true, render() {} }) });
        setFloatHost({ attach() { throw new Error('창을 띄우면 안 됨'); }, detach() {}, focus() {} });
        isNarrow = () => true;
        openTab({ id: 'hwpedit-9', title: '✎ 가.hwpx', view: 'documents', float: true, render() {} });
    `, context);
    assert.equal(vm.runInContext("tabs.get('hwpedit-9').float", context), false);
    assert.equal(vm.runInContext('activeTab', context), 'hwpedit-9');
});

test('12-09 학사: popup 화면(시간표·달력)은 메뉴 단추가 없고, showView 로 불러도 지금 화면은 그대로 두고 open 만', () => {
    const { context } = setup();
    vm.runInContext(`
        var opened = [];
        registerView({ id: 'files', icon: '', label: '파일 탐색기', noSide: true, renderSide() {},
            open: () => openTab({ id: 'files', title: '파일 탐색기', menu: true, render() {} }) });
        registerView({ id: 'calendar', icon: '', label: '달력', popup: true, parent: 'classroom', renderSide() {}, open: m => opened.push(m || 'month') });
        showView('files');
        showView('calendar', true);
        showView('week');
    `, context);
    assert.equal(vm.runInContext('currentView', context), 'files');
    assert.deepEqual(JSON.parse(vm.runInContext('JSON.stringify(opened)', context)), ['month', 'week']);
    assert.equal(vm.runInContext("views.get('calendar').noMenu", context), true);
    assert.equal(vm.runInContext("menuList().some(m => m.id === 'calendar')", context), false);
});

test('12-28 채점이 도는 메뉴는 다른 메뉴로 가도 지우지 않고, 돌아오면 다시 그리지 않고 그대로', () => {
    const { context, ids } = setup();
    vm.runInContext(`
        var log = [], run = true;
        const exam = () => openTab({ id: 'exam', title: '평가', menu: true, wide: true, keep: () => run, onPark: () => log.push('숨김'), onBack: () => log.push('돌아옴'), onClose: () => log.push('닫음'), render(pane) { log.push('그림'); pane.mark = '채점'; } });
        registerView({ id: 'exam', icon: '', label: '평가', noSide: true, renderSide() {}, open: exam });
        registerView({ id: 'today', icon: '', label: '브리핑', noSide: true, renderSide() {}, open: () => openTab({ id: 'today', title: '브리핑', menu: true, render() {} }) });
        showView('exam');
        var pane = tabs.get('menu').pane;
        showView('today');
    `, context);
    const get = s => vm.runInContext(s, context);
    const panes = () => ids.get('editor').children;
    assert.equal(get('log.join()'), '그림,숨김');
    assert.equal(get("tabs.get('menu').spec.id"), 'today');
    assert.deepEqual([panes().length, panes()[0] === get('pane'), panes()[0].classList.contains('on'), panes()[1].classList.contains('on')], [2, true, false, true]);
    get("tabs.get('menu').rerender()");   // 지금 메뉴만 다시 그림
    assert.equal(get('pane.mark'), '채점');
    get("showView('exam')");
    assert.equal(get('log.join()'), '그림,숨김,돌아옴');
    assert.deepEqual([get("tabs.get('menu').pane === pane"), panes().length, get("pane.classList.contains('on')")], [true, 1, true]);
    get("closeTab('menu')");   // 문서 작성은 공용 탭을 닫음 → 그때도 남김
    assert.deepEqual([panes().length, get('log.at(-1)')], [1, '숨김']);
    get("showView('exam')");
    assert.deepEqual([panes().length, get("tabs.get('menu').pane === pane"), get('log.at(-1)')], [1, true, '돌아옴']);
    get("run = false; showView('today')");   // 끝났으면 전처럼 지움
    assert.deepEqual([panes().length, get('log.at(-1)'), panes()[0] === get('pane')], [1, '닫음', false]);
});
