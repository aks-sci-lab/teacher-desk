const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'browser-extension', 'neis.js'), 'utf8')
    .replace(/^import .*;\n/gm, '')
    .replace(/^export /gm, '');

function makeEl(tag, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    if (opts.id) attrs.id = opts.id;
    if (opts.className) attrs.class = opts.className;
    if (opts.role) attrs.role = opts.role;
    if (opts.name) attrs.name = opts.name;
    if (opts.type) attrs.type = opts.type;
    const el = {
        tagName: tag.toUpperCase(),
        nodeType: 1,
        id: opts.id || '',
        name: opts.name || '',
        type: opts.type || '',
        className: opts.className || '',
        value: opts.value ?? '',
        checked: !!opts.checked,
        readOnly: !!opts.readOnly,
        disabled: !!opts.disabled,
        isContentEditable: !!opts.isContentEditable,
        options: opts.options || [],
        textContent: opts.textContent || '',
        innerText: opts.innerText ?? opts.textContent ?? '',
        style: { outline: opts.outline || '', backgroundColor: '' },
        dataset: {},
        children: [],
        parentElement: null,
        previousElementSibling: null,
        shadowRoot: opts.shadowRoot || null,
        src: opts.src || '',
        attributes: Object.entries(attrs).map(([name, value]) => ({ name, value: String(value) })),
        _calls: [],
        getAttribute(k) { return k in attrs ? String(attrs[k]) : null; },
        getBoundingClientRect() { return { top: 100, left: 40, width: 120, height: 28 }; },
        closest(sel) {
            for (let n = el; n; n = n.parentElement) if (matchSimple(n, sel)) return n;
            return null;
        },
        querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
        querySelectorAll(sel) {
            const out = [];
            const walk = node => {
                for (const c of node.children) {
                    if (matchSelector(c, sel)) out.push(c);
                    walk(c);
                }
            };
            walk(el);
            return out;
        },
        appendChild(child) {
            child.parentElement = el;
            child.previousElementSibling = el.children[el.children.length - 1] || null;
            el.children.push(child);
            return child;
        },
        remove() {
            if (!el.parentElement) return;
            const i = el.parentElement.children.indexOf(el);
            if (i >= 0) el.parentElement.children.splice(i, 1);
            el.parentElement = null;
        },
        focus() { el._calls.push('focus'); },
        click() { el._calls.push('click'); el.checked = !el.checked; },
        dispatchEvent(ev) { el._calls.push(`event:${ev.type}`); },
    };
    for (const c of opts.children || []) el.appendChild(c);
    return el;
}

function matchSimple(el, sel) {
    sel = sel.trim();
    if (!sel) return false;
    if (sel === '*') return true;
    // Handle :not(...) minimally for our selector tests
    const notMatch = sel.match(/^(.*):not\((.+)\)$/);
    if (notMatch) {
        return (!notMatch[1] || matchSimple(el, notMatch[1])) && !matchSimple(el, notMatch[2]);
    }
    const parts = sel.split(/(?=[.#\[])/);
    for (const part of parts) {
        if (!part) continue;
        if (part.startsWith('#')) {
            if (el.id !== part.slice(1)) return false;
        } else if (part.startsWith('.')) {
            const cls = (el.className || '').split(/\s+/);
            if (!cls.includes(part.slice(1))) return false;
        } else if (part.startsWith('[')) {
            const m = part.match(/^\[([^=\]*~|^$]+)(?:([*^$|~]?)=["']?([^"'\]]*)["']?)?\]$/);
            if (!m) return false;
            const [, attr, op, val] = m;
            const got = attr === 'data-desk-dry' ? el.dataset.deskDry : (el.getAttribute(attr) ?? (attr === 'type' ? el.type : null));
            if (got == null) return false;
            if (op === '*' && !String(got).includes(val)) return false;
            else if (op === '' && val !== undefined && String(got) !== val) return false;
        } else {
            if (el.tagName.toLowerCase() !== part.toLowerCase()) return false;
        }
    }
    return true;
}

function matchSelector(el, selList) {
    return selList.split(',').some(raw => {
        const chain = raw.trim().split(/\s+/).filter(Boolean);
        if (!chain.length) return false;
        if (!matchSimple(el, chain[chain.length - 1])) return false;
        if (chain.length === 1) return true;
        // Ancestor match for descendant selectors
        let cur = el.parentElement;
        for (let i = chain.length - 2; i >= 0; i--) {
            let found = false;
            while (cur) {
                if (matchSimple(cur, chain[i])) { found = true; cur = cur.parentElement; break; }
                cur = cur.parentElement;
            }
            if (!found) return false;
        }
        return true;
    });
}

function loadNeis(docRoot, extra = {}) {
    const document = {
        title: extra.title || '',
        documentElement: docRoot,
        createElement: tag => makeEl(tag),
        getElementById: id => docRoot.querySelector(`#${id}`),
        querySelector: sel => docRoot.querySelector(sel),
        querySelectorAll: sel => docRoot.querySelectorAll(sel),
    };
    const windowObj = {
        document,
        location: extra.location || { host: 'use.neis.go.kr', pathname: '/edu/att.do', hash: '#tab1' },
        CSS: { escape: s => s },
    };
    windowObj.top = windowObj;
    const context = vm.createContext({
        window: windowObj,
        document,
        location: windowObj.location,
        Event: class { constructor(type) { this.type = type; } },
        HTMLInputElement: { prototype: {} },
        HTMLTextAreaElement: { prototype: {} },
        HTMLSelectElement: { prototype: {} },
        loadSettings: async () => ({}),
        checkBase: x => x,
        chrome: {},
    });
    vm.runInContext(source, context);
    return { context, document };
}

test('isNeis · isPractice · isNeisTarget 판정', () => {
    const { context } = loadNeis(makeEl('html'));
    assert.equal(vm.runInContext("isNeis('use.neis.go.kr')", context), true);
    assert.equal(vm.runInContext("isNeis('neis.go.kr.evil.example')", context), false);
    assert.equal(vm.runInContext("isPractice('127.0.0.1:8765', '/neis-practice.html')", context), true);
    assert.equal(vm.runInContext("isPractice('localhost:8770', '/neis-practice.html')", context), true);
    assert.equal(vm.runInContext("isPractice('127.0.0.1:8765', '/')", context), false);
    assert.equal(vm.runInContext("isPractice('127.0.0.1:8765', '/index.html')", context), false);
    assert.equal(vm.runInContext("isNeisTarget('use.neis.go.kr', '/a.do')", context), true);
    assert.equal(vm.runInContext("isNeisTarget('127.0.0.1:8765', '/neis-practice.html')", context), true);
    assert.equal(vm.runInContext("isNeisTarget('127.0.0.1:8765', '/api/settings')", context), false);
});

test('inspectNeisStructure 는 eXBuilder6·그리드·보안 힌트를 감지하면서 학생 이름·입력값·전화번호를 차단', () => {
    const grid = makeEl('div', {
        id: 'uuid-12345678',
        className: 'cl-control cl-grid',
        role: 'grid',
        attrs: { 'aria-rowcount': '35' },
        children: [
            makeEl('div', { className: 'cl-grid-header-cell', role: 'columnheader', textContent: '번호' }),
            makeEl('div', { className: 'cl-grid-header-cell', role: 'columnheader', textContent: '성명' }),
            makeEl('div', { className: 'cl-grid-header-cell', role: 'columnheader', textContent: '출결' }),
            makeEl('div', { className: 'cl-grid-scroller' }),
            makeEl('div', {
                className: 'cl-grid-row',
                role: 'row',
                children: [
                    makeEl('div', { className: 'cl-grid-cell', role: 'gridcell', textContent: '1' }),
                    makeEl('div', { className: 'cl-grid-cell', role: 'gridcell', textContent: '김가온' }),
                ],
            }),
        ],
    });
    const sel = makeEl('select', {
        id: 'cl-select-9999',
        attrs: { 'aria-label': '학생 선택 010-9999-8888' },
        options: [{ text: '1번 김가온', value: '1' }, { text: '2번 이하늘', value: '2' }],
        value: '1',
    });
    const inp = makeEl('input', {
        id: 'reasonBox',
        type: 'text',
        value: '비밀사유_절대노출금지',
        attrs: { 'aria-label': '출결 사유', 'data-enc': 'transkey' },
    });
    const combo = makeEl('div', { id: 'cl-combo-1001', className: 'cl-combobox', role: 'combobox', attrs: { 'aria-label': '출결 구분' } });
    const tab = makeEl('div', { className: 'cl-tabfolder-item cl-selected', textContent: '일일출결관리 900101-1234567' });
    const kcModal = makeEl('div', {
        className: 'kc-cert-position',
        children: [
            makeEl('table', { children: [makeEl('tr', { children: [makeEl('td', { textContent: '구분' })] })] }),
            makeEl('input', { className: 'kc-pw-box', type: 'password', attrs: { 'aria-label': '현재 경로 C:\\Users\\SecretName\\Documents' } }),
        ],
    });
    const excelBtn = makeEl('div', { className: 'cl-control cl-button', role: 'button', textContent: '엑셀업로드' });
    const searchBtn = makeEl('div', { className: 'cl-control cl-button', role: 'button', textContent: '조회' });
    const root = makeEl('html', { children: [kcModal, tab, excelBtn, searchBtn, grid, sel, inp, combo] });

    const { context } = loadNeis(root, { title: '나이스 출결 010-1234-5678 test@school.kr' });
    const diag = JSON.parse(vm.runInContext('JSON.stringify(inspectNeisStructure())', context));
    const dumped = JSON.stringify(diag);

    assert.ok(diag.frameworks.includes('exbuilder6'));
    assert.equal(diag.grids.length, 1);
    assert.equal(diag.skippedHiddenGrids, 1);
    assert.deepEqual(diag.grids[0].headers, ['번호', '성명', '출결']);
    assert.equal(diag.grids[0].idKind, 'dynamic');
    assert.equal(diag.grids[0].visibleRows, 1);
    assert.equal(diag.grids[0].directInputsInRows, 0);
    assert.equal(diag.grids[0].virtualScrollHint, true);
    assert.deepEqual(diag.grids[0].rowShapes, [['숫자 1자리', '글 3자']]);   // 이름은 '글 3자' 모양만
    assert.equal(diag.controls.counts.customCombobox, 1);
    assert.equal(diag.recommendedMode, 'file-upload');
    assert.deepEqual(diag.excelOrBatchButtons, ['엑셀업로드']);
    assert.ok(diag.buttons.includes('조회'));
    const selSample = diag.controls.samples.find(s => s.tag === 'select');
    assert.equal(selSample.optionCount, 2);
    assert.ok(diag.securityHints.includes('transkey'));
    assert.ok(diag.securityHints.includes('data-enc'));

    // 개인정보·값·숨긴 인증서 창 원천 차단 검증
    assert.ok(!dumped.includes('김가온'));
    assert.ok(!dumped.includes('이하늘'));
    assert.ok(!dumped.includes('비밀사유'));
    assert.ok(!dumped.includes('SecretName'));
    assert.ok(!dumped.includes('kc-pw-box'));
    assert.ok(!dumped.includes('010-9999-8888'));
    assert.ok(!dumped.includes('010-1234-5678'));
    assert.ok(!dumped.includes('900101-1234567'));
    assert.ok(!dumped.includes('test@school.kr'));
    assert.ok(diag.title.includes('[전화]'));
    assert.ok(diag.title.includes('[이메일]'));
});

test('fillFields({ dryRun: true }) 는 값·체크·이벤트를 건드리지 않고 초록 점선과 지우기 막대만 표시', () => {
    const lbl1 = makeEl('label', { attrs: { for: 'pracReason' }, textContent: '출결 사유' });
    const inp = makeEl('textarea', { id: 'pracReason', value: '원래글' });
    const lbl2 = makeEl('label', { attrs: { for: 'pracDoc' }, textContent: '증빙서류' });
    const chk = makeEl('input', { id: 'pracDoc', type: 'checkbox', checked: false });
    const lbl3 = makeEl('label', { attrs: { for: 'pracKind' }, textContent: '출결 구분' });
    const sel = makeEl('select', { id: 'pracKind', value: '', options: [{ text: '질병조퇴', value: '질병조퇴' }] });
    const root = makeEl('html', { children: [lbl1, inp, lbl2, chk, lbl3, sel] });

    const { context, document } = loadNeis(root);
    const entries = [
        { key: '#pracReason', label: '출결 사유', type: 'textarea', value: '감기 진료' },
        { key: '#pracDoc', label: '증빙서류', type: 'checkbox', value: true },
        { key: '#pracKind', label: '출결 구분', type: 'select', value: '질병조퇴' },
        { key: '#pracKind', label: '출결 구분', type: 'select', value: '없는구분' },
    ];
    context.__entries = entries;
    const res = JSON.parse(vm.runInContext('JSON.stringify(fillFields(__entries, { dryRun: true }))', context));

    assert.equal(res.dryRun, true);
    assert.equal(res.filled, 3);
    assert.equal(res.missing.length, 1);
    // 값·체크·이벤트가 단 하나도 바뀌거나 호출되지 않아야 함
    assert.equal(inp.value, '원래글');
    assert.equal(chk.checked, false);
    assert.equal(sel.value, '');
    assert.deepEqual(inp._calls, []);
    assert.deepEqual(chk._calls, []);
    assert.deepEqual(sel._calls, []);
    // 초록 점선과 표시 막대 생성 확인
    assert.equal(inp.style.outline, '3px dashed #1b7f3b');
    assert.equal(inp.dataset.deskDry, '1');
    const layer = document.getElementById('__desk_dry_layer');
    assert.ok(layer);
    const clearBtn = document.getElementById('__desk_dry_clear');
    assert.ok(clearBtn);
    // [표시 지우기] 누르면 레이어와 점선이 깔끔히 원복
    clearBtn.onclick();
    assert.equal(document.getElementById('__desk_dry_layer'), null);
    assert.equal(inp.style.outline, '');
    assert.equal(inp.dataset.deskDry, undefined);
});

test('구조 진단: 에듀파인 목록 표는 열 제목과 줄 모양(종류·길이)만, 공문 제목 글자는 남기지 않음', () => {
    const cell = (t, extra = {}) => makeEl('td', { textContent: t, ...extra });
    const head = makeEl('tr', { children: ['선택', '문서번호', '제목', '등록일'].map(t => makeEl('th', { textContent: t })) });
    const row = makeEl('tr', { children: [
        cell('', { children: [makeEl('input', { type: 'checkbox' })] }),
        cell('가나중학교-1234'),
        cell('2027학년도 비밀공문 제목', { children: [makeEl('a', { attrs: { href: '#' }, textContent: '2027학년도 비밀공문 제목' })] }),
        cell('2026-12-03 09:10'),
    ] });
    const table = makeEl('table', { children: [makeEl('tbody', { children: [head, row] })] });   // 브라우저는 tbody 를 저절로 넣음
    const { context } = loadNeis(makeEl('html', { children: [table] }), { title: '문서등록대장' });
    const diag = JSON.parse(vm.runInContext('JSON.stringify(inspectNeisStructure())', context));
    assert.deepEqual(diag.grids[0].headers, ['선택', '문서번호', '제목', '등록일']);
    assert.deepEqual(diag.grids[0].rowShapes, [['빈칸+체크', '문서번호 모양', '글 15자+링크', '날짜+시각']]);
    const dumped = JSON.stringify(diag);
    assert.ok(!dumped.includes('비밀공문'));
    assert.ok(!dumped.includes('1234'));
});
