// 나이스 입력 칸 채우기 (0.3.2): 입력 칸 구조 보내기(값 없음) · 구조 진단 복사(개인정보 없음) ·
// 연습 모드(dryRun: 값 안 바꾸고 위치만 표시) · 업무 데스크의 채우기 요청 받아 채우기.
// 저장·제출 단추는 절대 누르지 않습니다. 채운 칸은 노랗게 표시하고, 저장은 선생님이 확인하고 직접 누릅니다.
import { loadSettings, checkBase } from './capture.js';

export const NEIS_URL = 'https://*.neis.go.kr/*';
export const PRACTICE_PATH = '/neis-practice.html';
export const PRACTICE_URLS = [
    'http://127.0.0.1/neis-practice.html*',
    'http://localhost/neis-practice.html*',
    'http://127.0.0.1:*/neis-practice.html*',
    'http://localhost:*/neis-practice.html*',
];
export const isNeis = host => /(^|\.)neis\.go\.kr$/i.test(host || '');
export const isPractice = (host, path) => /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/i.test(host || '') && (path || '') === PRACTICE_PATH;
export const isNeisTarget = (host, path) => isNeis(host) || isPractice(host, path);

// ---- 각 프레임에서 실행: 입력 칸 구조 (값은 읽지 않음) ----
export function scanFields() {
    const esc = s => (window.CSS && window.CSS.escape ? window.CSS.escape(s) : String(s).replace(/[^\w-]/g, '\\$&'));
    const uniq = sel => { try { return document.querySelectorAll(sel).length === 1; } catch { return false; } };
    const pathOf = el => {
        const parts = [];
        for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
            if (n.id && uniq('#' + esc(n.id))) { parts.unshift('#' + esc(n.id)); break; }
            let i = 1;
            for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
            parts.unshift(`${n.tagName.toLowerCase()}:nth-of-type(${i})`);
        }
        return parts.join(' > ');
    };
    const keyOf = el => {
        if (el.id && uniq('#' + esc(el.id))) return '#' + esc(el.id);
        if (el.name) {
            const s = `${el.tagName.toLowerCase()}[name="${String(el.name).replace(/"/g, '\\"')}"]`;
            if (uniq(s)) return s;
        }
        return pathOf(el);
    };
    const txt = n => (n ? (n.innerText || n.textContent || '') : '').replace(/\s+/g, ' ').trim();
    const short = t => (t && t.length <= 40 ? t : '');
    const labelOf = el => {
        if (el.id) { const l = document.querySelector(`label[for="${esc(el.id)}"]`); if (txt(l)) return txt(l); }
        const wrap = el.closest('label');
        if (wrap && txt(wrap)) return txt(wrap);
        const own = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder');
        if (own && own.trim()) return own.trim();
        const by = el.getAttribute('aria-labelledby');
        if (by) { const t = by.split(/\s+/).map(id => txt(document.getElementById(id))).join(' ').trim(); if (t) return t; }
        const cell = el.closest('td');
        if (cell) {
            for (let p = cell.previousElementSibling; p; p = p.previousElementSibling) if (short(txt(p))) return txt(p);
            const th = cell.parentElement && cell.parentElement.querySelector('th');
            if (short(txt(th))) return txt(th);
        }
        let p = el.previousElementSibling;
        for (let i = 0; p && i < 3; i++, p = p.previousElementSibling) if (short(txt(p))) return txt(p);
        return short(txt(el.parentElement)) || el.name || el.id || '';
    };
    const visible = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== 'hidden';
    const fields = [];
    for (const el of document.querySelectorAll('input, textarea, select, [contenteditable="true"]')) {
        const tag = el.tagName.toLowerCase();
        let type = tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea'
            : tag !== 'input' && el.isContentEditable ? 'editable' : String(el.type || 'text').toLowerCase();
        if (['hidden', 'password', 'submit', 'button', 'image', 'reset', 'file'].includes(type)) continue;
        if (el.disabled || !visible(el)) continue;
        if (['search', 'tel', 'email'].includes(type)) type = 'text';
        if (!['text', 'textarea', 'select', 'checkbox', 'radio', 'date', 'number', 'editable'].includes(type)) type = 'other';
        fields.push({ key: keyOf(el), label: labelOf(el).slice(0, 80), type,
            options: type === 'select' ? [...el.options].map(o => o.text.trim()).filter(Boolean).slice(0, 100) : [] });
        if (fields.length >= 300) break;
    }
    return { top: window === window.top, host: location.host, path: location.pathname, title: document.title || '', fields };
}

// ---- 각 프레임에서 실행: 정밀 구조 진단 (개인정보 원천 차단) ----
// 절대 읽지 않음: .value, 표 본문 셀(td) 글자(칸마다 종류·길이만 남김), <select> 선택지 글자(학생 이름 포함 가능).
// 제목·열 제목·이름표도 전화번호·주민번호·이메일 패턴을 자동 가림(scrub).
export function inspectNeisStructure() {
    const scrub = (s, maxLen = 40) => String(s || '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b0\d{1,2}[-.\s]?\d{3,4}[-.\s]?\d{4}\b/g, '[전화]')
        .replace(/\b\d{6}-?[1-4]\d{6}\b/g, '[주민번호]')
        .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[이메일]')
        .replace(/[A-Za-z]:\\Users\\[^\\/\s]+/gi, '[경로]')
        .slice(0, maxLen);
    const idKindOf = id => {
        const s = String(id || '').trim();
        if (!s) return 'none';
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s) || /(?:uuid|cl-|ext-gen|nexacro|w2|_gen)/i.test(s)
            || /\d{4,}/.test(s) || /[_-][0-9a-f]{6,}/i.test(s) || /-\d+-\d+/.test(s)) return 'dynamic';
        return 'static';
    };
    const clsList = el => {
        const raw = typeof el.className === 'string' ? el.className : (el.getAttribute && el.getAttribute('class')) || '';
        return raw.trim().split(/\s+/).filter(Boolean).slice(0, 6);
    };
    const txt = n => (n ? (n.innerText || n.textContent || '') : '').replace(/\s+/g, ' ').trim();
    const esc = s => (window.CSS && window.CSS.escape ? window.CSS.escape(s) : String(s).replace(/[^\w-]/g, '\\$&'));
    // 표 칸 글자의 '모양'만 (글자는 버림): 학생 이름·공문 제목은 남지 않음
    const shapeOf = raw => {
        const t = String(raw || '').replace(/\s+/g, ' ').trim();
        if (!t) return '빈칸';
        if (/^\d{4}[.\-/]\s?\d{1,2}[.\-/]\s?\d{1,2}\.?(\s*\(.\))?(\s+\d{1,2}:\d{2}(:\d{2})?)?$/.test(t)) return /\d:\d{2}/.test(t) ? '날짜+시각' : '날짜';
        if (/^\d{1,2}[.\-/]\d{1,2}(\s+\d{1,2}:\d{2})?$/.test(t)) return /:/.test(t) ? '월일+시각' : '월일';
        if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return '시각';
        if (/^[\d,]+$/.test(t)) return `숫자 ${t.replace(/,/g, '').length}자리`;
        if (/^[가-힣A-Za-z]{1,20}[-–]\d{1,8}(\s*\(\d+\))?$/.test(t)) return '문서번호 모양';
        return `글 ${t.length}자`;
    };
    const isPluginNoise = el => {
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            const id = String(n.id || '');
            const cls = typeof n.className === 'string' ? n.className : (n.getAttribute && n.getAttribute('class')) || '';
            const nm = String(n.name || '');
            if (/(?:^|\s|[_-])(kc-|kcase|pwList|pkcs12|nprotect|touchen|transkey)/i.test(`${id} ${cls} ${nm}`)) return true;
        }
        return false;
    };
    const isVisible = el => {
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            if (n.hidden || (n.getAttribute && n.getAttribute('aria-hidden') === 'true')) return false;
            const st = n.style;
            if (st && (st.display === 'none' || st.visibility === 'hidden')) return false;
            if (typeof window.getComputedStyle === 'function') {
                try {
                    const cs = window.getComputedStyle(n);
                    if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0')) return false;
                } catch {}
            }
        }
        if (typeof el.getBoundingClientRect === 'function') {
            try {
                const r = el.getBoundingClientRect();
                if (r && r.width === 0 && r.height === 0) return false;
            } catch {}
        }
        return true;
    };

    // 1) UI 프레임워크 감지
    const frameworks = [];
    const has = sel => { try { return !!document.querySelector(sel); } catch { return false; } };
    if (has('.cl-control, .cl-grid, .cl-combobox, .cl-tabfolder, [data-cl-uuid]')) frameworks.push('exbuilder6');
    if (has('.nexacontentsbox, [id*="mainframe"]') || typeof window.nexacro !== 'undefined') frameworks.push('nexacro');
    if (has('.w2grid, .w2input, .w2selectbox') || typeof window.WebSquare !== 'undefined') frameworks.push('websquare');
    if (has('.rg-root, .rg-grid') || typeof window.RealGrid !== 'undefined') frameworks.push('realgrid');
    if (has('.GMMainTable, .IBMainTable') || typeof window.IBSheet !== 'undefined') frameworks.push('ibsheet');
    if (has('.ag-root, .ag-root-wrapper')) frameworks.push('ag-grid');
    if (has('.tui-grid-container')) frameworks.push('toast-grid');
    if (!frameworks.length) frameworks.push('standard-html');

    // 2) 활성 탭/메뉴 제목
    const activeMenus = [];
    const seenMenus = new Set();
    for (const el of document.querySelectorAll('[role="tab"][aria-selected="true"], .cl-tabfolder-item.cl-selected, .active > a, h1, h2')) {
        if (isPluginNoise(el) || !isVisible(el)) continue;
        const t = scrub(txt(el), 40);
        if (t && !seenMenus.has(t)) {
            seenMenus.add(t);
            activeMenus.push(t);
            if (activeMenus.length >= 8) break;
        }
    }

    // 3) 표(그리드) 요약 (숨긴 인증서 표 제외 · 본문 셀 td 는 종류·길이 모양만, 글자는 열 제목만)
    const grids = [];
    let skippedHiddenGrids = 0;
    const gridNodes = document.querySelectorAll('.cl-grid, [role="grid"], .w2grid, .ag-root, .tui-grid-container, .rg-root, table');
    const seenGrids = new Set();
    for (const g of gridNodes) {
        if (seenGrids.has(g)) continue;
        seenGrids.add(g);
        if (isPluginNoise(g) || !isVisible(g)) { skippedHiddenGrids++; continue; }
        const headerNodes = g.querySelectorAll('thead th, [role="columnheader"], .cl-grid-header-cell, .cl-grid-header .cl-grid-cell, .ag-header-cell-text');
        const headers = [];
        for (const h of headerNodes) {
            const t = scrub(txt(h), 30);
            if (t && !headers.includes(t)) headers.push(t);
            if (headers.length >= 25) break;
        }
        const rowNodes = g.querySelectorAll('.cl-grid-detail .cl-grid-row, .cl-grid-row, tbody tr, [role="row"]:not([role="rowgroup"] [role="columnheader"]), .ag-row');
        const seenRows = new Set();
        let visibleRows = 0;
        let directInputsInRows = 0;
        for (const r of rowNodes) {
            if (seenRows.has(r)) continue;
            seenRows.add(r);
            if (r.closest && r.closest('.cl-grid-header')) continue;
            if (r.querySelector('th, [role="columnheader"]') && !r.querySelector('td, [role="gridcell"], .cl-grid-cell')) continue;
            visibleRows++;
            directInputsInRows += r.querySelectorAll('input:not([type="hidden"]), select, textarea, [contenteditable="true"], .cl-combobox, .cl-inputbox, .cl-checkbox').length;
        }
        // 열 제목이 thead 밖(첫 줄 th)에 있는 표도 제목만 읽음
        if (!headers.length) {
            const firstTh = g.querySelector('tr');
            if (firstTh && firstTh.querySelector('th') && !firstTh.querySelector('td')) {
                for (const h of firstTh.querySelectorAll('th')) {
                    const t = scrub(txt(h), 30);
                    if (t && !headers.includes(t)) headers.push(t);
                    if (headers.length >= 25) break;
                }
            }
        }
        // 줄 모양: 앞쪽 3줄의 칸마다 '종류와 길이'만 (날짜·숫자·문서번호 모양·글 n자). 칸의 글자 자체는 내보내지 않음
        const rowShapes = [];
        for (const r of seenRows) {
            if (rowShapes.length >= 3) break;
            if (r.closest && r.closest('.cl-grid-header')) continue;
            const cells = [...(r.children || [])].filter(c => c.tagName === 'TD'
                || (c.getAttribute && c.getAttribute('role') === 'gridcell')
                || String(c.className || '').split(/\s+/).includes('cl-grid-cell'));
            if (!cells.length) continue;
            rowShapes.push(cells.slice(0, 30).map(c => {
                let shape = shapeOf(txt(c));
                if (c.querySelector('a[href], [onclick]') || c.getAttribute('onclick') != null) shape += '+링크';
                if (c.querySelector('input[type="checkbox"]')) shape += '+체크';
                if (c.querySelector('img')) shape += '+그림';
                return shape;
            }));
        }
        const ariaRowCount = parseInt(g.getAttribute('aria-rowcount') || '0', 10) || 0;
        const virtualScrollHint = Boolean(
            (ariaRowCount > 0 && ariaRowCount > visibleRows)
            || g.querySelector('.cl-grid-scroller, .cl-scrollbar, .ag-body-viewport, [data-row-index]')
            || String(g.getAttribute('style') || '').includes('translateY')
        );
        grids.push({
            tag: g.tagName.toLowerCase(),
            role: g.getAttribute('role') || '',
            classes: clsList(g),
            idKind: idKindOf(g.id),
            headers,
            visibleRows,
            directInputsInRows,
            virtualScrollHint,
            rowShapes,
        });
        if (grids.length >= 20) break;
    }

    // 4) 화면에 보이는 입력 컨트롤 분포 및 대표 샘플 (.value 와 <select> 선택지 글자 절대 읽지 않음)
    const safeLabelOf = el => {
        if (el.id) {
            const l = document.querySelector(`label[for="${esc(el.id)}"]`);
            if (l) return scrub(txt(l), 40);
        }
        const own = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder');
        if (own && own.trim()) return scrub(own, 40);
        const by = el.getAttribute('aria-labelledby');
        if (by) {
            const t = by.split(/\s+/).map(id => txt(document.getElementById(id))).join(' ').trim();
            if (t) return scrub(t, 40);
        }
        const row = el.closest && el.closest('tr');
        const th = row && row.querySelector && row.querySelector('th');
        if (th) return scrub(txt(th), 40);
        return scrub(el.name || '', 40);
    };
    const counts = { input: 0, textarea: 0, select: 0, checkbox: 0, radio: 0, editable: 0, customCombobox: 0, file: 0, total: 0 };
    const samples = [];
    const fileInputs = [];
    let skippedHiddenControls = 0;
    const ctrlSel = 'input, textarea, select, [contenteditable="true"], [role="combobox"], .cl-combobox, .cl-inputbox, .cl-textarea, .cl-checkbox, .w2selectbox';
    for (const el of document.querySelectorAll(ctrlSel)) {
        if (isPluginNoise(el)) { skippedHiddenControls++; continue; }
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const classes = clsList(el);
        const rawType = String(el.type || 'text').toLowerCase();
        if (tag === 'input' && rawType === 'file') {
            counts.file++;
            if (fileInputs.length < 10) {
                fileInputs.push({ accept: scrub(el.getAttribute('accept') || '', 40), label: safeLabelOf(el), visible: isVisible(el) });
            }
            continue;
        }
        if (tag === 'input' && ['hidden', 'submit', 'button', 'image', 'reset'].includes(rawType)) continue;
        if (!isVisible(el)) { skippedHiddenControls++; continue; }
        let type = tag === 'select' ? 'select' : (tag === 'textarea' || classes.includes('cl-textarea')) ? 'textarea'
            : (tag !== 'input' && el.isContentEditable) ? 'editable'
            : (tag !== 'input' && (role === 'combobox' || classes.some(c => /combobox|selectbox/i.test(c)))) ? 'customCombobox'
            : (tag !== 'input' && classes.includes('cl-checkbox')) ? 'checkbox'
            : (tag !== 'input' && classes.includes('cl-inputbox')) ? 'inputbox'
            : rawType;
        counts.total++;
        if (type === 'select') counts.select++;
        else if (type === 'textarea') counts.textarea++;
        else if (type === 'checkbox') counts.checkbox++;
        else if (type === 'radio') counts.radio++;
        else if (type === 'editable') counts.editable++;
        else if (type === 'customCombobox') counts.customCombobox++;
        else counts.input++;

        if (samples.length < 25) {
            const item = {
                tag,
                type,
                role,
                classes,
                idKind: idKindOf(el.id),
                label: safeLabelOf(el),
                readonly: !!(el.readOnly || el.getAttribute('aria-readonly') === 'true'),
                disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true'),
            };
            if (tag === 'select') item.optionCount = el.options ? el.options.length : 0;
            samples.push(item);
        }
    }

    // 5) 화면에 보이는 주요 단추 · 엑셀/일괄등록 지원 여부 자동 판별 (Q10: 파일 기반 우선 판단)
    const buttons = [];
    const seenButtons = new Set();
    const excelOrBatchButtons = [];
    const EXCEL_BTN_RE = /엑셀|excel|업로드|올리기|양식|서식|내려받기|다운로드|일괄|불러오기|가져오기|파일\s*선택/i;
    for (const b of document.querySelectorAll('button, [role="button"], .cl-button, input[type="button"], input[type="submit"]')) {
        if (isPluginNoise(b) || !isVisible(b)) continue;
        const label = scrub(txt(b) || b.getAttribute('aria-label') || b.getAttribute('title') || (b.tagName === 'INPUT' ? b.value : ''), 30);
        if (!label || seenButtons.has(label)) continue;
        seenButtons.add(label);
        if (buttons.length < 40) buttons.push(label);
        if (EXCEL_BTN_RE.test(label) && excelOrBatchButtons.length < 15) excelOrBatchButtons.push(label);
    }
    const recommendedMode = (excelOrBatchButtons.some(l => /엑셀|excel|업로드|올리기|양식|일괄|가져오기|불러오기/i.test(l))
        || fileInputs.some(f => /xls|csv|sheet/i.test(f.accept))) ? 'file-upload' : 'grid-or-form';

    // 6) iframe · shadowRoot · 키보드 보안 힌트
    const iframes = document.querySelectorAll('iframe, frame').length;
    let openShadowRoots = 0;
    const secWords = ['transkey', 'touchen', 'nprotect', 'npk', 'astx', 'e2e', 'data-enc', 'tk_'];
    const secFound = new Set();
    const scanText = s => {
        const low = String(s || '').toLowerCase();
        if (!low) return;
        for (const w of secWords) if (low.includes(w)) secFound.add(w);
    };
    const allEls = document.querySelectorAll('*');
    const maxScan = Math.min(allEls.length, 2500);
    for (let i = 0; i < maxScan; i++) {
        const n = allEls[i];
        if (n.shadowRoot) openShadowRoots++;
        if (n.id) scanText(n.id);
        if (typeof n.className === 'string' && n.className) scanText(n.className);
        if (n.tagName === 'SCRIPT' && n.src) scanText(n.src);
        if (n.attributes) {
            for (let a = 0; a < n.attributes.length; a++) {
                const attr = n.attributes[a];
                if (attr && attr.name && attr.name !== 'value') {
                    scanText(attr.name);
                    if (/^data-(?:enc|tk|sec|e2e)/i.test(attr.name)) scanText(attr.value);
                }
            }
        }
    }

    return {
        top: window === window.top,
        host: location.host,
        path: location.pathname,
        hash: scrub(location.hash || '', 60),
        title: scrub(document.title || '', 60),
        frameworks,
        activeMenus,
        recommendedMode,
        excelOrBatchButtons,
        buttons,
        fileInputs,
        grids,
        skippedHiddenGrids,
        controls: { counts, samples, skippedHiddenControls },
        iframes,
        openShadowRoots,
        securityHints: [...secFound],
    };
}

// 팝업 [나이스 구조 진단 복사 (개인정보 없음)]: 모든 프레임에서 구조 진단 수집
export async function diagnoseTab(tabId) {
    const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: inspectNeisStructure });
    const frames = res.map(r => r.result).filter(Boolean);
    return {
        capturedAt: new Date().toISOString(),
        privacyNote: '입력값(.value), 선택지 글자(학생 이름 등)는 읽지 않았고, 표 본문(td)은 칸마다 종류·길이(예: 날짜, 글 23자)만 남겼으며 전화번호·주민번호·이메일 패턴은 자동 가렸습니다.',
        frames,
    };
}

// ---- 한 프레임에서 실행: 칸 채우기 또는 연습 모드(dryRun: 값 변경·이벤트 없이 위치만 표시) ----
// 저장된 이름표와 지금 화면의 이름표가 다르면 그 칸은 건드리지 않음 (엉뚱한 칸을 채우지 않게).
// 저장·제출 단추는 절대 누르지 않음.
export function fillFields(entries, opts = {}) {
    const dryRun = !!(opts && opts.dryRun);
    const res = { filled: 0, missing: [], dryRun };

    // 이전 연습 표시 정리
    const clearDry = () => {
        const layer = document.getElementById('__desk_dry_layer');
        if (layer) layer.remove();
        for (const n of document.querySelectorAll('[data-desk-dry="1"]')) {
            n.style.outline = n.dataset.deskDryPrevOutline || '';
            delete n.dataset.deskDry;
            delete n.dataset.deskDryPrevOutline;
        }
    };
    clearDry();

    const setValue = (el, v) => {   // 화면 프로그램(프레임워크)이 바뀐 값을 알아채게 원래 값 넣는 법으로
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype
            : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        const d = Object.getOwnPropertyDescriptor(proto, 'value');
        if (d && d.set) d.set.call(el, v); else el.value = v;
    };
    const fire = el => ['keydown', 'keyup', 'input', 'change', 'blur'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
    const sameLabel = (el, want) => {   // 저장한 이름표가 지금 칸 주변에 있는지 (이름표가 이름·번호뿐이었으면 그 값으로 비교)
        if (!want || el.name === want || el.id === want) return true;
        const txt = n => (n ? (n.innerText || n.textContent || '') : '');
        const near = [el.closest('label'), el.closest('td'), el.closest('tr'), el.parentElement, el.previousElementSibling,
            el.id ? document.querySelector(`label[for="${el.id}"]`) : null].map(txt).join(' ').replace(/\s+/g, ' ');
        return near.includes(String(want).replace(/\s+/g, ' ').slice(0, 15));
    };

    let dryLayer = null;
    if (dryRun) {
        dryLayer = document.createElement('div');
        dryLayer.id = '__desk_dry_layer';
        dryLayer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;';
    }

    for (const e of entries) {
        let el = null;
        try { el = document.querySelector(e.key); } catch { el = null; }
        if (!el) { res.missing.push(e.label); continue; }
        if (!sameLabel(el, e.label)) { res.missing.push(`${e.label} (이름표가 달라 건너뜀)`); continue; }

        if (e.type === 'select') {
            const want = String(e.value).trim();
            const opt = [...(el.options || [])].find(o => o.text.trim() === want || o.value === want);
            if (!opt) { res.missing.push(`${e.label} (선택지에 '${want}' 없음)`); continue; }
            if (!dryRun) {
                el.focus();
                setValue(el, opt.value);
                fire(el);
            }
        } else if (dryRun) {
            // 연습 모드: value·checked·textContent 변경 및 click/focus/dispatchEvent 전면 금지
        } else if (e.type === 'checkbox' || e.type === 'radio') {
            if (el.checked !== !!e.value) el.click();
        } else if (e.type === 'editable') {
            el.focus();
            el.textContent = String(e.value);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('blur', { bubbles: true }));
        } else {
            el.focus();
            setValue(el, String(e.value));
            fire(el);
        }

        if (dryRun) {
            el.dataset.deskDryPrevOutline = el.style.outline || '';
            el.dataset.deskDry = '1';
            el.style.outline = '3px dashed #1b7f3b';
            const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { top: 0, left: 0 };
            const valText = typeof e.value === 'boolean' ? (e.value ? '선택' : '해제') : String(e.value).slice(0, 24);
            const tip = document.createElement('div');
            tip.className = '__desk_dry_badge';
            tip.textContent = `[연습] ${e.label}: ${valText}`;
            tip.style.cssText = `position:fixed;top:${Math.max(4, Math.round(rect.top) - 22)}px;left:${Math.max(4, Math.round(rect.left))}px;`
                + 'background:#1b7f3b;color:#fff;font:600 11px/1.3 sans-serif;padding:2px 6px;border-radius:4px;'
                + 'box-shadow:0 1px 4px rgba(0,0,0,.25);white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;';
            dryLayer.appendChild(tip);
        } else {
            el.style.outline = '3px solid #f5c400';
            el.style.backgroundColor = '#fff8cc';
        }
        res.filled++;
    }

    if (dryRun && dryLayer && res.filled > 0) {
        const bar = document.createElement('div');
        bar.id = '__desk_dry_bar';
        bar.style.cssText = 'position:fixed;right:16px;bottom:16px;pointer-events:auto;display:flex;align-items:center;gap:10px;'
            + 'background:#134e2a;color:#fff;padding:10px 14px;border-radius:10px;font:600 13px/1.4 sans-serif;'
            + 'box-shadow:0 4px 14px rgba(0,0,0,.28);';
        const info = document.createElement('span');
        info.textContent = `연습 모드(값 안 바꿈) · ${res.filled}칸 위치 확인됨`;
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.id = '__desk_dry_clear';
        closeBtn.textContent = '표시 지우기';
        closeBtn.style.cssText = 'background:#fff;color:#134e2a;border:0;border-radius:6px;padding:4px 10px;font:600 12px/1.3 sans-serif;cursor:pointer;';
        closeBtn.onclick = clearDry;
        bar.appendChild(info);
        bar.appendChild(closeBtn);
        dryLayer.appendChild(bar);
        document.documentElement.appendChild(dryLayer);
    }
    return res;
}

async function desk(path, opts = {}) {
    const s = await loadSettings();
    if (!s.key) throw new Error('연결 키가 없습니다. 확장 프로그램 옵션에서 키를 넣으세요');
    let r;
    try {
        r = await fetch(checkBase(s.base) + path, { ...opts, headers: { 'Content-Type': 'application/json', 'X-Desk-Capture-Key': s.key } });
    } catch {
        throw new Error('업무 데스크에 연결하지 못했습니다 (켜져 있는지, 옵션의 주소가 맞는지 확인)');
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `업무 데스크가 거절했습니다 (${r.status})`);
    return data;
}

// 팝업 [입력 칸 구조 보내기]: 입력 칸이 있는 프레임마다 양식으로 저장 (나이스 + 가짜 연습 화면 허용)
export async function sendForms(tabId) {
    const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: scanFields });
    const frames = res.map(r => r.result).filter(f => f && isNeisTarget(f.host, f.path) && f.fields.length);
    if (!frames.length) throw new Error('이 화면에서 입력 칸을 찾지 못했습니다 (나이스 또는 가짜 연습 화면에서 눌러 주세요)');
    const top = res.map(r => r.result).find(f => f && f.top) || {};
    let fields = 0;
    for (const f of frames) {
        const title = [top.title, f.top ? '' : f.path.split('/').pop()].filter(Boolean).join(' · ');
        const r = await desk('/capture/form', { method: 'POST', body: JSON.stringify({ host: f.host, frame_path: f.path, title, fields: f.fields }) });
        fields += r.fields;
    }
    return { forms: frames.length, fields };
}

// 업무 데스크의 채우기 요청을 채움(또는 연습 모드로 위치만 표시).
// 가져가기 전에 확인하므로 대상 탭이 앞에 없으면 아무것도 바꾸지 않음.
export async function fillNow({ auto = false, toast = null } = {}) {
    const { job } = await desk('/capture/fill?peek=1');
    if (!job) return null;
    if (!isNeisTarget(job.host, job.frame_path)) throw new Error('나이스 또는 가짜 연습 화면만 채웁니다');
    const proto = isPractice(job.host, job.frame_path) ? 'http' : 'https';
    const tabs = await chrome.tabs.query({ url: `${proto}://${job.host}/*` });
    let target = null;
    for (const tab of tabs) {
        const fr = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => location.pathname })
            .catch(() => []);
        const hit = fr.find(r => r.result === job.frame_path);
        if (hit) { target = { tab, frameId: hit.frameId }; break; }
    }
    const front = target && target.tab.active && (await chrome.windows.get(target.tab.windowId)).focused;
    if (!front) {   // 가져가지 않음: 요청은 그대로 기다림
        if (!auto && toast) {
            const here = (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
            if (here) await toast(here.id, target
                ? `「${job.title}」 화면을 앞에 두고 다시 누르세요`
                : `「${job.title}」 화면을 연 뒤 다시 누르세요`, false);
        }
        return { waiting: true };
    }
    const { job: taken } = await desk('/capture/fill?wait=0');   // 이제 가져감
    if (!taken) return null;
    const dryRun = !!taken.dry_run;
    const report = result => desk('/capture/fill/result', { method: 'POST', body: JSON.stringify({ id: taken.id, dry_run: dryRun, ...result }) });
    try {
        // 채우기(또는 연습) 전에 화면 위에서 반드시 물어봄 (칸을 모두 보여 줌)
        const lines = taken.entries.map(e => `· ${e.label}: ${typeof e.value === 'boolean' ? (e.value ? '선택' : '해제') : String(e.value).slice(0, 40)}`);
        const confirmMsg = dryRun
            ? `[연습 모드 · 미리보기만] 「${taken.title}」 ${taken.entries.length}칸의 위치를 초록 점선으로 표시할까요?\n값은 절대 바뀌지 않으며, 저장 단추도 누르지 않습니다.\n\n${lines.join('\n')}`
            : `업무 데스크에서 「${taken.title}」 ${taken.entries.length}칸을 채울까요?\n저장 단추는 누르지 않습니다. 채운 뒤 내용을 확인하고 직접 저장하세요.\n\n${lines.join('\n')}`;
        const ok = await chrome.scripting.executeScript({ target: { tabId: target.tab.id },
            args: [confirmMsg],
            func: msg => window.confirm(msg) }).then(r => r[0]?.result === true);
        if (!ok) {
            await report({ filled: 0, missing: [], error: '선생님이 취소함' });
            return { cancelled: true };
        }
        const [r] = await chrome.scripting.executeScript({ target: { tabId: target.tab.id, frameIds: [target.frameId] }, func: fillFields, args: [taken.entries, { dryRun }] });
        const result = r?.result || { filled: 0, missing: taken.entries.map(e => e.label), dryRun };
        await report(result);
        if (toast) {
            const msg = dryRun
                ? `[연습 모드 · 미리보기만] ${result.filled}칸 위치를 확인했습니다(값 안 바꿈)${result.missing.length ? ` · 못 찾은 칸 ${result.missing.length}` : ''}`
                : `${result.filled}칸을 채웠습니다${result.missing.length ? ` · 못 채운 칸 ${result.missing.length}` : ''}. 내용을 확인하고 직접 저장하세요`;
            await toast(target.tab.id, msg, result.missing.length === 0);
        }
        return result;
    } catch (e) {
        await report({ filled: 0, missing: [], error: e.message }).catch(() => {});
        throw e;
    }
}
