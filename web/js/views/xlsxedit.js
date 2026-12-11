// 📊 엑셀(.xlsx) 편집기 — 기존 파일은 원본 서식 보존 패치, 새 엑셀은 서식·병합·범위 편집 지원
import { api } from '../api.js';
import { el, clear, guarded, toast, download, modal } from '../ui.js';
import { openTab, closeTab, emit } from '../shell.js';
import {
    colLetter, evalFormula, XLSX_LIMITS, isNumericText, normalizeSheet,
    snapshotOrig, collectDiffs, buildMergeLookup, rangeBounds, rangeRefText, rangeStats, rangeToTsv,
} from './xlsxcalc.js';
import { viewButton, drawViewButton } from '../hwp/viewmode.js';
import { buildPanel, toggleBold, showCellMenu, promptRenameSheet } from './xlsxtools.js';

const { DEFAULT_COLS, MAX_ROWS, MAX_COLS } = XLSX_LIMITS;
const MAX_UNDO = 40;

let seq = 0;
const editors = new Map();
const openIds = new Map();

function srcKeyOf(src) {
    if (src.path) return `path:${src.path}`;
    if (src.output) return `output:${src.output}`;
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
        this.cellMap = new Map();
        this.loaded = false;
        this._onDocUp = () => { this.dragMode = null; };
        document.addEventListener('mouseup', this._onDocUp);
        this.buildShell();
        this.load();
    }

    buildShell() {
        const panel = buildPanel(this);
        this.bannerEl = el('div.xlsx-banner', { hidden: true }, '앞 2000줄만 보여요 (저장할 때 나머지 줄은 그대로 지켜져요)');
        const foldBtn = el('button.btn.small', {
            type: 'button', title: '왼쪽 편집 막대 접기 / 펼치기',
            onclick: () => {
                const folded = this.wrap.classList.toggle('panel-fold');
                foldBtn.textContent = folded ? '»' : '«';
            },
        }, '«');
        this.refEl = el('span.xlsx-ref', 'A1');
        this.fxInp = el('input.xlsx-fx-inp', {
            type: 'text', placeholder: '값 또는 수식 (=SUM(A1:A5))',
            onfocus: () => { if (this.isLocked(this.sel.r, this.sel.c)) { this.fxInp.blur(); toast('이 칸은 엑셀에서 고쳐 주세요', 'error'); } },
            onkeydown: e => {
                if (e.key === 'Enter') { e.preventDefault(); this.setCell(this.sel.r, this.sel.c, this.fxInp.value); this.moveSel(1, 0); this.gridWrap.focus(); }
                else if (e.key === 'Escape') { e.preventDefault(); this.syncFx(); this.gridWrap.focus(); }
            },
            onblur: () => {
                if (this.isLocked(this.sel.r, this.sel.c)) return;
                const sh = this.sheet();
                if (sh && this.fxInp.value !== (sh.rows[this.sel.r]?.[this.sel.c] ?? '')) this.setCell(this.sel.r, this.sel.c, this.fxInp.value);
            },
        });
        this.gridWrap = el('div.xlsx-grid-wrap', { tabIndex: 0 });
        this.gridWrap.addEventListener('keydown', e => this.onGridKey(e));
        this.gridWrap.addEventListener('paste', e => this.onPaste(e));
        this.sheetBar = el('div.xlsx-sheets');
        this.statsEl = el('span.xlsx-stats', '');

        const main = el('div.xlsx-main',
            this.bannerEl,
            el('div.xlsx-fx', foldBtn, this.refEl, el('span.xlsx-fx-lbl', 'fx'), this.fxInp),
            this.gridWrap, this.sheetBar);
        this.wrap = el('div.xlsx-wrap', panel, main);
        clear(this.pane, this.wrap);
        this.setViewing(this.viewing);
    }

    // 미리보기 ↔ 고치기: 왼쪽 편집 막대·수식 입력칸은 CSS(.xlsx-wrap.viewing)로 숨기고, 칸 고치기·붙여넣기·지우기는 막음
    setViewing(v) {
        this.viewing = !!v;
        this.wrap.classList.toggle('viewing', this.viewing);
        this.fxInp.readOnly = this.viewing || this.isLocked(this.sel.r, this.sel.c);
        drawViewButton(this.tab.spec?.viewBtn, this.viewing);
        if (!this.viewing) this.gridWrap.focus({ preventScroll: true });
    }

    viewHint() { toast('미리보기예요. 고치려면 위 [✎ 고치기]를 누르거나 칸을 두 번 누르세요.', '', 4000); }

    async load() {
        try {
            let res = null;
            if (this.source === 'blank') this.sheets = [normalizeSheet({ name: 'Sheet1', rows: [['']] }, 0)];
            else if (this.source === 'local') { res = this.src.localData; this.sheets = (res.sheets || []).map(normalizeSheet); }
            else if (this.source === 'output') { res = await api.get(`/api/xlsxedit/file?output=${encodeURIComponent(this.src.output)}`); this.sheets = (res.sheets || []).map(normalizeSheet); }
            else { res = await api.get(`/api/xlsxedit/file?path=${encodeURIComponent(this.src.path)}`); this.sheets = (res.sheets || []).map(normalizeSheet); }
            if (!this.sheets.length) this.sheets = [normalizeSheet({ name: 'Sheet1', rows: [['']] }, 0)];
            if (this.existing) this.origSnap = snapshotOrig(this.sheets);
            this.loaded = true;
            this.setState('준비됨', false);
            this.renderSheets();
            this.renderGrid();
            this.syncFx();
        } catch (err) {
            this.setState('열기 실패', false);
            toast(err?.message || '엑셀 파일을 열지 못했습니다', 'error');
        }
    }

    sheet() { return this.sheets[this.active]; }
    isLocked(r, c) { return !!this.sheet()?.lockedSet?.has(`${r},${c}`); }
    bounds() { return rangeBounds(this.sel, this.selEnd); }
    setState(text, dirty) { this.dirty = dirty; this.stateEl.textContent = text; this.stateEl.classList.toggle('dirty', dirty); }
    markDirty() { this.setState('고침 있음', true); this.undoBtn.disabled = !this.undoStack.length; }

    pushUndo(entries) {
        if (!entries.length) return;
        this.undoStack.push({ sheetIdx: this.active, entries });
        if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
        this.undoBtn.disabled = false;
    }

    undo() {
        const last = this.undoStack.pop();
        if (!last) return;
        this.active = Math.min(last.sheetIdx, this.sheets.length - 1);
        const sh = this.sheet();
        for (const { r, c, prev } of last.entries) if (sh.rows[r] && c < sh.rows[r].length) sh.rows[r][c] = prev;
        this.renderSheets(); this.renderGrid(); this.syncFx();
        this.undoBtn.disabled = !this.undoStack.length;
        this.markDirty();
    }

    displayValue(sh, r, c) {
        const raw = sh.rows[r]?.[c] ?? '';
        if (!raw.startsWith('=')) return raw;
        const res = evalFormula(raw, sh.rows, 0, this.sheets);
        if (res.ok) return res.value;
        const key = `${r},${c}`;
        if (sh.cached[key] != null && this.origSnap.get(sh.part)?.get(key) === raw) return sh.cached[key];
        return raw;
    }

    renderGrid() {
        const sh = this.sheet();
        if (!sh) return;
        this.bannerEl.hidden = !sh.truncated;
        const nrows = sh.rows.length;
        const ncols = sh.rows[0]?.length || DEFAULT_COLS;
        const { spans, hidden } = buildMergeLookup(sh);
        this.cellMap.clear();

        const corner = el('th.xlsx-corner', { title: '전체 선택 (Ctrl+A)', onmousedown: e => { e.preventDefault(); this.selectRange(0, 0, nrows - 1, ncols - 1); this.gridWrap.focus(); } }, '');
        const theadRow = el('tr', corner);
        for (let c = 0; c < ncols; c++) {
            const th = el('th', { 'data-c': c }, colLetter(c));
            if (sh.colWidths[c]) th.style.width = `${sh.colWidths[c]}px`;
            th.addEventListener('mousedown', e => {
                if (e.target.classList.contains('xlsx-col-rz') || e.button !== 0) return;
                e.preventDefault();
                if (e.shiftKey) this.selEnd = { r: nrows - 1, c };
                else { this.sel = { r: 0, c }; this.selEnd = { r: nrows - 1, c }; }
                this.dragMode = 'col';
                this.highlightSel(); this.syncFx(); this.gridWrap.focus();
            });
            th.addEventListener('mouseenter', () => {
                if (this.dragMode !== 'col') return;
                this.selEnd = { r: nrows - 1, c }; this.highlightSel(); this.syncFx();
            });
            th.append(el('span.xlsx-col-rz', { onmousedown: e => this.startResize(e, c, th) }));
            theadRow.append(th);
        }

        const tbody = el('tbody');
        for (let r = 0; r < nrows; r++) {
            const rn = el('th.xlsx-rn', { 'data-r': r }, String(r + 1));
            rn.addEventListener('mousedown', e => {
                if (e.button !== 0) return;
                e.preventDefault();
                if (e.shiftKey) this.selEnd = { r, c: ncols - 1 };
                else { this.sel = { r, c: 0 }; this.selEnd = { r, c: ncols - 1 }; }
                this.dragMode = 'row';
                this.highlightSel(); this.syncFx(); this.gridWrap.focus();
            });
            rn.addEventListener('mouseenter', () => {
                if (this.dragMode !== 'row') return;
                this.selEnd = { r, c: ncols - 1 }; this.highlightSel(); this.syncFx();
            });
            const tr = el('tr', rn);
            for (let c = 0; c < ncols; c++) {
                const key = `${r},${c}`;
                if (hidden.has(key)) continue;
                const td = el('td.xlsx-cell', { 'data-r': r, 'data-c': c });
                const sp = spans.get(key);
                if (sp) { if (sp.rs > 1) td.rowSpan = sp.rs; if (sp.cs > 1) td.colSpan = sp.cs; }
                const txt = el('span.xlsx-cell-txt');
                td.append(txt);
                this.applyCellLook(sh, td, txt, r, c);
                td.addEventListener('mousedown', e => {
                    if (e.button !== 0) return;
                    if (this.editing) this.finishEdit(true);
                    if (e.shiftKey) this.selEnd = { r, c };
                    else { this.sel = { r, c }; this.selEnd = { r, c }; }
                    this.dragMode = 'cell';
                    this.highlightSel(); this.syncFx(); this.gridWrap.focus();
                });
                td.addEventListener('mouseenter', () => {
                    if (this.dragMode !== 'cell') return;
                    this.selEnd = { r, c }; this.highlightSel(); this.syncFx();
                });
                td.addEventListener('dblclick', () => { if (this.viewing) this.setViewing(false); this.startEdit(r, c); });
                td.addEventListener('contextmenu', e => showCellMenu(this, e, r, c));
                this.cellMap.set(key, td);
                tr.append(td);
            }
            tbody.append(tr);
        }
        this.tbl = el('table.xlsx-tbl', el('thead', theadRow), tbody);
        clear(this.gridWrap, this.tbl);
        this.highlightSel();
    }

    applyCellLook(sh, td, txt, r, c) {
        const key = `${r},${c}`;
        const disp = this.displayValue(sh, r, c);
        txt.textContent = disp;
        const st = sh.styles[key];
        const locked = sh.lockedSet.has(key);
        td.classList.toggle('bold', !!st?.b);
        td.classList.toggle('al-left', st?.a === 'left');
        td.classList.toggle('al-center', st?.a === 'center');
        td.classList.toggle('al-right', st?.a === 'right');
        td.classList.toggle('num', !st?.a && isNumericText(disp));
        td.classList.toggle('locked', locked);
        td.title = locked ? '공유·배열 수식 칸은 엑셀에서 고쳐 주세요' : (sh.rows[r][c]?.startsWith('=') ? sh.rows[r][c] : '');
        const fill = sh.fills[key];
        const active = td.classList.contains('sel') || td.classList.contains('in-range');
        td.style.background = (fill && !active) ? fill : '';
    }

    startResize(e, colIdx, th) {
        e.preventDefault(); e.stopPropagation();
        const startX = e.clientX, startW = th.getBoundingClientRect().width;
        const onMove = ev => { const w = Math.max(48, Math.min(480, Math.round(startW + ev.clientX - startX))); th.style.width = `${w}px`; this.sheet().colWidths[colIdx] = w; };
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); if (!this.existing) this.markDirty(); };
        document.addEventListener('mousemove', onMove); document.addEventListener('mouseup', onUp);
    }

    highlightSel() {
        if (!this.tbl) return;
        const sh = this.sheet(), b = this.bounds();
        this.tbl.querySelectorAll('.sel, .in-range').forEach(x => {
            x.classList.remove('sel', 'in-range');
            x.style.background = sh.fills[`${x.dataset.r},${x.dataset.c}`] || '';
        });
        this.tbl.querySelectorAll('th.on').forEach(x => x.classList.remove('on'));
        for (let r = b.r1; r <= b.r2; r++) {
            this.tbl.querySelector(`th.xlsx-rn[data-r="${r}"]`)?.classList.add('on');
            for (let c = b.c1; c <= b.c2; c++) {
                const td = this.cellMap.get(`${r},${c}`);
                if (!td) continue;
                td.classList.add(r === this.sel.r && c === this.sel.c ? 'sel' : 'in-range');
                td.style.background = '';
            }
        }
        for (let c = b.c1; c <= b.c2; c++) this.tbl.querySelector(`thead th[data-c="${c}"]`)?.classList.add('on');
        this.statsEl.textContent = rangeStats(sh, b, (s, r, c) => this.displayValue(s, r, c));
        if (!this.existing && this.boldBtn) {
            const st = sh.styles[`${this.sel.r},${this.sel.c}`] || {};
            this.boldBtn.classList.toggle('on', !!st.b);
            this.alLeftBtn.classList.toggle('on', st.a === 'left');
            this.alCenterBtn.classList.toggle('on', st.a === 'center');
            this.alRightBtn.classList.toggle('on', st.a === 'right');
        }
    }

    select(r, c, extend = false) {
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
        if (this.editing) this.finishEdit(true);
        const sh = this.sheet();
        if (!sh) return;
        this.sel = { r: Math.max(0, r1), c: Math.max(0, c1) };
        this.selEnd = { r: Math.min(sh.rows.length - 1, r2), c: Math.min(sh.rows[0].length - 1, c2) };
        this.highlightSel(); this.syncFx();
    }

    moveSel(dr, dc, extend = false) {
        const base = extend ? this.selEnd : this.sel;
        this.select(base.r + dr, base.c + dc, extend);
        const focus = extend ? this.selEnd : this.sel;
        this.cellMap.get(`${focus.r},${focus.c}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    syncFx() {
        const sh = this.sheet();
        if (!sh) return;
        this.refEl.textContent = rangeRefText(this.sel, this.selEnd);
        this.fxInp.value = sh.rows[this.sel.r]?.[this.sel.c] ?? '';
        this.fxInp.readOnly = this.viewing || this.isLocked(this.sel.r, this.sel.c);
    }

    startEdit(r, c, initChar = null) {
        if (this.viewing) return this.viewHint();
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        this.select(r, c);
        const td = this.cellMap.get(`${r},${c}`);
        if (!td) return;
        this.editing = true;
        const sh = this.sheet(), cur = initChar !== null ? initChar : (sh.rows[r][c] ?? '');
        const inp = el('input.xlsx-cell-inp', { type: 'text', value: cur });
        this.editInp = inp; this.editPos = { r, c };
        clear(td, inp);
        inp.focus(); inp.setSelectionRange(cur.length, cur.length);
        inp.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.finishEdit(true); this.moveSel(1, 0); this.gridWrap.focus(); }
            else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); this.finishEdit(true); this.moveSel(0, e.shiftKey ? -1 : 1); this.gridWrap.focus(); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.finishEdit(false); this.gridWrap.focus(); }
        });
        inp.addEventListener('blur', () => { if (this.editing) this.finishEdit(true); });
    }

    finishEdit(commit) {
        if (!this.editing) return;
        this.editing = false;
        const { r, c } = this.editPos, val = this.editInp?.value ?? '';
        this.editInp = null;
        const td = this.cellMap.get(`${r},${c}`);
        if (td) clear(td, el('span.xlsx-cell-txt'));
        if (commit) this.setCell(r, c, val); else this.refreshCell(r, c);
        this.highlightSel(); this.syncFx();
    }

    setCell(r, c, val) {
        if (this.viewing) return;
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        const sh = this.sheet(), prev = sh.rows[r]?.[c] ?? '', next = String(val ?? '');
        if (prev === next) { this.refreshCell(r, c); return; }
        this.pushUndo([{ r, c, prev }]);
        sh.rows[r][c] = next;
        this.refreshCell(r, c); this.refreshFormulaCells(); this.syncFx(); this.markDirty();
    }

    clearRange() {
        if (this.viewing) return this.viewHint();
        const sh = this.sheet(), b = this.bounds(), entries = [];
        let locked = 0;
        for (let r = b.r1; r <= b.r2; r++) {
            for (let c = b.c1; c <= b.c2; c++) {
                if (this.isLocked(r, c)) { locked++; continue; }
                const prev = sh.rows[r][c];
                if (prev !== '') { entries.push({ r, c, prev }); sh.rows[r][c] = ''; this.refreshCell(r, c); }
            }
        }
        if (locked) toast(`잠금 칸 ${locked}개는 지우지 않았습니다`, 'error');
        if (entries.length) { this.pushUndo(entries); this.refreshFormulaCells(); this.highlightSel(); this.syncFx(); this.markDirty(); }
    }

    async copyRange() {
        const tsv = rangeToTsv(this.sheet(), this.bounds(), (s, r, c) => this.displayValue(s, r, c));
        try { await navigator.clipboard.writeText(tsv); toast('복사했습니다'); }
        catch { toast('Ctrl+C 로 복사해 주세요'); }
    }

    refreshCell(r, c) {
        const td = this.cellMap.get(`${r},${c}`), txt = td?.querySelector('.xlsx-cell-txt');
        if (td && txt) this.applyCellLook(this.sheet(), td, txt, r, c);
    }

    refreshFormulaCells() {
        const sh = this.sheet();
        for (let r = 0; r < sh.rows.length; r++) for (let c = 0; c < sh.rows[r].length; c++) if (sh.rows[r][c]?.startsWith('=')) this.refreshCell(r, c);
    }

    onGridKey(e) {
        if (this.editing) return;
        const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
        if (mod && k === 's') { e.preventDefault(); this.save(); return; }
        if (mod && k === 'z') { e.preventDefault(); if (!this.viewing) this.undo(); return; }
        if (mod && k === 'c') { e.preventDefault(); this.copyRange(); return; }
        if (mod && k === 'x') { e.preventDefault(); this.copyRange(); if (!this.viewing) this.clearRange(); return; }
        if (mod && k === 'a') { e.preventDefault(); const sh = this.sheet(); this.selectRange(0, 0, sh.rows.length - 1, sh.rows[0].length - 1); return; }
        if (mod && k === 'b' && !this.existing) { e.preventDefault(); toggleBold(this); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSel(-1, 0, e.shiftKey); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSel(1, 0, e.shiftKey); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.moveSel(0, -1, e.shiftKey); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.moveSel(0, 1, e.shiftKey); }
        else if (e.key === 'Tab') { e.preventDefault(); this.moveSel(0, e.shiftKey ? -1 : 1); }
        else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.clearRange(); }
        else if (!mod && !e.altKey && e.key.length === 1) { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c, e.key); }
    }

    onPaste(e) {
        if (this.editing) return;
        if (this.viewing) { e.preventDefault(); return this.viewHint(); }
        const text = e.clipboardData?.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        const sh = this.sheet(), lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
        const entries = [];
        let skipped = 0, maxR = this.sel.r, maxC = this.sel.c;
        for (let dr = 0; dr < lines.length; dr++) {
            const cols = lines[dr].split('\t'), r = this.sel.r + dr;
            if (r >= MAX_ROWS) break;
            while (r >= sh.rows.length) sh.rows.push(Array(sh.rows[0].length).fill(''));
            for (let dc = 0; dc < cols.length; dc++) {
                const c = this.sel.c + dc;
                if (c >= MAX_COLS) break;
                if (c >= sh.rows[0].length) sh.rows.forEach(row => { while (row.length <= c) row.push(''); });
                if (this.isLocked(r, c)) { skipped++; continue; }
                const prev = sh.rows[r][c];
                if (prev !== cols[dc]) { entries.push({ r, c, prev }); sh.rows[r][c] = cols[dc]; }
                maxR = Math.max(maxR, r); maxC = Math.max(maxC, c);
            }
        }
        if (skipped) toast(`잠금 칸 ${skipped}개는 건너뛰었습니다 (엑셀에서 고쳐 주세요)`, 'error');
        if (entries.length) { this.pushUndo(entries); this.selEnd = { r: maxR, c: maxC }; this.renderGrid(); this.syncFx(); this.markDirty(); }
    }

    addRow() { const sh = this.sheet(); if (sh.rows.length >= MAX_ROWS) return toast('최대 2000줄까지 넣을 수 있어요'); sh.rows.splice(this.sel.r + 1, 0, Array(sh.rows[0].length).fill('')); this.renderGrid(); this.markDirty(); }
    delRow() { const sh = this.sheet(); if (sh.rows.length <= 1) return; sh.rows.splice(this.sel.r, 1); this.select(Math.min(this.sel.r, sh.rows.length - 1), this.sel.c); this.renderGrid(); this.markDirty(); }
    addCol() { const sh = this.sheet(); if (sh.rows[0].length >= MAX_COLS) return toast('최대 60열까지 넣을 수 있어요'); for (const row of sh.rows) row.splice(this.sel.c + 1, 0, ''); this.renderGrid(); this.markDirty(); }
    delCol() { const sh = this.sheet(); if (sh.rows[0].length <= 1) return; for (const row of sh.rows) row.splice(this.sel.c, 1); this.select(this.sel.r, Math.min(this.sel.c, sh.rows[0].length - 1)); this.renderGrid(); this.markDirty(); }

    renderSheets() {
        const items = this.sheets.map((sh, i) => {
            const tabBtn = el(`button.xlsx-shtab${i === this.active ? '.on' : ''}`, {
                type: 'button',
                onclick: () => { if (this.editing) this.finishEdit(true); this.active = i; this.sel = { r: 0, c: 0 }; this.selEnd = { r: 0, c: 0 }; this.renderSheets(); this.renderGrid(); this.syncFx(); },
                ondblclick: () => { if (!this.existing) promptRenameSheet(this, i); },
            }, el('span', sh.name));
            if (!this.existing && this.sheets.length > 1) {
                tabBtn.append(el('span.xlsx-shtab-x', { title: '시트 지우기', onclick: e => { e.stopPropagation(); this.sheets.splice(i, 1); this.active = Math.min(this.active, this.sheets.length - 1); this.renderSheets(); this.renderGrid(); this.markDirty(); } }, '×'));
            }
            return tabBtn;
        });
        if (!this.existing) {
            items.push(el('button.btn.small', { type: 'button', onclick: () => { this.sheets.push(normalizeSheet({ name: `Sheet${this.sheets.length + 1}`, rows: [['']] }, this.sheets.length)); this.active = this.sheets.length - 1; this.sel = { r: 0, c: 0 }; this.selEnd = { r: 0, c: 0 }; this.renderSheets(); this.renderGrid(); this.markDirty(); } }, '+ 시트'));
        }
        items.push(this.statsEl);
        clear(this.sheetBar, ...items);
    }

    payload() {
        if (this.existing) {
            return {
                source: this.source, name: this.name,
                path: this.src.path || '', output: this.src.output || '', tmp_id: this.tmpId,
                target_path: this.targetPath, target_output: this.targetOutput,
                diffs: collectDiffs(this.sheets, this.origSnap),
            };
        }
        return {
            source: 'blank', name: this.name, target_output: this.targetOutput,
            sheets: this.sheets.map(s => {
                const cols = {};
                for (const [k, px] of Object.entries(s.colWidths || {})) cols[k] = Math.max(4, Math.round(((px - 14) / 8) * 10) / 10);
                return { name: s.name, rows: s.rows, merges: s.merges, styles: s.styles, fills: s.fills, cols };
            }),
        };
    }

    async save() {
        if (!this.loaded || this.saving) return false;
        if (this.editing) this.finishEdit(true);
        this.saving = true; this.saveBtn.disabled = true; this.setState('저장 중…', this.dirty);
        try {
            const res = await api.post('/api/xlsxedit/save', this.payload());
            if (res.target_path) { this.targetPath = res.target_path; this.tab.spec.file = { path: res.target_path, name: res.saved_as, ext: '.xlsx' }; }
            if (res.target_output) this.targetOutput = res.target_output;
            this.savedName = res.saved_as;
            this.setState(`저장됨 · ${res.saved_as}`, false);
            emit('outputs-changed');
            toast(res.in_place ? `${res.saved_as} 에 바로 저장했어요. 저장 전 내용은 [판 기록]에서 되돌릴 수 있어요.` : `저장했습니다: ${res.saved_as}`);
            return true;
        } catch (err) {
            this.setState('저장 실패', true);
            toast(err?.message || '저장하지 못했습니다', 'error');
            return false;
        } finally {
            this.saving = false; this.saveBtn.disabled = false;
        }
    }

    async exportFile() {
        if (!this.loaded) return;
        if (this.editing) this.finishEdit(true);
        const res = await api.post('/api/xlsxedit/export', this.payload());
        download(await res.blob(), this.savedName || this.name);
    }

    dispose() {
        document.removeEventListener('mouseup', this._onDocUp);
    }
}

export function openXlsxEditor(src = {}) {
    const name = src.name || (src.path || src.output || '새 엑셀.xlsx').split('/').pop();
    const key = srcKeyOf(src);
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
            const close = modal({
                title: '저장하지 않은 내용이 있어요',
                body: el('p', `'${ed.savedName || name}' 에 저장하지 않은 고침이 있습니다. 어떻게 할까요?`),
                actions: [
                    el('button.btn.small', { type: 'button', onclick: () => close() }, '계속 고치기'),
                    el('button.btn.small', { type: 'button', onclick: () => { close(); ed.forceClose = true; closeTab(id); } }, '저장 안 하고 닫기'),
                    el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => { close(); if (await ed.save()) { ed.forceClose = true; closeTab(id); } }) }, '저장하고 닫기'),
                ],
            });
            return false;
        },
        onClose: () => { editors.get(id)?.dispose(); editors.delete(id); if (key && openIds.get(key) === id) openIds.delete(key); },
        render(pane, tab) {
            pane.classList.add('xlsx-pane');
            if (editors.has(id)) return;
            editors.set(id, new XlsxEditor(pane, tab, { ...src, name, id }));
        },
    });
    if (!src.view && editors.get(id)?.viewing) editors.get(id).setViewing(false);   // 미리보기로 열어 둔 파일을 고치려고 다시 열면
    return tab;
}

export function openBlankXlsx() { return openXlsxEditor({ blank: true, name: '새 엑셀.xlsx' }); }

export async function openLocalXlsxFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await api.postBytes('/api/xlsxedit/open', { name: file.name }, bytes);
    return openXlsxEditor({ localData: res, name: res.name });
}
