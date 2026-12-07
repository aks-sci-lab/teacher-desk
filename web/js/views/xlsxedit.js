// 📊 엑셀(.xlsx) 편집기 (0.6.167, 선생님 "문서 작성 탭에서 엑셀문서도 작성 수정 가능하게 개발"):
// 문서 작성 메뉴 안에서 한글 편집기와 나란히 탭으로 열리며, 시트·행·열·수식·복사/붙여넣기를
// 브라우저에서 바로 작성·수정하고 .xlsx 파일로 저장·내려받기합니다 (원본은 덮어쓰지 않음).
import { api } from '../api.js';
import { el, clear, toast, guarded, download } from '../ui.js';
import { openTab, emit, showView } from '../shell.js';
import { bindDropZone } from '../filedrag.js';

let seq = 0;
const MIN_ROWS = 25;
const MIN_COLS = 10;

export function colLetter(idx) {
    let n = idx + 1, out = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        out = String.fromCharCode(65 + rem) + out;
        n = Math.floor((n - 1) / 26);
    }
    return out;
}

function parseRef(ref) {
    const m = /^([A-Z]+)(\d+)$/i.exec((ref || '').trim());
    if (!m) return null;
    let col = 0;
    for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
    return { r: Number(m[2]) - 1, c: col - 1 };
}

function cloneSheets(sheets) {
    return sheets.map(sh => ({
        name: sh.name,
        rows: (sh.rows || []).map(r => [...r]),
        merges: (sh.merges || []).map(m => [...m]),
        fills: { ...(sh.fills || {}) },
    }));
}

function blankSheet(name = '시트1') {
    return { name, rows: [], merges: [], fills: {} };
}

// 기본 수식(=SUM, =AVERAGE, =COUNT, =MIN, =MAX 및 셀 참조 사칙연산) 미리보기 계산
export function evalCell(raw, rows, depth = 0) {
    if (raw == null || raw === '') return '';
    const s = String(raw);
    if (!s.startsWith('=') || depth > 8) return s;
    const expr = s.slice(1).trim();
    if (!expr) return '';
    const numAt = (r, c) => {
        const v = evalCell(rows?.[r]?.[c] ?? '', rows, depth + 1);
        const n = Number(v);
        return v !== '' && Number.isFinite(n) ? n : null;
    };
    const rangeNums = (a, b) => {
        const p1 = parseRef(a), p2 = parseRef(b);
        if (!p1 || !p2) return [];
        const r1 = Math.min(p1.r, p2.r), r2 = Math.max(p1.r, p2.r);
        const c1 = Math.min(p1.c, p2.c), c2 = Math.max(p1.c, p2.c);
        const out = [];
        for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) {
                const n = numAt(r, c);
                if (n !== null) out.push(n);
            }
        }
        return out;
    };
    try {
        const replaced = expr
            .replace(/\b(SUM|AVERAGE|AVG|COUNT|MIN|MAX)\s*\(\s*([A-Z]+\d+)\s*:\s*([A-Z]+\d+)\s*\)/gi, (_, fn, a, b) => {
                const nums = rangeNums(a, b);
                const k = fn.toUpperCase();
                if (k === 'COUNT') return String(nums.length);
                if (!nums.length) return '0';
                if (k === 'SUM') return String(nums.reduce((x, y) => x + y, 0));
                if (k === 'AVERAGE' || k === 'AVG') return String(nums.reduce((x, y) => x + y, 0) / nums.length);
                if (k === 'MIN') return String(Math.min(...nums));
                if (k === 'MAX') return String(Math.max(...nums));
                return '0';
            })
            .replace(/\b([A-Z]+\d+)\b/gi, (_, ref) => {
                const p = parseRef(ref);
                if (!p) return '0';
                const n = numAt(p.r, p.c);
                return String(n ?? 0);
            });
        if (!/^[0-9+\-*/().\s]+$/.test(replaced)) return s;
        const val = evalArith(replaced);
        if (typeof val === 'number' && Number.isFinite(val)) {
            return Number.isInteger(val) ? String(val) : String(Math.round(val * 10000) / 10000);
        }
        return s;
    } catch {
        return '#오류';
    }
}

// CSP(unsafe-eval 금지)에서도 동작하는 순수 사칙연산 계산기
function evalArith(str) {
    const tokens = str.match(/\d+(?:\.\d+)?|[+\-*/()]/g);
    if (!tokens) return NaN;
    let i = 0;
    const peek = () => tokens[i];
    const eat = () => tokens[i++];
    function expr() {
        let v = term();
        while (peek() === '+' || peek() === '-') {
            const op = eat();
            const r = term();
            v = op === '+' ? v + r : v - r;
        }
        return v;
    }
    function term() {
        let v = factor();
        while (peek() === '*' || peek() === '/') {
            const op = eat();
            const r = factor();
            v = op === '*' ? v * r : v / r;
        }
        return v;
    }
    function factor() {
        if (peek() === '+') { eat(); return factor(); }
        if (peek() === '-') { eat(); return -factor(); }
        if (peek() === '(') {
            eat();
            const v = expr();
            if (peek() === ')') eat();
            return v;
        }
        return Number(eat());
    }
    const out = expr();
    return i === tokens.length ? out : NaN;
}

class XlsxEditor {
    constructor(pane, tab, src) {
        this.pane = pane;
        this.tab = tab;
        this.src = { ...src };
        this.name = src.name || '새_엑셀.xlsx';
        this.sheets = [blankSheet('시트1')];
        this.sheetIdx = 0;
        this.sel = { r: 0, c: 0 };
        this.editing = null;
        this.undoStack = [];
        this.redoStack = [];
        this.dirty = false;
        this.saving = false;
        this.build();
        this.load();
    }

    sheet() { return this.sheets[this.sheetIdx] || this.sheets[0]; }

    dims() {
        const rows = this.sheet().rows || [];
        const maxR = Math.max(MIN_ROWS, rows.length + 5);
        const maxC = Math.max(MIN_COLS, ...rows.map(r => (r?.length || 0) + 3));
        return { rows: Math.min(maxR, 300), cols: Math.min(maxC, 50) };
    }

    cellVal(r, c) {
        const v = this.sheet().rows?.[r]?.[c];
        return v == null ? '' : String(v);
    }

    pushUndo() {
        this.undoStack.push({ sheets: cloneSheets(this.sheets), sheetIdx: this.sheetIdx });
        if (this.undoStack.length > 40) this.undoStack.shift();
        this.redoStack.length = 0;
    }

    setDirty(v) {
        this.dirty = v;
        this.stateEl.textContent = this.saving ? '저장 중…' : (v ? '● 저장 전 고침' : '저장됨');
        this.stateEl.classList.toggle('dirty', v && !this.saving);
        this.tab.setTitle(`${v ? '● ' : '📊 '}${this.name}`);
    }

    build() {
        this.titleInp = el('input.xlsx-title', {
            type: 'text',
            value: this.name.replace(/\.xlsx$/i, ''),
            'aria-label': '엑셀 파일 이름',
            title: '파일 이름 (저장할 때 이 이름으로 저장됩니다)',
            onchange: () => {
                const v = this.titleInp.value.trim() || '새_엑셀';
                this.name = v.toLowerCase().endsWith('.xlsx') ? v : `${v}.xlsx`;
                this.setDirty(this.dirty);
            },
        });
        this.stateEl = el('span.xlsx-state', '새 엑셀');
        const btn = (label, title, fn, cls = '') => el(`button.btn.small${cls}`, { type: 'button', title, onclick: guarded(fn) }, label);

        this.bar = el('div.xlsx-bar',
            el('span.xlsx-badge', 'XLSX'),
            this.titleInp,
            this.stateEl,
            el('span.xlsx-sep'),
            btn('행 추가', '선택한 줄 아래에 빈 줄 추가', () => this.addRow()),
            btn('행 삭제', '선택한 줄 삭제', () => this.delRow()),
            btn('열 추가', '선택한 칸 오른쪽에 빈 열 추가', () => this.addCol()),
            btn('열 삭제', '선택한 열 삭제', () => this.delCol()),
            el('span.xlsx-sep'),
            btn('되돌리기', 'Ctrl+Z', () => this.undo()),
            btn('다시 실행', 'Ctrl+Y', () => this.redo()),
            el('span.xlsx-grow'),
            btn('내 PC로 받기', '현재 내용을 .xlsx 파일로 내려받기', () => this.downloadCopy()),
            btn('저장', 'Ctrl+S (원본은 그대로 두고 저장)', () => this.save(), '.primary'),
        );

        this.refEl = el('span.xlsx-ref', 'A1');
        this.fxInp = el('input.xlsx-fx-inp', {
            type: 'text',
            placeholder: '값 또는 수식 입력 (예: =SUM(B2:B10))',
            'aria-label': '선택한 칸 값 또는 수식',
        });
        this.fxInp.addEventListener('keydown', e => {
            if (e.key === 'Enter') {
                e.preventDefault();
                this.commitVal(this.sel.r, this.sel.c, this.fxInp.value);
                this.moveSel(1, 0);
                this.gridWrap.focus();
            } else if (e.key === 'Escape') {
                this.syncFx();
                this.gridWrap.focus();
            }
        });
        this.fxInp.addEventListener('change', () => {
            this.commitVal(this.sel.r, this.sel.c, this.fxInp.value);
        });
        const fxBar = el('div.xlsx-fx', this.refEl, el('span.xlsx-fx-lbl', 'fx'), this.fxInp);

        this.gridWrap = el('div.xlsx-grid-wrap', { tabIndex: 0, 'aria-label': '엑셀 표' });
        this.gridWrap.addEventListener('keydown', e => this.onGridKey(e));
        this.gridWrap.addEventListener('paste', e => this.onPaste(e));

        this.sheetBar = el('div.xlsx-sheets', { role: 'tablist', 'aria-label': '시트 목록' });
        this.wrap = el('div.xlsx-wrap', this.bar, fxBar, this.gridWrap, this.sheetBar);
        clear(this.pane, this.wrap);

        this.pane.addEventListener('keydown', e => {
            const ctrl = e.ctrlKey || e.metaKey;
            if (ctrl && e.code === 'KeyS') { e.preventDefault(); this.save(); }
            else if (ctrl && e.code === 'KeyZ' && !this.editing && document.activeElement !== this.fxInp && document.activeElement !== this.titleInp) {
                e.preventDefault();
                if (e.shiftKey) this.redo(); else this.undo();
            } else if (ctrl && e.code === 'KeyY' && !this.editing && document.activeElement !== this.fxInp) {
                e.preventDefault();
                this.redo();
            }
        });

        bindDropZone(this.pane, {
            accept: '.xlsx', acceptDesk: true,
            onOsFiles: guarded(async ([file]) => openXlsxEditor({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
            onDeskFile: f => openXlsxEditor({ path: f.path, name: f.name }),
            onReject: msg => toast(msg, 'error'),
        });
    }

    async load() {
        try {
            if (this.src.blank) {
                this.sheets = [blankSheet('시트1')];
                this.setDirty(false);
            } else if (this.src.bytes) {
                const r = await api.postBytes('/api/xlsxedit/parse', { name: this.name }, this.src.bytes);
                this.name = r.name || this.name;
                this.sheets = r.sheets?.length ? r.sheets : [blankSheet('시트1')];
                this.setDirty(false);
            } else if (this.src.output) {
                const r = await api.get(`/api/xlsxedit/file?output=${encodeURIComponent(this.src.output)}`);
                this.name = r.name || this.name;
                this.sheets = r.sheets?.length ? r.sheets : [blankSheet('시트1')];
                this.setDirty(false);
            } else if (this.src.path) {
                const r = await api.get(`/api/xlsxedit/file?path=${encodeURIComponent(this.src.path)}`);
                this.name = r.name || this.name;
                this.sheets = r.sheets?.length ? r.sheets : [blankSheet('시트1')];
                this.setDirty(false);
            }
            this.titleInp.value = this.name.replace(/\.xlsx$/i, '');
            this.renderAll();
        } catch (e) {
            toast(`엑셀을 열지 못했어요: ${e.message}`, 'error');
            this.renderAll();
        }
    }

    renderAll() {
        this.renderGrid();
        this.renderSheets();
        this.syncFx();
    }

    renderSheets() {
        const tabs = this.sheets.map((sh, i) => {
            const on = i === this.sheetIdx;
            const del = this.sheets.length > 1
                ? el('button.xlsx-shtab-x', {
                    type: 'button', title: '시트 지우기', 'aria-label': `${sh.name} 지우기`,
                    onclick: e => { e.stopPropagation(); this.delSheet(i); },
                }, '×')
                : null;
            return el(`button.xlsx-shtab${on ? '.on' : ''}`, {
                type: 'button', role: 'tab', 'aria-selected': String(on),
                title: '누르면 시트 전환 · 두 번 누르면 이름 바꾸기',
                onclick: () => { this.sheetIdx = i; this.sel = { r: 0, c: 0 }; this.editing = null; this.renderAll(); },
                ondblclick: () => this.renameSheet(i),
            }, sh.name, del);
        });
        const addBtn = el('button.btn.small', {
            type: 'button', title: '새 시트 추가',
            onclick: () => this.addSheet(),
        }, '+ 시트');
        clear(this.sheetBar, ...tabs, addBtn);
    }

    renderGrid() {
        const sh = this.sheet();
        const { rows: nrows, cols: ncols } = this.dims();
        const thead = el('thead', el('tr',
            el('th.xlsx-corner', ''),
            ...Array.from({ length: ncols }, (_, c) => el(`th${c === this.sel.c ? '.on' : ''}`, { dataset: { col: c } }, colLetter(c))),
        ));
        const tbody = el('tbody');
        for (let r = 0; r < nrows; r++) {
            const tr = el('tr');
            tr.append(el(`th.xlsx-rn${r === this.sel.r ? '.on' : ''}`, { dataset: { row: r } }, String(r + 1)));
            for (let c = 0; c < ncols; c++) {
                const raw = this.cellVal(r, c);
                const shown = evalCell(raw, sh.rows);
                const isNum = shown !== '' && !Number.isNaN(Number(shown));
                const isSel = r === this.sel.r && c === this.sel.c;
                const fill = sh.fills?.[`${r},${c}`];
                const td = el(`td.xlsx-cell${isSel ? '.sel' : ''}${isNum ? '.num' : ''}`, {
                    dataset: { r, c },
                    style: fill && !isSel ? `background:${fill}` : '',
                    onclick: () => this.selectCell(r, c),
                    ondblclick: () => this.startEdit(r, c),
                }, el('span.xlsx-cell-txt', shown));
                tr.append(td);
            }
            tbody.append(tr);
        }
        clear(this.gridWrap, el('table.xlsx-tbl', thead, tbody));
    }

    syncFx() {
        this.refEl.textContent = `${colLetter(this.sel.c)}${this.sel.r + 1}`;
        this.fxInp.value = this.cellVal(this.sel.r, this.sel.c);
    }

    selectCell(r, c, focusGrid = true) {
        if (this.editing) this.finishEdit(true);
        const { rows, cols } = this.dims();
        this.sel = { r: Math.max(0, Math.min(rows - 1, r)), c: Math.max(0, Math.min(cols - 1, c)) };
        const prev = this.gridWrap.querySelector('td.sel');
        if (prev) prev.classList.remove('sel');
        this.gridWrap.querySelectorAll('th.on').forEach(x => x.classList.remove('on'));
        const td = this.gridWrap.querySelector(`td[data-r="${this.sel.r}"][data-c="${this.sel.c}"]`);
        if (td) {
            td.classList.add('sel');
            td.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
        this.gridWrap.querySelector(`th[data-col="${this.sel.c}"]`)?.classList.add('on');
        this.gridWrap.querySelector(`th[data-row="${this.sel.r}"]`)?.classList.add('on');
        this.syncFx();
        if (focusGrid) this.gridWrap.focus({ preventScroll: true });
    }

    moveSel(dr, dc) { this.selectCell(this.sel.r + dr, this.sel.c + dc); }

    startEdit(r, c, initChar = null) {
        this.selectCell(r, c, false);
        const td = this.gridWrap.querySelector(`td[data-r="${r}"][data-c="${c}"]`);
        if (!td) return;
        const val = initChar !== null ? initChar : this.cellVal(r, c);
        const inp = el('input.xlsx-cell-inp', { type: 'text', value: val });
        this.editing = { r, c, inp };
        clear(td, inp);
        inp.focus();
        if (initChar === null) inp.select();
        else inp.setSelectionRange(val.length, val.length);
        inp.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); this.finishEdit(true); this.moveSel(1, 0); }
            else if (e.key === 'Tab') { e.preventDefault(); this.finishEdit(true); this.moveSel(0, e.shiftKey ? -1 : 1); }
            else if (e.key === 'Escape') { e.preventDefault(); this.finishEdit(false); this.gridWrap.focus(); }
        });
        inp.addEventListener('blur', () => { if (this.editing?.inp === inp) this.finishEdit(true); });
    }

    finishEdit(save) {
        if (!this.editing) return;
        const { r, c, inp } = this.editing;
        const next = inp.value;
        this.editing = null;
        if (save) this.commitVal(r, c, next);
        else this.renderGrid();
    }

    commitVal(r, c, rawVal) {
        const cur = this.cellVal(r, c);
        if (cur === rawVal) { this.renderGrid(); return; }
        this.pushUndo();
        const rows = this.sheet().rows;
        while (rows.length <= r) rows.push([]);
        while (rows[r].length <= c) rows[r].push('');
        rows[r][c] = rawVal;
        this.setDirty(true);
        this.renderGrid();
        this.syncFx();
    }

    onGridKey(e) {
        if (this.editing) return;
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.code === 'KeyC') {
            navigator.clipboard?.writeText(this.cellVal(this.sel.r, this.sel.c)).catch(() => {});
            return;
        }
        if (ctrl || e.altKey) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); this.moveSel(1, 0); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); this.moveSel(-1, 0); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.moveSel(0, 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); this.moveSel(0, -1); }
        else if (e.key === 'Tab') { e.preventDefault(); this.moveSel(0, e.shiftKey ? -1 : 1); }
        else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c); }
        else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.commitVal(this.sel.r, this.sel.c, ''); }
        else if (e.key.length === 1) { e.preventDefault(); this.startEdit(this.sel.r, this.sel.c, e.key); }
    }

    onPaste(e) {
        if (this.editing) return;
        const text = e.clipboardData?.getData('text/plain');
        if (!text) return;
        e.preventDefault();
        const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
        this.pushUndo();
        const rows = this.sheet().rows;
        lines.forEach((line, dr) => {
            const cols = line.split('\t');
            const rr = this.sel.r + dr;
            while (rows.length <= rr) rows.push([]);
            cols.forEach((val, dc) => {
                const cc = this.sel.c + dc;
                while (rows[rr].length <= cc) rows[rr].push('');
                rows[rr][cc] = val;
            });
        });
        this.setDirty(true);
        this.renderGrid();
        this.syncFx();
    }

    addRow() {
        this.pushUndo();
        const rows = this.sheet().rows;
        while (rows.length <= this.sel.r) rows.push([]);
        rows.splice(this.sel.r + 1, 0, []);
        this.setDirty(true);
        this.renderGrid();
    }

    delRow() {
        const rows = this.sheet().rows;
        if (this.sel.r >= rows.length) return;
        this.pushUndo();
        rows.splice(this.sel.r, 1);
        this.setDirty(true);
        this.renderGrid();
        this.syncFx();
    }

    addCol() {
        this.pushUndo();
        for (const row of this.sheet().rows) {
            if (row.length > this.sel.c + 1) row.splice(this.sel.c + 1, 0, '');
        }
        this.setDirty(true);
        this.renderGrid();
    }

    delCol() {
        this.pushUndo();
        for (const row of this.sheet().rows) {
            if (this.sel.c < row.length) row.splice(this.sel.c, 1);
        }
        this.setDirty(true);
        this.renderGrid();
        this.syncFx();
    }

    addSheet() {
        this.pushUndo();
        this.sheets.push(blankSheet(`시트${this.sheets.length + 1}`));
        this.sheetIdx = this.sheets.length - 1;
        this.sel = { r: 0, c: 0 };
        this.setDirty(true);
        this.renderAll();
    }

    renameSheet(i) {
        const next = window.prompt('시트 이름을 입력하세요', this.sheets[i].name);
        if (!next || !next.trim()) return;
        this.pushUndo();
        this.sheets[i].name = next.trim().slice(0, 31);
        this.setDirty(true);
        this.renderSheets();
    }

    delSheet(i) {
        if (this.sheets.length <= 1) return;
        this.pushUndo();
        this.sheets.splice(i, 1);
        this.sheetIdx = Math.max(0, Math.min(this.sheetIdx, this.sheets.length - 1));
        this.sel = { r: 0, c: 0 };
        this.setDirty(true);
        this.renderAll();
    }

    undo() {
        if (!this.undoStack.length) return;
        this.redoStack.push({ sheets: cloneSheets(this.sheets), sheetIdx: this.sheetIdx });
        const prev = this.undoStack.pop();
        this.sheets = prev.sheets;
        this.sheetIdx = prev.sheetIdx;
        this.setDirty(true);
        this.renderAll();
    }

    redo() {
        if (!this.redoStack.length) return;
        this.undoStack.push({ sheets: cloneSheets(this.sheets), sheetIdx: this.sheetIdx });
        const next = this.redoStack.pop();
        this.sheets = next.sheets;
        this.sheetIdx = next.sheetIdx;
        this.setDirty(true);
        this.renderAll();
    }

    async save() {
        if (this.editing) this.finishEdit(true);
        if (this.saving) return;
        this.saving = true;
        this.setDirty(this.dirty);
        try {
            const r = await api.post('/api/xlsxedit/save', {
                name: this.name,
                sheets: this.sheets,
                source_path: this.src.path || '',
                output_name: this.src.output || '',
                copy: !!this.src.copy,
            });
            this.name = r.name || this.name;
            this.titleInp.value = this.name.replace(/\.xlsx$/i, '');
            if (r.where === 'folder' && r.path) {
                this.src.path = r.path;
                this.src.copy = false;
            } else if (r.output) {
                this.src.output = r.output;
                emit('outputs-changed');
            }
            this.saving = false;
            this.setDirty(false);
            toast(`${this.name} 저장했어요 (${r.where === 'folder' ? '업무 폴더' : '만든 문서'}).`, 'ok');
        } catch (e) {
            this.saving = false;
            this.setDirty(this.dirty);
            toast(`저장하지 못했어요: ${e.message}`, 'error');
        }
    }

    async downloadCopy() {
        if (this.editing) this.finishEdit(true);
        const res = await fetch('/api/xlsxedit/export', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Desk-Token': document.querySelector('meta[name="desk-token"]')?.content || '',
            },
            body: JSON.stringify({ sheets: this.sheets }),
        });
        if (!res.ok) throw new Error('엑셀 파일을 만들지 못했습니다');
        download(await res.blob(), this.name.toLowerCase().endsWith('.xlsx') ? this.name : `${this.name}.xlsx`);
        toast(`${this.name} 내려받았어요.`, 'ok');
    }
}

export function openXlsxEditor(src = {}) {
    if (document.getElementById('app')?.dataset.view !== 'documents') showView('documents');
    const id = `xlsxedit-${++seq}`;
    const name = src.name || '새_엑셀.xlsx';
    return openTab({
        id,
        title: `📊 ${name}`,
        where: 'documents',
        wide: true,
        render(pane, tab) {
            new XlsxEditor(pane, tab, { ...src, name });
        },
    });
}

export function openBlankXlsx() {
    return openXlsxEditor({ blank: true, name: '새_엑셀.xlsx' });
}
