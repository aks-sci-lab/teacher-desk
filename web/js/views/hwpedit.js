// ✎ 한글 편집기 (0.6.44, 선생님 "경량 한글 편집 프로그램", "오른쪽에 편집 기능 막대"): hwp·hwpx 를 쪽 모양 그대로 보고
// 글·표 칸을 눌러 고친 뒤 새 이름으로 저장. 엔진은 rhwp(MIT, 브라우저 안 WASM) — 문서는 이 PC 밖으로 나가지 않음.
// - 여는 곳: 문서 작성의 [양식에서 시작]·[내 PC 파일]·만든 문서, 파일 탐색기·AI 채팅창의 업무 폴더 한글 파일.
// - 저장: 원본은 그대로. 업무 폴더 파일은 같은 폴더에 '이름_고침.hwp', 나머지는 '만든 문서' 에 (desk/api/hwpedit.py).
// - 오른쪽 AI 채팅창: 고른 칸을 같이 보고 다듬기·빈칸 채우기 → [칸에 넣기] 를 눌러야 문서에 들어감 (aidock.js setDockHelper).
import { api } from '../api.js';
import { el, clear, toast, guarded, download } from '../ui.js';
import { openTab, on, activeTabInfo } from '../shell.js';
import { setDockHelper } from '../aidock.js';
import { loadRhwp, pageSlots, readSlot, writeSlot, slotLabel, charProps, applyChar, applyPara, TABLE } from '../hwp/core.js';

const COLORS = [['#000000', '검정'], ['#c0392b', '빨강'], ['#1f4e79', '파랑'], ['#00875a', '초록']];
const editors = new Map();   // 탭 id → 편집기 (AI 채팅창이 지금 탭의 고른 칸을 알게)
let seq = 0;
const BAR_KEY = 'desk.hwp.bar';   // 편집 막대 자리: 'side'(문서 오른쪽, 기본) | 'top'(문서 위) — 선생님 "위에 둘지 옆에 둘지 정할 수 있게"
const barPlace = () => { try { return localStorage.getItem(BAR_KEY) === 'top' ? 'top' : 'side'; } catch { return 'side'; } };

function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

// 업무 폴더 파일(path)·만든 문서(output)·이미 가진 바이트(bytes) 중 하나로 열기
export async function openHwpEditor(src) {
    const name = src.name || (src.path || src.output || '').split('/').pop();
    const id = src.path ? `hwpedit-p-${src.path}` : src.output ? `hwpedit-o-${src.output}` : `hwpedit-${++seq}`;
    return openTab({ id, title: `✎ ${name}`, wide: true, onClose: () => { editors.get(id)?.dispose(); editors.delete(id); syncDock(); },
        render(pane, tab) { pane.classList.add('hwp-pane'); editors.get(id)?.dispose(); editors.set(id, new Editor(pane, tab, { ...src, name, id })); } });
}

// 업무 폴더 '양식' 폴더 서식 고르기 (복사본으로 엶 — 저장은 만든 문서로, 원본 서식은 그대로)
export async function pickForm(anchor) {
    const r = await api.get('/api/hwpedit/forms');
    const list = el('div.hwp-forms');
    if (!r.folder) list.append(el('p.small.muted', '업무 폴더를 먼저 정하고 [색인 만들기]를 누르세요.'));
    else if (!r.forms.length) list.append(el('p.small.muted', "업무 폴더의 '양식' 폴더에 한글 서식(.hwp · .hwpx)이 없습니다. 색인을 다시 만들면 나타납니다."));
    for (const f of r.forms) {
        list.append(el('button.hwp-form', { type: 'button', title: f.path, onclick: () => { close(); openHwpEditor({ path: f.path, name: f.name, copy: true }); } },
            el('b', f.name), el('span.small.muted', [f.year ? `${f.year}학년도` : '', f.summary].filter(Boolean).join(' · '))));
    }
    if (r.outputs.length) {
        list.append(el('h4', '만든 문서'));
        for (const o of r.outputs.slice(0, 8)) {
            list.append(el('button.hwp-form', { type: 'button', onclick: () => { close(); openHwpEditor({ output: o.name }); } },
                el('b', o.name), el('span.small.muted', o.at)));
        }
    }
    const pop = el('div.hwp-pop', el('h4', "양식에서 시작 (복사본으로 엽니다)"), list);
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); };
    const outside = e => { if (!pop.contains(e.target)) close(); };
    (anchor?.parentElement || document.body).append(pop);
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
}

// 내 PC 에서 파일 고르기 (저장은 만든 문서로)
export function pickLocal() {
    const input = el('input', { type: 'file', accept: '.hwp,.hwpx', hidden: true });
    input.onchange = async () => {
        const f = input.files[0];
        input.remove();
        if (f) openHwpEditor({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    document.body.append(input);
    input.click();
}

class Editor {
    constructor(pane, tab, src) {
        this.pane = pane; this.tab = tab; this.src = src;
        this.ext = src.name.toLowerCase().endsWith('.hwp') ? 'hwp' : 'hwpx';
        this.scale = 1; this.cur = null; this.slots = []; this.history = []; this.dirty = 0;
        this.build();
        this.load().catch(e => { clear(this.desk, el('div.hwp-empty.err', e.message || String(e))); });
    }

    dispose() { for (const h of this.history) try { this.doc?.discardSnapshot(h); } catch { /* 이미 닫힘 */ } this.doc?.free?.(); this.doc = null; }

    build() {
        this.desk = el('div.hwp-desk', el('div.hwp-empty', '한글 엔진을 준비하는 중…'));
        this.state = el('span.hwp-state');
        const b = (label, title, fn, cls = '') => el(`button.btn.small${cls}`, { type: 'button', title, onclick: guarded(fn) }, label);
        this.saveBtn = b('저장', '원본은 그대로 두고 새 파일(_고침)로 저장합니다', () => this.save(), '.primary');
        this.undoBtn = b('되돌리기', '방금 고친 것 되돌리기 (Ctrl+Z)', () => this.undo());
        this.undoBtn.disabled = true;
        this.picked = el('div.hwp-picked', el('span.small.muted', '문서에서 글이나 표 칸을 누르세요.'));
        const color = el('select', { 'aria-label': '글자 색', onchange: guarded(() => { this.tool(s => applyChar(this.doc, s, { textColor: color.value })); color.value = ''; }) },
            el('option', { value: '' }, '글자 색'), ...COLORS.map(([v, n]) => el('option', { value: v }, n)));
        this.rows = el('input', { type: 'number', min: 1, max: 30, value: 3, 'aria-label': '줄 수' });
        this.cols = el('input', { type: 'number', min: 1, max: 12, value: 3, 'aria-label': '칸 수' });
        this.list = el('div.hwp-list');
        const t = (label, title, fn) => b(label, title, () => this.tool(fn));
        const panel = el('aside.hwp-panel',
            el('section', el('div.hwp-file', el('b', { title: this.src.name }, this.src.name), this.state),
                el('div.hwp-row', this.saveBtn, b('받기', '지금 모양 그대로 내 PC 로 내려받기', () => this.downloadCopy()), this.undoBtn,
                    b('＋', '크게 보기', () => this.zoom(0.15)), b('－', '작게 보기', () => this.zoom(-0.15)))),
            el('section', el('h4', '고른 칸'), this.picked,
                el('div.hwp-row', b('고치기', '고른 칸 글 고치기 (칸을 두 번 눌러도 됨)', () => this.cur && this.edit(this.curSlot())),
                    b('AI 도움', '오른쪽 AI 채팅창에서 이 칸 다듬기·채우기', () => document.querySelector('#dock .dock-helper button')?.focus()))),
            el('section', el('h4', '글자'),
                el('div.hwp-row', t('가 굵게', '굵게 (다시 누르면 풂)', s => applyChar(this.doc, s, { bold: !charProps(this.doc, s).bold })),
                    t('가－', '글자 작게', s => applyChar(this.doc, s, { fontSize: Math.max(600, charProps(this.doc, s).fontSize - 100) })),
                    t('가＋', '글자 크게', s => applyChar(this.doc, s, { fontSize: charProps(this.doc, s).fontSize + 100 })),
                    t('밑줄', '밑줄 (다시 누르면 풂)', s => applyChar(this.doc, s, { underline: !charProps(this.doc, s).underline }))),
                el('div.hwp-row', color)),
            el('section', el('h4', '문단'),
                el('div.hwp-row', t('왼쪽', '왼쪽 정렬', s => applyPara(this.doc, s, { alignment: 'left' })),
                    t('가운데', '가운데 정렬', s => applyPara(this.doc, s, { alignment: 'center' })),
                    t('오른쪽', '오른쪽 정렬', s => applyPara(this.doc, s, { alignment: 'right' })),
                    t('양쪽', '양쪽 정렬', s => applyPara(this.doc, s, { alignment: 'justify' })))),
            el('section', el('h4', '표'),
                el('div.hwp-row', t('줄 추가', '고른 칸 아래에 줄 추가', s => TABLE.rowBelow(this.doc, s)),
                    t('줄 지우기', '고른 칸이 있는 줄 지우기', s => TABLE.deleteRow(this.doc, s))),
                el('div.hwp-row', t('칸 추가', '고른 칸 오른쪽에 칸 추가 (표 너비는 그대로)', s => TABLE.colRight(this.doc, s)),
                    t('칸 지우기', '고른 칸이 있는 세로 칸 지우기', s => TABLE.deleteCol(this.doc, s))),
                el('div.hwp-row', t('오른쪽 칸과 합치기', '고른 칸과 오른쪽 칸을 하나로', s => TABLE.mergeRight(this.doc, s))),
                el('div.hwp-row.hwp-newtable', t('새 표', '고른 본문 줄 끝에 새 표', s => TABLE.newTable(this.doc, s, +this.rows.value || 3, +this.cols.value || 3)),
                    this.rows, el('span', '줄 ×'), this.cols, el('span', '칸'))),
            el('details', { open: true }, el('summary', '고칠 수 있는 칸'), this.list));
        const wrap = el(`div.hwp-wrap.${barPlace()}`, panel, this.desk);
        const placeBtn = b('', '편집 막대를 문서 위 / 오른쪽으로 옮기기', () => {
            const next = wrap.classList.contains('top') ? 'side' : 'top';
            try { localStorage.setItem(BAR_KEY, next); } catch { /* 기억 못 해도 됨 */ }
            wrap.classList.toggle('top', next === 'top');
            wrap.classList.toggle('side', next === 'side');
            placeBtn.textContent = next === 'top' ? '막대 옆으로' : '막대 위로';
        });
        placeBtn.textContent = barPlace() === 'top' ? '막대 옆으로' : '막대 위로';
        panel.firstChild.querySelector('.hwp-row').append(placeBtn);
        clear(this.pane, wrap);
        this.desk.addEventListener('click', e => { if (e.target === this.desk) this.closeBox(); });
        this.pane.addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest('textarea')) { e.preventDefault(); this.undo(); }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); guarded(() => this.save())(); }
        });
    }

    async load() {
        const mod = await loadRhwp(m => { this.desk.firstChild && (this.desk.firstChild.textContent = m); });
        let bytes = this.src.bytes;
        if (!bytes) {
            const q = this.src.path ? `path=${encodeURIComponent(this.src.path)}` : `output=${encodeURIComponent(this.src.output)}`;
            bytes = new Uint8Array(await (await api.get(`/api/hwpedit/file?${q}`)).arrayBuffer());
        }
        try {
            this.doc = new mod.HwpDocument(bytes);
        } catch (e) {
            throw new Error(`이 파일은 열 수 없습니다 (${e.message || e}). 암호가 걸렸거나 배포용 문서일 수 있어요.`);
        }
        this.original = new Map();
        // 노트북처럼 좁은 화면이면 쪽 너비에 맞춰 처음 크기를 줄임
        const w = JSON.parse(this.doc.getPageInfo(0)).width;
        const room = this.desk.clientWidth - 28;
        if (room > 200 && room < w) this.scale = Math.max(0.6, Math.floor((room / w) * 20) / 20);
        this.render();
        for (const s of this.slots) this.original.set(s.key, s.text);
        this.renderList();
        this.status();
    }

    curSlot() { return this.slots.find(x => x.key === this.cur); }

    // 쪽마다 SVG + 그 위에 누를 수 있는 칸
    render() {
        const y = this.desk.scrollTop;
        clear(this.desk);
        this.slots = [];
        for (let p = 0; p < this.doc.pageCount(); p++) {
            const info = JSON.parse(this.doc.getPageInfo(p));
            const inner = el('div.hwp-inner', { style: `width:${info.width}px;height:${info.height}px;transform:scale(${this.scale})` });
            inner.innerHTML = this.doc.renderPageSvg(p);   // rhwp 가 만든 SVG (스크립트 없음, CSP 로 막힘)
            for (const s of pageSlots(this.doc, p)) {
                this.slots.push(s);
                inner.append(el('div.hwp-hit', {
                    dataset: { key: s.key }, title: slotLabel(s),
                    style: `left:${s.x1 - 2}px;top:${s.y1 - 2}px;width:${s.x2 - s.x1 + 4}px;height:${s.y2 - s.y1 + 4}px`,
                    onclick: e => { e.stopPropagation(); this.select(s.key); },
                    ondblclick: e => { e.stopPropagation(); this.edit(s); },
                }));
            }
            this.desk.append(el('div.hwp-page', { style: `width:${info.width * this.scale}px;height:${info.height * this.scale}px` }, inner));
        }
        this.desk.scrollTop = y;
        this.mark();
    }

    changed(s) { return this.original?.has(s.key) && this.original.get(s.key) !== s.text; }

    mark() {
        for (const s of this.slots) {
            for (const n of this.pane.querySelectorAll(`[data-key="${CSS.escape(s.key)}"]`)) {
                n.classList.toggle('changed', this.changed(s));
                n.classList.toggle('on', s.key === this.cur);
            }
        }
    }

    renderList() {
        clear(this.list, ...this.slots.filter(s => !s.isLabel && (s.label || s.text.trim())).map(s =>
            el('button.hwp-slot', { type: 'button', dataset: { key: s.key }, onclick: () => this.select(s.key, true), ondblclick: () => this.edit(s) },
                el('b', slotLabel(s), this.changed(s) ? el('span.hwp-mark', ' · 고침') : null),
                el('span', s.text.replace(/\n/g, ' / ').trim() || '(빈칸)'))));
        this.mark();
    }

    status() {
        this.state.textContent = this.dirty ? `고침 ${this.dirty}번 · 저장 전` : `${this.doc.pageCount()}쪽 · ${this.ext.toUpperCase()}`;
        this.state.classList.toggle('dirty', !!this.dirty);
        this.undoBtn.disabled = !this.history.length;
        this.tab.setTitle(`${this.dirty ? '● ' : '✎ '}${this.src.name}`);
    }

    select(key, scroll) {
        this.cur = key;
        this.mark();
        const s = this.curSlot();
        if (!s) return;
        clear(this.picked, el('b', slotLabel(s)), el('div.hwp-picked-text', s.text || '(빈칸)'));
        if (scroll) this.pane.querySelector(`.hwp-hit[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        syncDock();
    }

    closeBox() { this.pane.querySelector('.hwp-box')?.remove(); }

    // 그 자리에 글 고치는 칸
    edit(s) {
        if (!s) return;
        this.select(s.key);
        this.closeBox();
        const inner = this.pane.querySelectorAll('.hwp-inner')[s.page];
        const multi = s.kind === 'cell';
        const w = Math.max(s.x2 - s.x1 + 8, 280);
        const ta = el('textarea', { rows: Math.min(12, Math.max(2, s.text.split('\n').length + 1)) });
        ta.value = s.text;
        const apply = () => { this.closeBox(); this.setText(s.key, ta.value); };
        const boxEl = el('div.hwp-box', { style: `left:${Math.max(0, s.x1 - 4)}px;top:${s.y1 - 4}px;width:${w}px` },
            ta, el('div.hwp-box-row', el('span.small.muted', multi ? 'Enter 줄바꿈 · Ctrl+Enter 적용 · Esc 취소' : 'Enter 적용 · Esc 취소'),
                el('button.btn.small', { type: 'button', onclick: () => this.closeBox() }, '취소'),
                el('button.btn.small.primary', { type: 'button', onclick: apply }, '적용')));
        ta.addEventListener('keydown', e => {
            if (e.key === 'Escape') this.closeBox();
            else if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || !multi)) { e.preventDefault(); apply(); }
        });
        inner.append(boxEl);
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
    }

    // 고치기 한 번 = 스냅숏 하나 (되돌리기)
    change(fn) {
        const snap = this.doc.saveSnapshot();
        try {
            fn();
        } catch (e) {
            this.doc.restoreSnapshot(snap);
            this.doc.discardSnapshot(snap);
            throw e;
        }
        this.history.push(snap);
        if (this.history.length > 50) this.doc.discardSnapshot(this.history.shift());
        this.dirty++;
        const keep = this.cur;
        this.render();
        this.renderList();
        if (keep && this.slots.some(x => x.key === keep)) this.select(keep);
        this.status();
    }

    setText(key, text) {
        const s = this.slots.find(x => x.key === key);
        if (!s || s.text === text) return false;
        try { this.change(() => writeSlot(this.doc, s, text)); } catch (e) { toast(`고치지 못했습니다: ${e.message}`, 'error'); return false; }
        return true;
    }

    tool(fn) {
        const s = this.curSlot();
        if (!s) { toast('먼저 문서에서 글이나 표 칸을 누르세요.'); return; }
        this.change(() => fn(s));
    }

    undo() {
        const h = this.history.pop();
        if (h == null) return;
        this.doc.restoreSnapshot(h);
        this.doc.discardSnapshot(h);
        this.dirty = Math.max(0, this.dirty - 1);
        this.render();
        this.renderList();
        this.status();
    }

    zoom(d) { this.scale = Math.min(2, Math.max(0.6, Math.round((this.scale + d) * 100) / 100)); this.render(); }

    bytes() { return this.ext === 'hwp' ? this.doc.exportHwp() : this.doc.exportHwpx(); }

    async save() {
        const r = await api.post('/api/hwpedit/save', { name: this.src.name, data: toBase64(this.bytes()),
            path: this.src.path && !this.src.copy ? this.src.path : undefined });
        this.dirty = 0;
        this.status();
        toast(r.where === 'folder' ? `업무 폴더에 '${r.name}' 로 저장했습니다 (원본은 그대로).`
            : `'${r.name}' 로 저장했습니다. 문서 작성 → 만든 문서에서 받을 수 있어요.`, 'ok', 6000);
    }

    downloadCopy() { download(new Blob([this.bytes()]), this.src.name.replace(/(\.hwpx?)$/i, '_고침$1')); }

    // ---- 오른쪽 AI 채팅창에 줄 것: 고른 칸 + 문서 칸 목록, [칸에 넣기] ----
    dockHelper() {
        const s = this.curSlot();
        if (!this.doc || !s) return null;
        const lines = this.slots.filter(x => !x.isLabel && (x.label || x.text.trim()))
            .map(x => `${x.key === s.key ? '▶ ' : ''}[${slotLabel(x)}] ${x.text.replace(/\n/g, ' / ') || '(빈칸)'}`);
        const empty = this.slots.filter(x => x.label && !x.text.trim());
        return {
            label: slotLabel(s), key: s.key, text: s.text, empty: empty.map(x => x.label),
            title: `한글 편집기 · ${this.src.name}`,
            context: `[문서] ${this.src.name}\n[고른 칸] ${slotLabel(s)}\n[고른 칸 지금 글]\n${s.text || '(빈칸)'}\n[문서의 칸들 (▶ 가 고른 칸)]\n${lines.join('\n')}`,
            insert: (text, key = s.key) => { const ok = this.setText(key, text); if (ok) this.select(key, true); return ok; },
            insertByLabel: (label, text) => {
                const t = this.slots.find(x => x.label === label);
                return t ? this.setText(t.key, text) : false;
            },
        };
    }
}

// AI 채팅창: 지금 앞에 있는 탭이 편집기면 그 고른 칸을 알려 줌
function syncDock() {
    const id = activeTabInfo()?.id;
    const ed = id && editors.get(id);
    setDockHelper(ed ? ed.dockHelper() : null);
}
on('tab', () => syncDock());
