// 📊 엑셀(.xlsx) 편집기 — 기존 파일은 원본 서식 그대로 칸 내용만 패치, 새 엑셀은 자유롭게 편집
import { api } from '../api.js';
import { el, clear, guarded, toast, download, modal } from '../ui.js';
import { openTab, closeTab, emit } from '../shell.js';
import { colLetter, evalFormula, XLSX_LIMITS, isNumericText, normalizeSheet, snapshotOrig, collectDiffs, buildMergeLookup } from './xlsxcalc.js';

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
        this.editing = false;
        this.dirty = false;
        this.saving = false;
        this.forceClose = false;
        this.undoStack = [];
        this.cellMap = new Map();
        this.loaded = false;
        this.buildShell();
        this.load();
    }

    buildShell() {
        this.titleInp = el('input.xlsx-title', {
            type: 'text', value: this.name.replace(/\.xlsx$/i, ''), readOnly: this.existing,
            title: this.existing ? '기존 파일은 원본 옆에 _고침 파일로 저장됩니다' : '파일 이름',
            oninput: () => { if (!this.existing) { this.name = (this.titleInp.value.trim() || '새 엑셀') + '.xlsx'; this.markDirty(); } },
        });
        this.stateEl = el('span.xlsx-state', '불러오는 중…');
        this.undoBtn = el('button.btn.small', { type: 'button', title: '되돌리기 (Ctrl+Z)', disabled: true, onclick: () => this.undo() }, '↶ 되돌리기');
        this.saveBtn = el('button.btn.small.primary', { type: 'button', title: '저장 (Ctrl+S)', onclick: guarded(() => this.save()) }, '💾 저장');
        this.exportBtn = el('button.btn.small', { type: 'button', title: '내 PC 로 내려받기', onclick: guarded(() => this.exportFile()) }, '⬇ 받기');

        const barItems = [
            el('span.xlsx-badge', '📊 엑셀'),
            this.titleInp,
            this.stateEl,
            el('span.xlsx-sep'),
            this.undoBtn,
        ];
        if (this.existing) {
            barItems.push(el('span.xlsx-note', '원본 서식 그대로 · 칸 내용만 고쳐요'));
        } else {
            barItems.push(
                el('span.xlsx-sep'),
                el('button.btn.small', { type: 'button', title: '아래에 줄 넣기', onclick: () => this.addRow() }, '+줄'),
                el('button.btn.small', { type: 'button', title: '선택한 줄 지우기', onclick: () => this.delRow() }, '-줄'),
                el('button.btn.small', { type: 'button', title: '오른쪽에 열 넣기', onclick: () => this.addCol() }, '+열'),
                el('button.btn.small', { type: 'button', title: '선택한 열 지우기', onclick: () => this.delCol() }, '-열'),
            );
        }
        barItems.push(el('span.xlsx-grow'), this.saveBtn, this.exportBtn);

        this.bannerEl = el('div.xlsx-banner', { hidden: true }, '앞 2000줄만 보여요 (저장할 때 나머지 줄은 그대로 지켜져요)');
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
                if (sh && this.fxInp.value !== (sh.rows[this.sel.r]?.[this.sel.c] ?? '')) {
                    this.setCell(this.sel.r, this.sel.c, this.fxInp.value);
                }
            },
        });
        this.gridWrap = el('div.xlsx-grid-wrap', { tabIndex: 0 });
        this.gridWrap.addEventListener('keydown', e => this.onGridKey(e));
        this.gridWrap.addEventListener('paste', e => this.onPaste(e));
        this.sheetBar = el('div.xlsx-sheets');

        this.wrap = el('div.xlsx-wrap',
            el('div.xlsx-bar', ...barItems),
            this.bannerEl,
            el('div.xlsx-fx', this.refEl, el('span.xlsx-fx-lbl', 'fx'), this.fxInp),
            this.gridWrap,
            this.sheetBar);
        clear(this.pane, this.wrap);
    }

    async load() {
        try {
            let res = null;
            if (this.source === 'blank') {
                this.sheets = [normalizeSheet({ name: 'Sheet1', rows: [['']] }, 0)];
            } else if (this.source === 'local') {
                res = this.src.localData;
                this.sheets = (res.sheets || []).map(normalizeSheet);
            } else if (this.source === 'output') {
                res = await api.get(`/api/xlsxedit/file?output=${encodeURIComponent(this.src.output)}`);
                this.sheets = (res.sheets || []).map(normalizeSheet);
            } else {
                res = await api.get(`/api/xlsxedit/file?path=${encodeURIComponent(this.src.path)}`);
                this.sheets = (res.sheets || []).map(normalizeSheet);
            }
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

    setState(text, dirty) {
        this.dirty = dirty;
        this.stateEl.textContent = text;
        this.stateEl.classList.toggle('dirty', dirty);
    }

    markDirty() {
        this.setState('고침 있음', true);
        this.undoBtn.disabled = !this.undoStack.length;
    }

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
        for (const { r, c, prev } of last.entries) {
            if (sh.rows[r] && c < sh.rows[r].length) sh.rows[r][c] = prev;
        }
        this.renderSheets();
        this.renderGrid();
        this.syncFx();
        this.undoBtn.disabled = !this.undoStack.length;
        this.markDirty();
    }

    displayValue(sh, r, c) {
        const raw = sh.rows[r]?.[c] ?? '';
        if (!raw.startsWith('=')) return raw;
        const res = evalFormula(raw, sh.rows, 0, this.sheets);
        if (res.ok) return res.value;
        const key = `${r},${c}`;
        const orig = this.origSnap.get(sh.part)?.get(key);
        if (sh.cached[key] != null && orig === raw) return sh.cached[key];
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

        const theadRow = el('tr', el('th.xlsx-corner', ''));
        for (let c = 0; c < ncols; c++) {
            const th = el('th', { 'data-c': c }, colLetter(c));
            if (sh.colWidths[c]) th.style.width = `${sh.colWidths[c]}px`;
            const rz = el('span.xlsx-col-rz', { onmousedown: e => this.startResize(e, c, th) });
            th.append(rz);
            theadRow.append(th);
        }

        const tbody = el('tbody');
        for (let r = 0; r < nrows; r++) {
            const tr = el('tr', el('th.xlsx-rn', { 'data-r': r }, String(r + 1)));
            for (let c = 0; c < ncols; c++) {
                const key = `${r},${c}`;
                if (hidden.has(key)) continue;
                const td = el('td.xlsx-cell', { 'data-r': r, 'data-c': c });
                const sp = spans.get(key);
                if (sp) { if (sp.rs > 1) td.rowSpan = sp.rs; if (sp.cs > 1) td.colSpan = sp.cs; }
                const txt = el('span.xlsx-cell-txt');
                td.append(txt);
                this.applyCellLook(sh, td, txt, r, c);
                td.addEventListener('mousedown', e => { if (e.button === 0) this.select(r, c); });
                td.addEventListener('dblclick', () => this.startEdit(r, c));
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
        td.classList.toggle('al-center', st?.a === 'center');
        td.classList.toggle('al-right', st?.a === 'right');
        td.classList.toggle('num', !st?.a && isNumericText(disp));
        td.classList.toggle('locked', locked);
        td.title = locked ? '공유·배열 수식 칸은 엑셀에서 고쳐 주세요' : (sh.rows[r][c]?.startsWith('=') ? sh.rows[r][c] : '');
        const fill = sh.fills[key];
        td.style.background = (fill && !td.classList.contains('sel')) ? fill : '';
    }

    startResize(e, colIdx, th) {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startW = th.getBoundingClientRect().width;
        const onMove = ev => {
            const w = Math.max(48, Math.min(480, Math.round(startW + ev.clientX - startX)));
            th.style.width = `${w}px`;
            this.sheet().colWidths[colIdx] = w;
        };
        const onUp = () => { document.removeEventListener('mousemove', onMove); document.removeEventListener('mouseup', onUp); };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    }

    highlightSel() {
        if (!this.tbl) return;
        this.tbl.querySelectorAll('.sel').forEach(x => {
            x.classList.remove('sel');
            const fill = this.sheet().fills[`${x.dataset.r},${x.dataset.c}`];
            x.style.background = fill || '';
        });
        this.tbl.querySelectorAll('th.on').forEach(x => x.classList.remove('on'));
        const td = this.cellMap.get(`${this.sel.r},${this.sel.c}`);
        if (td) { td.classList.add('sel'); td.style.background = ''; }
        this.tbl.querySelector(`thead th[data-c="${this.sel.c}"]`)?.classList.add('on');
        this.tbl.querySelector(`th.xlsx-rn[data-r="${this.sel.r}"]`)?.classList.add('on');
    }

    select(r, c) {
        if (this.editing) this.finishEdit(true);
        const sh = this.sheet();
        if (!sh) return;
        this.sel = { r: Math.max(0, Math.min(r, sh.rows.length - 1)), c: Math.max(0, Math.min(c, sh.rows[0].length - 1)) };
        this.highlightSel();
        this.syncFx();
    }

    moveSel(dr, dc) {
        this.select(this.sel.r + dr, this.sel.c + dc);
        this.cellMap.get(`${this.sel.r},${this.sel.c}`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    syncFx() {
        const sh = this.sheet();
        if (!sh) return;
        this.refEl.textContent = `${colLetter(this.sel.c)}${this.sel.r + 1}`;
        this.fxInp.value = sh.rows[this.sel.r]?.[this.sel.c] ?? '';
        this.fxInp.readOnly = this.isLocked(this.sel.r, this.sel.c);
    }

    startEdit(r, c, initChar = null) {
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        this.select(r, c);
        const td = this.cellMap.get(`${r},${c}`);
        if (!td) return;
        this.editing = true;
        const sh = this.sheet();
        const cur = initChar !== null ? initChar : (sh.rows[r][c] ?? '');
        const inp = el('input.xlsx-cell-inp', { type: 'text', value: cur });
        this.editInp = inp;
        this.editPos = { r, c };
        clear(td, inp);
        inp.focus();
        inp.setSelectionRange(cur.length, cur.length);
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
        const { r, c } = this.editPos;
        const val = this.editInp?.value ?? '';
        this.editInp = null;
        const td = this.cellMap.get(`${r},${c}`);
        if (td) clear(td, el('span.xlsx-cell-txt'));
        if (commit) this.setCell(r, c, val);
        else this.refreshCell(r, c);
        this.highlightSel();
        this.syncFx();
    }

    setCell(r, c, val) {
        if (this.isLocked(r, c)) return toast('이 칸은 엑셀에서 고쳐 주세요', 'error');
        const sh = this.sheet();
        const prev = sh.rows[r]?.[c] ?? '';
        const next = String(val ?? '');
        if (prev === next) { this.refreshCell(r, c); return; }
        this.pushUndo([{ r, c, prev }]);
        sh.rows[r][c] = next;
        this.refreshCell(r, c);
        this.refreshFormulaCells();
        this.syncFx();
        this.markDirty();
    }

    refreshCell(r, c) {
        const td = this.cellMap.get(`${r},${c}`);
        const txt = td?.querySelector('.xlsx-cell-txt');
        if (td && txt) this.applyCellLook(this.sheet(), td, txt, r, c);
    }

    refreshFormulaCells() {
        const sh = this.sheet();
        for (let r = 0; r < sh.rows.length; r++) {
            for (let c = 0; c < sh.rows[r].length; c++) {
                if (sh.rows[r][c]?.startsWith('=')) this.refreshCell(r, c);
            }
        }
    }

    onGridKey(e) {
        if (this.editing) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.save(); return; }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); this.undo(); return; }
        if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSel(-1, 0); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSel(1, 0); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.moveSel(0, -1); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.moveSel(0, 1); }
        else if (e.key === 'Tab') { e.preventDefault(); this.moveSel(0, e.shiftKey ? -1 : 1); }
        else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.setCell(this.sel.r, this.sel.c, ''); }
        else if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1) { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c, e.key); }
    }

    onPaste(e) {
        if (this.editing) return;
        const text = e.clipboardData?.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        const sh = this.sheet();
        const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
        const entries = [];
        let skippedLocked = 0;
        for (let dr = 0; dr < lines.length; dr++) {
            const cols = lines[dr].split('\t');
            const r = this.sel.r + dr;
            if (r >= MAX_ROWS) break;
            while (r >= sh.rows.length) sh.rows.push(Array(sh.rows[0].length).fill(''));
            for (let dc = 0; dc < cols.length; dc++) {
                const c = this.sel.c + dc;
                if (c >= MAX_COLS) break;
                if (c >= sh.rows[0].length) sh.rows.forEach(row => { while (row.length <= c) row.push(''); });
                if (this.isLocked(r, c)) { skippedLocked++; continue; }
                const prev = sh.rows[r][c];
                if (prev !== cols[dc]) { entries.push({ r, c, prev }); sh.rows[r][c] = cols[dc]; }
            }
        }
        if (skippedLocked) toast(`잠금 칸 ${skippedLocked}개는 건너뛰었습니다 (엑셀에서 고쳐 주세요)`, 'error');
        if (entries.length) { this.pushUndo(entries); this.renderGrid(); this.syncFx(); this.markDirty(); }
    }

    // 새 엑셀 전용: 줄·열·시트 편집
    addRow() {
        const sh = this.sheet();
        if (sh.rows.length >= MAX_ROWS) return toast('최대 2000줄까지 넣을 수 있어요');
        sh.rows.splice(this.sel.r + 1, 0, Array(sh.rows[0].length).fill(''));
        this.renderGrid(); this.markDirty();
    }
    delRow() {
        const sh = this.sheet();
        if (sh.rows.length <= 1) return;
        sh.rows.splice(this.sel.r, 1);
        this.sel.r = Math.min(this.sel.r, sh.rows.length - 1);
        this.renderGrid(); this.syncFx(); this.markDirty();
    }
    addCol() {
        const sh = this.sheet();
        if (sh.rows[0].length >= MAX_COLS) return toast('최대 60열까지 넣을 수 있어요');
        for (const row of sh.rows) row.splice(this.sel.c + 1, 0, '');
        this.renderGrid(); this.markDirty();
    }
    delCol() {
        const sh = this.sheet();
        if (sh.rows[0].length <= 1) return;
        for (const row of sh.rows) row.splice(this.sel.c, 1);
        this.sel.c = Math.min(this.sel.c, sh.rows[0].length - 1);
        this.renderGrid(); this.syncFx(); this.markDirty();
    }

    renderSheets() {
        const items = this.sheets.map((sh, i) => {
            const tabBtn = el(`button.xlsx-shtab${i === this.active ? '.on' : ''}`, {
                type: 'button',
                onclick: () => { if (this.editing) this.finishEdit(true); this.active = i; this.sel = { r: 0, c: 0 }; this.renderSheets(); this.renderGrid(); this.syncFx(); },
                ondblclick: () => { if (!this.existing) this.renameSheet(i); },
            }, el('span', sh.name));
            if (!this.existing && this.sheets.length > 1) {
                tabBtn.append(el('span.xlsx-shtab-x', {
                    title: '시트 지우기',
                    onclick: e => { e.stopPropagation(); this.sheets.splice(i, 1); this.active = Math.min(this.active, this.sheets.length - 1); this.renderSheets(); this.renderGrid(); this.markDirty(); },
                }, '×'));
            }
            return tabBtn;
        });
        if (!this.existing) {
            items.push(el('button.btn.small', {
                type: 'button',
                onclick: () => { this.sheets.push(normalizeSheet({ name: `Sheet${this.sheets.length + 1}`, rows: [['']] }, this.sheets.length)); this.active = this.sheets.length - 1; this.renderSheets(); this.renderGrid(); this.markDirty(); },
            }, '+ 시트'));
        }
        clear(this.sheetBar, ...items);
    }

    renameSheet(idx) {
        const inp = el('input', { type: 'text', value: this.sheets[idx].name, style: 'width:100%' });
        const close = modal('시트 이름 바꾸기', el('div', inp), [
            el('button.btn.small', { type: 'button', onclick: () => close() }, '취소'),
            el('button.btn.small.primary', { type: 'button', onclick: () => {
                const v = inp.value.trim();
                if (v) { this.sheets[idx].name = v.slice(0, 31); this.renderSheets(); this.markDirty(); }
                close();
            } }, '바꾸기'),
        ]);
        inp.focus(); inp.select();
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
            sheets: this.sheets.map(s => ({ name: s.name, rows: s.rows, merges: s.merges })),
        };
    }

    async save() {
        if (!this.loaded || this.saving) return false;
        if (this.editing) this.finishEdit(true);
        this.saving = true;
        this.saveBtn.disabled = true;
        this.setState('저장 중…', this.dirty);
        try {
            const res = await api.post('/api/xlsxedit/save', this.payload());
            if (res.target_path) {
                this.targetPath = res.target_path;
                this.tab.spec.file = { path: res.target_path, name: res.saved_as, ext: '.xlsx' };
            }
            if (res.target_output) this.targetOutput = res.target_output;
            this.savedName = res.saved_as;
            this.setState(`저장됨 · ${res.saved_as}`, false);
            emit('outputs-changed');
            toast(`저장했습니다: ${res.saved_as}`);
            return true;
        } catch (err) {
            this.setState('저장 실패', true);
            toast(err?.message || '저장하지 못했습니다', 'error');
            return false;
        } finally {
            this.saving = false;
            this.saveBtn.disabled = false;
        }
    }

    async exportFile() {
        if (!this.loaded) return;
        if (this.editing) this.finishEdit(true);
        const res = await api.post('/api/xlsxedit/export', this.payload());
        download(await res.blob(), this.savedName || this.name);
    }

    dispose() { /* 정리할 타이머 없음 */ }
}

export function openXlsxEditor(src = {}) {
    const name = src.name || (src.path || src.output || '새 엑셀.xlsx').split('/').pop();
    const key = srcKeyOf(src);
    const existingId = key && openIds.get(key);
    const id = existingId || `xlsxedit-${++seq}`;
    if (key) openIds.set(key, id);

    const doc = src.path
        ? { key: src.path, path: src.path, title: name }
        : src.output ? { key: `output:${src.output}`, path: '', title: name }
        : { key: `local:${name}`, path: '', title: name };

    return openTab({
        id, title: `📊 ${name}`, wide: true, view: 'documents', doc,
        float: !!src.float, floatable: true, winMode: src.winMode,
        file: src.path ? { path: src.path, name, ext: '.xlsx' } : null,
        unsaved: () => !!editors.get(id)?.dirty,
        save: () => editors.get(id)?.save(),
        beforeClose: () => {
            const ed = editors.get(id);
            if (!ed || !ed.dirty || ed.forceClose) return true;
            const close = modal('저장하지 않은 내용이 있어요',
                el('p', `'${ed.savedName || name}' 에 저장하지 않은 고침이 있습니다. 어떻게 할까요?`), [
                    el('button.btn.small', { type: 'button', onclick: () => close() }, '계속 고치기'),
                    el('button.btn.small', { type: 'button', onclick: () => { close(); ed.forceClose = true; closeTab(id); } }, '저장 안 하고 닫기'),
                    el('button.btn.small.primary', { type: 'button', onclick: guarded(async () => { close(); if (await ed.save()) { ed.forceClose = true; closeTab(id); } }) }, '저장하고 닫기'),
                ]);
            return false;
        },
        onClose: () => {
            editors.get(id)?.dispose();
            editors.delete(id);
            if (key && openIds.get(key) === id) openIds.delete(key);
        },
        render(pane, tab) {
            if (editors.has(id)) return;
            editors.set(id, new XlsxEditor(pane, tab, { ...src, name, id }));
        },
    });
}

export function openBlankXlsx() {
    return openXlsxEditor({ blank: true, name: '새 엑셀.xlsx' });
}

export async function openLocalXlsxFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const res = await api.postBytes('/api/xlsxedit/open', { name: file.name }, bytes);
    return openXlsxEditor({ localData: res, name: res.name });
}
