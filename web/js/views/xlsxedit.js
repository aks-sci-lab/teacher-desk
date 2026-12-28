// 📊 엑셀(.xlsx) 편집기 — 기존 파일은 원본 서식 보존 패치, 새 엑셀은 서식·병합·범위 편집 지원
import { api } from '../api.js';
import { el, clear, guarded, toast, download } from '../ui.js';
import { askUnsaved } from '../edkit/closeask.js';
import { openTab, closeTab, emit } from '../shell.js';
import {
    Book, evalCell, isNumericText, keepsText, normalizeSheet,
    snapshotOrig, collectDiffs, addCachedValues, formulaValues, rangeBounds, rangeRefText, rangeStats,
} from './xlsxcalc.js';
import { viewButton, drawViewButton } from '../hwp/viewmode.js';
import { buildPanel, syncHead, syncOutput } from './xlsxtools.js';
import { renderSheetTabs, guardUnload } from './xlsxsheets.js';
import { barFolded, barPlace, setPlace } from '../edkit/bar.js';
import { statusBar } from '../edkit/status.js';
import { rebaseAfterSave, askOnConflict, markSaved, stampUndo, isUnsaved } from './xlsxsave.js';
import { renderGrid, renderBody, scrollToCell, watchColumnSnap, measureRows } from './xlsxgrid.js';
import { effStyle, formatValue, asDateText, styleClass, fmtDiffs, snapshotFmt, parseInput, applyFmt, timeText, timeInput } from './xlsxfmt.js';
import { attachFormulaHelp, formulaKeys, clearRefMarks } from './xlsxfx.js';
import { layoutSnap, snapshotLayout, layoutDiffs, afterResize } from './xlsxlayout.js';
import { onGridKey, onPaste, copyRange, cutRange, historyStep, setupGridExtras, placeGridExtras, editKeys, resetKeyIn, arrowAfterIme, growSheet, xlsxSaveKey, backToGrid } from './xlsxkeys.js';

import { printKeyAnywhere } from './docprint.js';
import { openXlsxPrint } from './xlsxprint.js';
import { bindDropZone } from '../filedrag.js';
import { DROP_EXTS, openDropped } from './opendrop.js';
import * as CMT from './xlsxcomment.js';

const MAX_UNDO = 40;

let seq = 0;
const editors = new Map();
const openIds = new Map();
guardUnload(editors);   // 저장 안 한 고침이 있으면 새로 고침·창 닫기 전에 물음 (한글 편집기와 같음)

function srcKeyOf(src) {
    if (src.path) return `path:${src.path}`;
    if (src.output) return `output:${src.output}`;
    if (src.itemId) return `item:${src.itemId}`;   // 받은 자료 원본: 두 번 눌러도 창 하나
    return null;
}

class XlsxEditor {
    constructor(pane, tab, src) {
        this.pane = pane;
        this.tab = tab;
        this.src = { ...src };
        this.id = src.id;
        this.source = src.blank ? 'blank' : (src.localData ? 'local' : (src.output ? 'output' : 'folder'));
        this.existing = this.source !== 'blank';
        this.tmpId = src.localData?.tmp_id || '';
        this.targetPath = '';
        this.targetOutput = '';
        this.name = src.name || '새 엑셀.xlsx';
        this.sheets = [];
        this.origSnap = new Map();
        this.structOps = [];   // X6 저장 때 보낼 줄·열 넣기/지우기 (기존 파일)
        this.active = 0;
        this.sel = { r: 0, c: 0 };
        this.selEnd = { r: 0, c: 0 };
        this.dragMode = null;
        this.editing = false;
        this.viewing = !!src.view;   // 미리보기: 편집 막대·고치기 막고 보기만 (선생님 12-11, 한글 미리보기와 같음)
        this.dirty = false;
        this.saving = false;
        this.forceClose = false;
        this.undoStack = [];
        this.redoStack = [];
        this.cellMap = new Map();
        this.loaded = false;
        this._onDocUp = () => { this.dragMode = null; };
        document.addEventListener('mouseup', this._onDocUp);
        this.buildShell();
        xlsxSaveKey(this);
        bindDropZone(this.pane, { accept: DROP_EXTS, acceptDesk: true, onOsFiles: guarded(([file]) => openDropped({ file })), onDeskFile: guarded(f => openDropped(f)), onReject: msg => toast(msg, 'error') });
        printKeyAnywhere(this, () => openXlsxPrint(this));
        this.load();
    }

    buildShell() {
        const panel = buildPanel(this);
        this.bannerEl = el('div.xlsx-banner', { hidden: true }, '앞 2000줄만 보여요 (저장할 때 나머지 줄은 그대로 지켜져요)');
        this.refEl = el('span.xlsx-ref', 'A1');
        this.fxInp = el('textarea.xlsx-fx-inp', {
            rows: 1, spellcheck: false, placeholder: '값 또는 수식 (=SUM(A1:A5))',
            onfocus: () => { if (this.isLocked(this.sel.r, this.sel.c)) { this.fxInp.blur(); toast('이 칸은 엑셀에서 고쳐 주세요', 'error'); } },
            onkeydown: e => {
                if (formulaKeys(this, e)) return;   // 함수 목록 고르기 (X5b)
                if (e.key === 'Enter' && e.altKey) { e.preventDefault(); this.fxInp.setRangeText('\n', this.fxInp.selectionStart, this.fxInp.selectionEnd, 'end'); }
                else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); this.setCell(this.sel.r, this.sel.c, this.fxInp.value); this.moveSel(1, 0); this.focusGrid(); }
                else if (e.key === 'Escape') { e.preventDefault(); this.syncFx(); this.focusGrid(); }
            },
            onblur: () => {
                this.pointRef = null; clearRefMarks(this);
                if (this.isLocked(this.sel.r, this.sel.c)) return;
                if (this.sheet() && this.fxInp.value !== this.editText(this.sel.r, this.sel.c)) this.setCell(this.sel.r, this.sel.c, this.fxInp.value);
            },
        });
        attachFormulaHelp(this, this.fxInp);
        this.gridWrap = el('div.xlsx-grid-wrap', { tabIndex: 0 });
        this.filterBar = el('div.xlsx-filterbar', { hidden: true });
        this.gridWrap.addEventListener('keydown', e => onGridKey(this, e));
        this.gridWrap.addEventListener('paste', e => onPaste(this, e));
        this.gridWrap.addEventListener('scroll', () => {
            if (this.editing || this._scrollRaf) return;
            this._scrollRaf = requestAnimationFrame(() => {
                this._scrollRaf = 0;
                if (this.editing) return;   // 그 사이 글을 치기 시작했으면 다시 그리지 않음 (쓰던 입력칸이 지워져 글자가 빠졌음 12-24)
                renderBody(this); placeGridExtras(this);
            });
        });
        setupGridExtras(this);
        watchColumnSnap(this);   // 열이 줄 번호 밑에 반쯤 걸리지 않게 (12-21)
        const stBar = statusBar('xlsx-status');   // D4 아래 상태 줄: 시트 탭 · 고른 칸 합계·평균 (한글 편집기와 같은 모양, edkit/status.js)
        this.sheetBar = stBar.where; this.statsEl = stBar.sum;

        const main = el('div.xlsx-main',
            this.bannerEl,
            el('div.xlsx-fx', this.refEl, el('span.xlsx-fx-lbl', 'fx'), this.fxInp),
            this.filterBar, this.gridWrap, stBar.bar);
        // 12-21 선생님 "화면이 이원화되어있어": 한글 편집기와 같은 틀(.hwp-wrap — 막대 자리·접기·오른쪽 새로 시작 칸까지 같은 칸 나눔·같은 기억)
        this.wrap = el(`div.hwp-wrap.xlsx-wrap.${barPlace()}${barFolded() ? '.fold' : ''}`, panel, main);
        this.panel = panel;
        clear(this.pane, this.wrap);
        backToGrid(this);
        this.place(barPlace(), true);
        import('./hwpstart.js').then(m => { if (this.wrap.isConnected && !this.gone) this.shelf = m.mountShelf(this); }).catch(() => { /* 칸 없이도 편집은 됨 */ });
        this.setViewing(this.viewing);
    }

    // 미리보기 ↔ 고치기: 왼쪽 편집 막대·수식 입력칸은 CSS(.xlsx-wrap.viewing)로 숨기고, 칸 고치기·붙여넣기·지우기는 막음
    setViewing(v) {
        this.viewing = !!v;
        this.wrap.classList.toggle('viewing', this.viewing);
        this.fxInp.readOnly = this.viewing || this.isLocked(this.sel.r, this.sel.c);
        drawViewButton(this.tab.spec?.viewBtn, this.viewing, this.failed);
        if (!this.viewing) this.focusGrid({ preventScroll: true });
    }

    place(v, quiet) { setPlace(this, v, quiet); }   // 막대 자리 [왼쪽|위|오른쪽] — 한글 편집기와 같은 기억 (edkit/bar.js)

    viewHint() { toast('미리보기예요. 고치려면 위 [✎ 고치기]를 누르거나 칸을 두 번 누르세요.', '', 4000); }

    async load() {
        try {
            let res = null;
            if (this.source === 'blank' && this.targetPath) { this.source = 'folder'; this.existing = true; this.src.path = this.targetPath; }   // 새 엑셀을 업무 폴더에 저장한 뒤 다시 열기
            if (this.source === 'blank' && this.targetOutput) {   // 만든 문서에 저장한 뒤 다시 열기 (12-27: 빈 표로 열렸음)
                this.source = 'output'; this.existing = true; this.src.output = this.name = this.targetOutput;
                syncOutput(this, this.targetOutput);
            }
            if (this.source === 'blank') this.sheets = [normalizeSheet({ name: 'Sheet1', rows: [['']] }, 0)];
            else if (this.source === 'local') { res = this.src.localData; this.sheets = (res.sheets || []).map(normalizeSheet); }
            else if (this.source === 'output') { res = await api.get(`/api/xlsxedit/file?output=${encodeURIComponent(this.src.output)}`); this.sheets = (res.sheets || []).map(normalizeSheet); }
            else { res = await api.get(`/api/xlsxedit/file?path=${encodeURIComponent(this.src.path)}`); this.sheets = (res.sheets || []).map(normalizeSheet); }
            if (!this.sheets.length) this.sheets = [normalizeSheet({ name: 'Sheet1', rows: [['']] }, 0)];
            if (this.source === 'folder' && res?.path && res.path !== this.src.path) {   // 연 뒤에 옮긴 파일: 새 자리로
                this.src.path = res.path;
                if (this.targetPath) this.targetPath = res.path;   // 이 탭이 저장한 파일일 때만: 그냥 연 서식이면 서식에 덮어쓰게 됨 (12-28)
                this.tab.spec.file = { path: res.path, name: res.name, ext: '.xlsx' };
                this.savedName = res.name;
                if (this.rekey(this.src, res.name)) { this.tab.setFile?.(this.tab.spec.file); syncHead(this, res.path); }
            }
            if (this.existing) { this.origSnap = snapshotOrig(this.sheets); this.baseSha = res?.sha || ''; }
            this.xfs = res?.xfs?.length ? res.xfs : [{}];
            snapshotFmt(this.sheets); snapshotLayout(this.sheets);
            this.undoStack.length = 0; this.redoStack.length = 0; this.valuesTouched = this.sheets.some(s => s.recalc); this.structOps = [];   // 다시 열면(판 되돌리기 포함) 되돌리기 기록은 새로
            this.loaded = true; this.failed = false;
            drawViewButton(this.tab.spec?.viewBtn, this.viewing);
            markSaved(this, '고친 것 없음');   // 저장 상태 글은 한글 편집기와 같은 말 (D2)
            this.renderSheets();
            this.renderGrid();
            this.syncFx();
        } catch (err) {
            this.failed = true;   // 같은 파일을 다시 누르면 그 탭에서 다시 엶
            drawViewButton(this.tab.spec?.viewBtn, this.viewing, true);
            this.setState('열기 실패', false);
            toast(err?.message || '엑셀 파일을 열지 못했습니다', 'error');
        }
    }

    sheet() { return this.sheets[this.active]; }
    isLocked(r, c) { return !!this.sheet()?.lockedSet?.has(`${r},${c}`); }
    bounds() { return rangeBounds(this.sel, this.selEnd); }
    setState(text, dirty) { this.dirty = dirty; this.stateEl.textContent = text; this.stateEl.classList.toggle('dirty', dirty); }
    // other: 되돌리기에 안 남는 고침(새 엑셀의 파일 이름) — 되돌려도 '저장하지 않은 고침' 이 남아야 함
    markDirty({ other = false } = {}) {
        if (other) this.otherEdits = true;
        const on = isUnsaved(this);   // 다 되돌리면 한글 편집기처럼 표시도 사라짐
        if (!on) this.valuesTouched = this.savedTouched;
        this.setState(on ? '● 저장하지 않은 고침' : this.savedText, on);
        this.undoBtn.disabled = !this.undoStack.length;
        CMT.sync(this);
    }

    // 칸 값 묶음([{r, c, prev}]) 또는 종류 있는 기록({kind, …}, xlsxkeys.js UNDO_KINDS)
    pushUndo(entries) {
        if (Array.isArray(entries) && !entries.length) return;
        if (Array.isArray(entries) || entries.kind === 'multi') this.valuesTouched = true;   // 값을 고쳤음 → 못 계산한 옛 값은 흐리게
        this.undoStack.push(Array.isArray(entries) ? { sheetIdx: this.active, entries } : { sheetIdx: this.active, ...entries });
        this.redoStack.length = 0;
        if (this.redoBtn) this.redoBtn.disabled = true;
        stampUndo(this);
        if (this.undoStack.length > MAX_UNDO) this.undoBase = this.undoStack.shift().no;
        this.undoBtn.disabled = false;
    }

    undo() { historyStep(this, false); }
    redo() { historyStep(this, true); }
    focusGrid() { (this.keyIn || this.gridWrap).focus({ preventScroll: true }); }

    // 여러 칸을 한꺼번에 그리는 동안은 셈한 값을 같이 씀 (칸마다 처음부터 셈하지 않게)
    withCalc(fn) {
        if (this.book) return fn();
        this.book = new Book(this.sheets);
        try { return fn(); } finally { this.book = null; }
    }

    displayValue(sh, r, c) {
        const raw = sh.rows[r]?.[c] ?? '';
        if (!raw.startsWith('=')) return raw;
        const res = evalCell(this.book || new Book(this.sheets), sh, r, c);
        if (res.ok) return asDateText(res.value, effStyle(this, sh, r, c).nf);
        const key = `${r},${c}`;
        // 화면이 계산 못 하는 수식(바깥 파일·배열 수식 등): 파일에 저장된 값. 값을 고친 뒤면 흐리게(엑셀에서 열면 다시 계산됨)
        if (sh.cached[key] != null && this.origSnap.get(sh.part)?.get(key) === raw) { this.staleShown = !!this.valuesTouched; return sh.cached[key]; }
        this.uncalc = true;
        return raw;
    }

    renderGrid() { renderGrid(this); }

    // 고칠 때·수식 줄에 보일 글: 칸 값 그대로, 시각만 든 칸은 0.354… 대신 8:30
    editText(r, c) {
        const sh = this.sheet(), raw = sh?.rows[r]?.[c] ?? '';
        return (raw && timeText(raw, effStyle(this, sh, r, c).nf)) ?? raw;
    }

    applyCellLook(sh, td, txt, r, c) {
        const key = `${r},${c}`;
        const st = effStyle(this, sh, r, c);
        this.staleShown = false; this.uncalc = false;
        const asText = keepsText(sh, r, c);   // 글자로 적힌 '03' 은 형식 안 따르고 그대로·왼쪽
        const val = asText ? sh.rows[r][c] : this.displayValue(sh, r, c), disp = asText ? val : formatValue(val, st.nf);
        td.classList.toggle('stale', this.staleShown);
        txt.textContent = disp;
        const locked = sh.lockedSet.has(key);
        td.classList.toggle('wrap', !!st.wrap);
        const cls = styleClass(this, st);
        if (td._xs !== cls) { if (td._xs) td.classList.remove(td._xs); if (cls) td.classList.add(cls); td._xs = cls; }
        td.classList.toggle('num', !st.h && !asText && isNumericText(val));
        td.classList.toggle('locked', locked);
        td.title = locked ? '배열 수식 칸은 엑셀에서 고쳐 주세요' : this.staleShown ? `${sh.rows[r][c]} (엑셀에서 열면 다시 계산돼요)` : this.uncalc ? `${sh.rows[r][c]} (앱이 계산하지 못하는 수식이에요. 엑셀에서 열면 계산돼요)` : (sh.rows[r][c]?.startsWith('=') ? sh.rows[r][c] : '');
    }

    startResize(e, colIdx, th) {
        e.preventDefault(); e.stopPropagation();
        if (this.viewing) return this.viewHint();
        const startX = e.clientX, startW = th.getBoundingClientRect().width, snap = layoutSnap(this.sheet());
        let moved = false;
        const onMove = ev => { moved = true; const w = Math.max(24, Math.min(960, Math.round(startW + ev.clientX - startX))); th.style.width = `${w}px`; this.sheet().colWidths[colIdx] = w; };
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); if (moved) { afterResize(this, snap); this.renderGrid(); } };
        document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    }

    highlightSel() {
        if (!this.tbl) return;
        const sh = this.sheet(), b = this.bounds();
        this.tbl.querySelectorAll('.sel, .in-range').forEach(x => x.classList.remove('sel', 'in-range'));
        this.tbl.querySelectorAll('th.on').forEach(x => x.classList.remove('on'));
        for (let r = b.r1; r <= b.r2; r++) {
            this.tbl.querySelector(`th.xlsx-rn[data-r="${r}"]`)?.classList.add('on');
            for (let c = b.c1; c <= b.c2; c++) {
                const td = this.cellMap.get(`${r},${c}`);
                if (!td) continue;
                td.classList.add(r === this.sel.r && c === this.sel.c ? 'sel' : 'in-range');
            }
        }
        for (let c = b.c1; c <= b.c2; c++) this.tbl.querySelector(`thead th[data-c="${c}"]`)?.classList.add('on');
        placeGridExtras(this);
        this.statsEl.textContent = this.withCalc(() => rangeStats(sh, b, (s, r, c) => this.displayValue(s, r, c)));
        this.syncFmtBar?.();
    }

    // 수식 줄에 쓰던 것을 지금 칸에 넣고 나옴(onblur). 고른 칸이 바뀐 뒤에 하면 쓴 것이 버려짐 (12-24 기능 검증)
    leaveFx() { if (document.activeElement === this.fxInp) this.fxInp.blur(); }

    select(r, c, extend = false) {
        this.leaveFx();
        if (this.editing) this.finishEdit(true);
        const sh = this.sheet();
        if (!sh) return;
        const nr = Math.max(0, Math.min(r, sh.rows.length - 1));
        const nc = Math.max(0, Math.min(c, sh.rows[0].length - 1));
        if (extend) this.selEnd = { r: nr, c: nc };
        else { this.sel = { r: nr, c: nc }; this.selEnd = { r: nr, c: nc }; }
        this.highlightSel(); this.syncFx();
    }

    selectRange(r1, c1, r2, c2) {
        this.leaveFx();
        if (this.editing) this.finishEdit(true);
        const sh = this.sheet();
        if (!sh) return;
        this.sel = { r: Math.max(0, r1), c: Math.max(0, c1) };
        this.selEnd = { r: Math.min(sh.rows.length - 1, r2), c: Math.min(sh.rows[0].length - 1, c2) };
        this.highlightSel(); this.syncFx();
    }

    moveSel(dr, dc, extend = false) {
        const base = extend ? this.selEnd : this.sel, sh = this.sheet();
        let r = base.r + dr, c = base.c + dc;   // 숨긴 줄·열은 건너뜀 (엑셀처럼)
        while (dr && (sh.hiddenRows?.has(r) || sh.filterHidden?.has(r)) && r > 0 && r < sh.rows.length - 1) r += dr;
        while (dc && sh.hiddenCols?.has(c) && c > 0 && c < sh.rows[0].length - 1) c += dc;
        if (!extend) growSheet(this, r, c);
        this.select(r, c, extend);
        const focus = extend ? this.selEnd : this.sel;
        scrollToCell(this, focus.r, focus.c);
    }

    syncFx() {
        const sh = this.sheet();
        if (!sh) return;
        this.refEl.textContent = rangeRefText(this.sel, this.selEnd);
        this.fxInp.value = this.editText(this.sel.r, this.sel.c);
        this.fxInp.readOnly = this.viewing || this.isLocked(this.sel.r, this.sel.c);
    }

    startEdit(r, c, initChar = null) {
        if (this.viewing) return this.viewHint();
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        if (r !== this.sel.r || c !== this.sel.c) this.select(r, c);   // 범위는 그대로 두어 Ctrl+Enter 로 한꺼번에 채움
        const td = this.cellMap.get(`${r},${c}`);
        if (!td) return;
        this.editing = true;
        this.enterMode = initChar !== null;   // 엑셀처럼: 글자를 쳐서 시작 = 입력 모드(화살표로 끝내고 옮김), F2·두 번 누르기 = 고치기 모드(화살표는 글자 커서)
        const cur = initChar !== null ? initChar : this.editText(r, c);
        const inp = el('textarea.xlsx-cell-inp', { rows: 1, spellcheck: false });   // 두 줄 칸의 줄 바꿈을 지키려고 textarea
        inp.value = cur;
        this.editInp = inp; this.editPos = { r, c };
        clear(td, inp);
        inp.focus(); inp.setSelectionRange(cur.length, cur.length);
        this.pointRef = null;
        attachFormulaHelp(this, inp);   // 함수 목록·쓰는 법·칸 눌러 주소 넣기 (X5b)
        inp.addEventListener('keydown', e => { e.stopPropagation(); if (!formulaKeys(this, e)) editKeys(this, e); });
        inp.addEventListener('blur', () => { if (this.editing) this.finishEdit(true); });
        inp.addEventListener('compositionend', () => arrowAfterIme(this));
    }

    finishEdit(commit) {
        if (!this.editing) return;
        this.editing = false; this.pendingArrow = null; this.pointRef = null; clearRefMarks(this);
        const { r, c } = this.editPos, val = this.editInp?.value ?? '';
        if (this.editInp === this.keyIn) resetKeyIn(this);
        this.editInp = null;
        const td = this.cellMap.get(`${r},${c}`);
        if (td) clear(td, el('span.xlsx-cell-txt'));
        if (commit) this.setCell(r, c, val); else this.refreshCell(r, c);
        this.highlightSel(); this.syncFx();
    }

    setCell(r, c, val) {
        if (this.viewing) return;
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        if (val === this.editText(r, c)) return this.refreshCell(r, c);
        const sh = this.sheet(), prev = sh.rows[r]?.[c] ?? '';
        const cur = effStyle(this, sh, r, c), time = timeInput(val, cur.nf), parsed = time !== null ? { v: time } : parseInput(val);   // 15%·1,000·2026.3.2 를 엑셀처럼 (X2)
        const next = parsed.v;
        if (prev === next) { this.refreshCell(r, c); return; }
        this.pushUndo([{ r, c, prev }]);
        const general = !cur.nf || cur.nf === 'General';   // 15% 는 숫자 형식 칸에도 백분율로 (엑셀처럼), 나머지는 '일반' 칸만
        if (parsed.nf && (general || (parsed.nf.endsWith('%') && !/[%@]/.test(cur.nf)))) {
            const keep = { sel: this.sel, selEnd: this.selEnd };
            this.sel = { r, c }; this.selEnd = { r, c };
            applyFmt(this, () => ({ nf: parsed.nf }), { quiet: true });
            this.sel = keep.sel; this.selEnd = keep.selEnd;
            const fmtItem = this.undoStack.pop(), valItem = this.undoStack.pop();
            this.pushUndo({ kind: 'multi', items: [valItem, fmtItem] });   // 되돌리기 한 번에 값·형식 같이
        }
        sh.rows[r][c] = next;
        this.refreshCell(r, c); this.refreshFormulaCells(); measureRows(this); this.syncFx(); this.markDirty();
    }

    clearRange() {
        if (this.viewing) return this.viewHint();
        const sh = this.sheet(), b = this.bounds(), entries = [];
        let locked = 0;
        for (let r = b.r1; r <= b.r2; r++) {
            for (let c = b.c1; c <= b.c2; c++) {
                if (this.isLocked(r, c)) { locked++; continue; }
                if (sh.filterHidden?.has(r)) continue;   // 필터로 가린 줄은 그대로 (X4)
                const prev = sh.rows[r][c];
                if (prev !== '') { entries.push({ r, c, prev }); sh.rows[r][c] = ''; this.refreshCell(r, c); }
            }
        }
        if (locked) toast(`잠금 칸 ${locked}개는 지우지 않았습니다`, 'error');
        if (entries.length) { this.pushUndo(entries); this.refreshFormulaCells(); this.highlightSel(); this.syncFx(); this.markDirty(); }
    }

    copyRange() { return copyRange(this); }
    cutRange() { return cutRange(this); }

    refreshCell(r, c) {
        const td = this.cellMap.get(`${r},${c}`), txt = td?.querySelector('.xlsx-cell-txt');
        if (td && txt) this.applyCellLook(this.sheet(), td, txt, r, c);
    }

    refreshFormulaCells() {   // 그려 둔 칸 가운데 수식 칸만 다시 계산
        const sh = this.sheet();
        this.withCalc(() => {
            for (const key of this.cellMap.keys()) {
                const [r, c] = key.split(',').map(Number);
                if (sh.rows[r]?.[c]?.startsWith('=')) this.refreshCell(r, c);
            }
        });
    }


    renderSheets() { renderSheetTabs(this); }

    payload() {
        if (this.existing) {
            return {
                source: this.source, name: this.name,
                path: this.src.path || '', output: this.src.output || '', tmp_id: this.tmpId,
                target_path: this.targetPath, target_output: this.targetOutput,
                base_sha: this.baseSha || '', as_copy: !!this.asCopy,
                diffs: [...addCachedValues(this.sheets, collectDiffs(this.sheets, this.origSnap)), ...fmtDiffs(this.sheets, sh => sh.part)],
                layouts: layoutDiffs(this.sheets, sh => sh.part, false),
                ops: this.structOps,   // X6: 서버가 맨 먼저 적용, 위 차이는 민 뒤 자리 기준
            };
        }
        return {
            source: 'blank', name: this.name, target_output: this.targetOutput, target_path: this.targetPath, base_sha: this.baseSha || '', as_copy: !!this.asCopy,
            rename: !!this.renamed,   // 저장한 뒤 이름 칸을 고침 → 그 파일 이름도 바꿈 (12-28)
            sheets: this.sheets.map(s => {
                const cols = {};
                for (const [k, px] of Object.entries(s.colWidths || {})) cols[k] = Math.max(4, Math.round(((px - 14) / 8) * 10) / 10);
                return { name: s.name, rows: s.rows, merges: s.merges, cols };
            }),
            cached: formulaValues(this.sheets, i => `xl/worksheets/sheet${i + 1}.xml`),
            // 새 엑셀도 서식은 기존 파일과 같은 길(바탕 0 + 바꿀 것)로 — 서버가 빈 파일을 만든 뒤 서식을 더함
            fmts: fmtDiffs(this.sheets.map(sh => ({ ...sh, fmtSaved: {} })), (sh, i) => `xl/worksheets/sheet${i + 1}.xml`),
            layouts: layoutDiffs(this.sheets, (sh, i) => `xl/worksheets/sheet${i + 1}.xml`, true),   // 숨김·줄 높이·틀 고정 (X3)
        };
    }

    async save() {
        if (!this.loaded || this.saving) return false;
        if (this.editing) this.finishEdit(true);
        this.saving = true; this.saveBtn.disabled = true; this.setState('저장하는 중…', this.dirty);
        try {
            const payload = this.payload();
            const res = await api.post('/api/xlsxedit/save', payload);
            this.afterSave(res, payload);
            this.renamed = !!res.rename_failed;   // 다음 저장 때 다시
            toast(res.rename_failed ? `내용은 저장했는데 이름은 못 바꿨어요. 엑셀에서 ${res.saved_as} 를 닫고 다시 저장해 주세요.` : res.renamed_from ? `파일 이름을 '${res.saved_as}' 로 바꿔 저장했어요` : res.moved ? `파일이 옮겨져 있어서 그 자리에 저장했어요: ${res.path}` : res.in_place ? `${res.saved_as} 에 바로 저장했어요. 저장 전 내용은 [판 기록]에서 되돌릴 수 있어요.` : `저장했습니다: ${res.saved_as}`);
            return true;
        } catch (err) {
            this.asCopy = false;
            this.setState('저장 실패', true);
            if (err?.status === 409) { this.saving = false; this.saveBtn.disabled = false; return askOnConflict(this, err.message, err.data?.locked); }
            toast(err?.message || '저장하지 못했습니다', 'error');
            return false;
        } finally {
            this.saving = false; this.saveBtn.disabled = false;
        }
    }

    // 저장한 뒤: 저장 기준·이름·상태를 방금 저장한 파일로
    afterSave(res, payload) {
        this.asCopy = this.renamed = false;
        if (payload.ops?.length) {   // 줄·열을 바꾼 채 저장 → 저장 기준이 새 파일이라 그 전 기록은 못 되돌림
            this.structOps = []; this.undoStack.length = 0; this.redoStack.length = 0;
            this.undoBtn.disabled = true; this.redoBtn.disabled = true;
        }
        if (this.existing) rebaseAfterSave(this, res);
        else this.baseSha = res.sha || '';
        snapshotFmt(this.sheets); snapshotLayout(this.sheets);
        if (res.target_path) { this.targetPath = res.target_path; this.tab.spec.file = { path: res.target_path, name: res.saved_as, ext: '.xlsx' }; }
        if (res.target_output) { this.targetOutput = res.target_output; this.targetPath = ''; }
        this.savedName = res.saved_as;
        // 파일이 옮겨 갔으면(양식 → _고침 사본, 새 엑셀 → 만든 문서) 이 탭은 이제 그 파일 것.
        // 안 그러면 원본 양식을 다시 눌렀을 때 채운 사본이 원본 이름으로 열리고 다음 저장이 사본을 덮어씀 (12-24)
        const at = res.where === 'folder' ? { path: res.path } : res.where === 'output' ? { output: res.output } : null;
        if (at && this.rekey(at, res.saved_as) && at.path) { this.tab.setFile?.(this.tab.spec.file); syncHead(this, at.path); }
        if (at?.output) syncOutput(this, res.saved_as);
        const now = new Date();
        markSaved(this, `✓ 저장됨 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);   // 한글과 같은 말, 파일 이름은 풍선말 (D4)
        this.stateEl.title = `저장한 파일: ${res.saved_as}`;
        emit('outputs-changed');
        if (at?.path && !res.in_place) emit('tidy-changed', {});   // 업무 폴더에 새 파일 → 폴더 창의 목록·숫자
    }

    // 다른 폴더에 저장 (saveas.js): 새 파일로 쓰고, 이 탭은 그 파일을 이어서 고침
    async writeAs(choice) {
        if (this.saving) return { ok: false };
        this.saving = true; this.saveBtn.disabled = true;
        try {
            const payload = this.payload();
            const res = await api.post('/api/xlsxedit/saveas', { ...payload, saveas: choice });
            if (!res.ok) return res;
            this.afterSave(res, payload);
            this.src.path = res.path;
            this.rekey({ path: res.path }, res.name);
            this.tab.setFile?.(this.tab.spec.file);   // 쪽지로 보낼 때 새 파일이 가게
            syncHead(this, res.path);
            return res;
        } finally { this.saving = false; this.saveBtn.disabled = false; }
    }

    exportBytes() { return api.post('/api/xlsxedit/export', this.payload()); }
    async exportFile() {
        if (!this.loaded) return;
        if (this.editing) this.finishEdit(true);
        download(await (await this.exportBytes()).blob(), this.savedName || this.name);
    }

    dispose() {
        this.gone = true; this.shelf?.dispose(); CMT.dispose(this);
        document.removeEventListener('mouseup', this._onDocUp);
    }
}

export function openXlsxEditor(src = {}) {
    const name = src.name || (src.path || src.output || '새 엑셀.xlsx').split('/').pop();
    let key = srcKeyOf(src);
    const id = (key && openIds.get(key)) || `xlsxedit-${++seq}`;
    if (key) openIds.set(key, id);
    const doc = src.path ? { key: src.path, path: src.path, title: name }
        : src.output ? { key: `output:${src.output}`, path: '', title: name }
        : { key: `local:${name}`, path: '', title: name };

    const tab = openTab({
        id, title: `📊 ${name}`, wide: true, view: 'documents', doc,
        float: !!src.float, floatable: true, winMode: src.winMode,
        viewBtn: src.view ? viewButton(() => editors.get(id)) : null,
        headTool() { return this.viewBtn; },
        onUnfloat: () => { editors.get(id)?.viewing && editors.get(id).setViewing(false); },
        file: src.path ? { path: src.path, name, ext: '.xlsx' } : null,
        unsaved: () => !!editors.get(id)?.dirty,
        save: () => editors.get(id)?.save(),
        beforeClose: () => {
            const ed = editors.get(id);
            if (!ed || !ed.dirty || ed.forceClose) return true;
            askUnsaved(ed.savedName || name, { save: () => ed.save(), shut: () => { ed.forceClose = true; closeTab(id); } });
            return false;
        },
        onClose: () => { editors.get(id)?.dispose(); editors.delete(id); if (key && openIds.get(key) === id) openIds.delete(key); },
        render(pane, tab) {
            pane.classList.add('xlsx-pane');
            if (editors.has(id)) return;
            const ed = new XlsxEditor(pane, tab, { ...src, name, id });
            // 다른 폴더에 저장하면 이 탭은 새 파일 것 → 원래 파일을 다시 누르면 새 탭으로 열리게
            ed.rekey = (at, title) => {
                const next = srcKeyOf(at);
                if (next === key) return false;
                if (key && openIds.get(key) === id) openIds.delete(key);
                key = next;
                openIds.set(key, id);
                tab.setTitle?.(`📊 ${title}`);
                return true;
            };
            editors.set(id, ed);
        },
    });
    if (editors.get(id)?.failed) editors.get(id).load();
    if (!src.view && editors.get(id)?.viewing) editors.get(id).setViewing(false);   // 미리보기로 열어 둔 파일을 고치려고 다시 열면
    return tab;
}

export function openBlankXlsx() { return openXlsxEditor({ blank: true, name: '새 엑셀.xlsx' }); }

export async function openLocalXlsxFile(file) {
    return openXlsxBytes(file.name, new Uint8Array(await file.arrayBuffer()));
}

// 내용(바이트)으로 열기: 내 PC 파일, 받은 자료의 원본(opts: { float, view, itemId }, before: 창을 띄우기 직전). 원본은 그대로 두고 저장하면 '만든 문서'에 새 파일로
export async function openXlsxBytes(name, bytes, opts = {}, before = null) {
    const res = await api.postBytes('/api/xlsxedit/open', { name }, bytes);
    before?.();
    return openXlsxEditor({ ...opts, localData: res, name: res.name });
}
