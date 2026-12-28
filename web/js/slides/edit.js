// 슬라이드 직접 고치기 (PR 3, 2026-12-24): 큰 장에서 누르면 그 자리에 작은 창이 떠 고치고, 끌면 차례·단·자리가 바뀜. 고친 것 하나 = 새 판 하나라 ↶ ↷ 로 되돌림.
// 글·식은 단과 차례만 움직이고(모양이 흐트러지지 않게), 그림과 말풍선은 아무 데나 놓음. 작은 창은 밖을 누르면 저장, Esc 는 그만두기.
// 계산은 editmath.js·fit.js splitHere, 저장은 desk/slideedit.py. AI 는 부르지 않음.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { stepMove, dropSpot, changed, inside, MAX_COLS } from './editmath.js';
import { splitHere } from './fit.js';
import { isHole } from './cutmath.js';

const NEW = 'new', KEEP = 60, SLIDE = 'text/x-td-slide';
const KINDS = [['text', '글'], ['label', '작은 설명'], ['eq', '식'], ['card', '카드'], ['list', '목록'], ['table', '표'], ['fig', '그림 자리']];
export const NAME = Object.fromEntries(KINDS);
const BLANK = { text: { text: '' }, label: { text: '' }, eq: { tex: '' }, card: { head: '', text: '' }, list: { items: [] }, table: { head: ['', ''], rows: [['', ''], ['', '']] }, fig: { say: '그림' } };
const FAR = ['text', 'label', 'list', 'card'];   // 교과서 밖 장은 글만 (desk/lessonslides.py BEYOND_ITEMS)
const TEX = [['분수', '\\frac{', '}{}'], ['위 첨자', '^{', '}'], ['아래 첨자', '_{', '}'], ['√', '\\sqrt{', '}'], ['×', '\\times ', ''], ['·', '\\cdot ', ''], ['Δ', '\\Delta ', ''], ['π', '\\pi ', '']];

// 큰 장에만 더하는 모양(저장 파일·발표에는 안 들어감)
export const EDIT_CSS = `
.sheet { user-select: none; -webkit-user-select: none; }
.it, .eye, .tt { cursor: pointer; border-radius: 6px; }
.it:hover, .eye:hover, .tt:hover { outline: 3px solid rgba(43, 108, 176, .4); outline-offset: 10px; }
.it.sel, .eye.sel, .tt.sel { outline: 4px solid #2B6CB0; outline-offset: 10px; }
.it.drag { opacity: .35; }
.fig, .bub { touch-action: none; }
.fig:not(.free) { position: relative; }
.bub { cursor: move; }
.fig:not(.empty) { cursor: move; }
.ed-size { position: absolute; right: -22px; bottom: -22px; width: 44px; height: 44px; border: 5px solid #2B6CB0; border-radius: 50%; background: #FFF; cursor: nwse-resize; opacity: 0; touch-action: none; }
.fig:hover .ed-size, .fig.sel .ed-size { opacity: 1; }
@media (hover: none) { .ed-size { opacity: 1; } }
.ed-spot { position: absolute; z-index: 3; width: 64px; height: 64px; margin: -38px 0 0 -38px; border: 6px solid #2B6CB0; border-radius: 50%; background: rgba(43, 108, 176, .15); pointer-events: none; }
.ed-line { position: absolute; z-index: 3; border-radius: 4px; background: #2B6CB0; pointer-events: none; }
`;

export class Edit {
    constructor(win) {
        Object.assign(this, { win, back: [], fwd: [], stepping: false, wait: Promise.resolve(), drag: null, sel: null });
        this.undoBtn = this.barBtn('undo', '되돌리기 (Ctrl+Z)', () => this.step(this.back, this.fwd));
        this.redoBtn = this.barBtn('redo', '다시 하기 (Ctrl+Y)', () => this.step(this.fwd, this.back));
        this.foot = el('div.sl-foot',
            el('button.btn.small', { type: 'button', title: '보고 있는 장 뒤에 빈 장 넣기', onclick: () => this.addSlide() }, icon('plus'), '새 장'),
            el('button.btn.small', { type: 'button', title: '보고 있는 장 합치기·복제·지우기 (목록에서 오른쪽 단추를 눌러도 돼요)', onclick: e => this.slideMenu(e.currentTarget) }, '이 장 ⋯'));
        window.addEventListener('keydown', this.keys);
        this.buttons();
    }

    close() { window.removeEventListener('keydown', this.keys); this.letGo(); }

    barBtn(name, title, run) { return el('button.btn.small', { type: 'button', title, 'aria-label': title, onclick: run }, icon(name)); }

    // ---------------------------------------------------------------- 저장과 되돌리기
    // 앞 저장이 끝난 뒤 차례로. 고침은 번호로 적혀 있어 그 사이 판이 올라가도 됨
    save(ops, at = null) {
        this.wait = this.wait.then(guarded(async () => {
            const { win } = this;
            if (win.closed || !win.data) return;
            try {
                const id = ops[0].slide || ops[0].after, look = () => JSON.stringify(win.data?.doc.slides.find(s => s.id === id));
                const send = () => api.post(`/api/lesson-slides/${win.data.id}/edit`, { ops, rev: win.data.rev }), was = look();
                const r = await send().catch(async e => {
                    if (e.status !== 409) throw e;
                    await win.reload();          // 그사이 AI 가 장을 더했음: 고친 장이 그대로면 한 번 더 보냄. 전에는 쓴 글이 버려졌음 (12-28 점검 47)
                    if (win.closed || look() !== was) throw e;
                    return win.write(send);
                });
                if (win.closed) return;
                if (at !== null) win.at = at;
                await win.use(r.slides);
            } catch (e) {
                if (!win.closed && win.data) win.showBig();   // 미리 보던 모습을 거둠
                throw e;
            }
        }));
        return this.wait;
    }

    // 새 판이 올 때마다 window.js 가 부름(그림 넣기·추천 넣기도 되돌릴 수 있게)
    saw(was, now) {
        if (!was || !now || was.id !== now.id) { this.back = []; this.fwd = []; }
        else if (now.rev > was.rev && !this.stepping && !this.win.dresser?.mine(was.rev)) { this.back.push(was.rev); this.back = this.back.slice(-KEEP); this.fwd = []; }
        this.buttons();
    }

    buttons() { this.undoBtn.disabled = !this.back.length; this.redoBtn.disabled = !this.fwd.length; }

    step(from, to) {
        this.wait = this.wait.then(guarded(async () => {
            const { win } = this;
            if (!from.length || win.closed || !win.data) return;
            const rev = from.pop(), now = win.data.rev;
            this.stepping = true;
            try {
                await win.revert(rev, true);
                to.push(now);
            } catch (e) {
                from.length = 0;   // 오래된 판은 지워졌을 수 있음
                throw e;
            } finally {
                this.stepping = false;
                this.buttons();
            }
        }));
        return this.wait;
    }

    keys = e => {
        const { win } = this, a = document.activeElement;
        if (!(e.ctrlKey || e.metaKey) || e.altKey || !win.data || win.show || !win.pane.isConnected || (a && !a.contains(win.pane) && !win.pane.contains(a)) || a?.matches('input, textarea')) return;
        const k = e.key.toLowerCase(), redo = k === 'y' || (k === 'z' && e.shiftKey);
        if (k !== 'z' && k !== 'y') return;
        e.preventDefault();
        if (redo) this.step(this.fwd, this.back); else this.step(this.back, this.fwd);
    };

    // ---------------------------------------------------------------- 큰 장: 누르기와 끌기
    slide = () => this.win.data.doc.slides[this.win.at];
    find = id => this.slide().cols.flat().find(x => x.id === id);
    node = id => this.win.bigSheet?.querySelector(`.it[data-id="${id}"]`);

    // showBig 뒤마다: 고른 것 표시와 그림 크기 손잡이
    dress(sheet) {
        for (const n of sheet.querySelectorAll('.fig')) {
            const x = this.find(n.dataset.id), hole = !x || isHole(x, this.win.pic);
            n.classList.toggle('empty', hole);
            n.title = hole ? '눌러서 교과서 그림 잘라 넣기' : '끌어서 옮기기, 눌러서 고치기';
            if (!hole && !this.free()) n.append(el('span.ed-size', { title: '끌어서 크기 바꾸기' }));
        }
        if (this.sel?.[0] === '@') {   // 모양 의견: 항목이 아닌 그림을 누른 자리
            const [x, y] = this.sel.slice(1).split(',');
            sheet.append(el('div.ed-spot', { style: `left: ${x}px; top: ${y}px;` }));
        } else if (this.sel) (sheet.querySelector(`.it[data-id="${this.sel}"]`) || sheet.querySelector(`.${this.sel}`))?.classList.add('sel');
    }

    wire(big) {
        big.addEventListener('dragstart', e => e.preventDefault());   // 그림을 끌 때 브라우저가 파일 끌기로 가로채지 않게
        big.addEventListener('pointerdown', e => {
            if (e.button) return;
            const path = e.composedPath(), has = c => path.find(n => n.classList?.contains(c)), it = has('it');
            const what = has('ed-size') ? 'size' : has('bub') ? 'bub' : it ? 'it' : has('eye') ? 'eye' : has('tt') ? 'tt' : 'blank';
            this.letGo();
            const s = this.win.bigSheet.getBoundingClientRect(), k = this.scale();
            this.drag = { what, id: it?.dataset.id, x: e.clientX, y: e.clientY, on: false, spot: [Math.round((e.clientX - s.left) / k), Math.round((e.clientY - s.top) / k)] };
            window.addEventListener('pointermove', this.move);
            window.addEventListener('pointerup', this.up);
            window.addEventListener('pointercancel', this.letGo);
            window.addEventListener('keydown', this.esc, true);
        });
    }

    letGo = () => {
        window.removeEventListener('pointermove', this.move);
        window.removeEventListener('pointerup', this.up);
        window.removeEventListener('pointercancel', this.letGo);
        window.removeEventListener('keydown', this.esc, true);
        const was = this.drag;
        this.drag = null;
        if (was?.on && !was.done && this.win.data && !this.win.closed) this.win.showBig();
    };

    esc = e => { if (e.key === 'Escape' && this.drag?.on) { e.preventDefault(); e.stopPropagation(); this.letGo(); } };

    free = () => !!this.win.bigSheet?.querySelector('.dz');   // 디자인을 입힌 장: 자리는 디자인이 정하므로 끌어 옮기지 않음(눌러서 고치기는 됨)

    scale = () => this.win.bigSheet.getBoundingClientRect().width / 1920;
    box(n) {   // 1920×1080 값으로
        const s = this.win.bigSheet.getBoundingClientRect(), k = this.scale(), r = n.getBoundingClientRect();
        return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k };
    }

    // 그림이 실제로 보이는 자리(칸 안에 맞춰 줄어든 뒤)
    picBox(n) {
        if (n.classList.contains('free')) return this.box(n);
        const pic = n.querySelector('.pic'), img = pic.querySelector('img, svg'), b = this.box(img || pic);
        const view = img?.viewBox?.baseVal, rate = img?.naturalWidth ? img.naturalWidth / img.naturalHeight : view?.height ? view.width / view.height : 0;
        if (!rate) return b;
        const w = Math.min(b.w, b.h * rate), pad = pic.classList.contains('cut') ? 16 : 0;
        return { x: b.x + (b.w - w) / 2 - pad, y: b.y + (b.h - w / rate) / 2 - pad, w: w + pad * 2 };
    }

    move = e => {
        const d = this.drag;
        if (!d || !d.id) return;
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (!d.on) {
            if (Math.hypot(dx, dy) < 6 || this.win.crop.open || this.win.notes.look || this.free()) return;
            const x = this.find(d.id), n = this.node(d.id);
            if (!x || !n) return;
            closePopover();
            d.on = true;
            d.free = d.what === 'size' || d.what === 'bub' || (x.t === 'fig' && !n.classList.contains('empty'));
            if (d.free) d.from = d.what === 'bub' ? this.box(n.querySelector('.bub')) : this.picBox(n);
            if (d.what === 'bub') d.from.w += 2;   // 너비를 반올림하다 줄이 바뀌지 않게
        }
        const k = this.scale();
        if (d.free) {
            d.at = inside(d.what === 'size' ? { ...d.from, w: Math.min(d.from.w + dx / k, 1920 - d.from.x) } : { ...d.from, x: d.from.x + dx / k, y: d.from.y + dy / k });
            this.preview(d.id, x => (d.what === 'bub' ? { ...x, bubble: { ...x.bubble, at: d.at } } : { ...x, at: d.at }));
        } else this.aim(d, e);
    };

    // 글·식을 끄는 동안: 들어갈 자리에 파란 줄
    aim(d, e) {
        const sheet = this.win.bigSheet, s = sheet.getBoundingClientRect(), k = this.scale();
        this.node(d.id)?.classList.add('drag');
        const cols = [...sheet.querySelectorAll('.col')].map(c => {
            const b = this.box(c);
            return { l: b.x, r: b.x + b.w, t: b.y, items: [...c.querySelectorAll('.it:not(.free)')].filter(n => n.dataset.id !== d.id).map(n => { const q = this.box(n); return { id: n.dataset.id, t: q.y, b: q.y + q.h }; }) };
        });
        d.to = dropSpot(cols, [(e.clientX - s.left) / k, (e.clientY - s.top) / k]);
        const { x, y, w, h } = d.to.line, line = sheet.querySelector('.ed-line') || sheet.appendChild(el('div.ed-line'));
        Object.assign(line.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    }

    up = e => {
        const d = this.drag;
        if (!d) return;
        d.done = true;
        this.letGo();
        if (!d.on) return this.press(d, e);
        const slide = this.slide().id;
        if (d.free && d.at) this.save([{ op: 'set', slide, id: d.id, value: d.what === 'bub' ? { bubble: { ...this.find(d.id).bubble, at: d.at } } : { at: d.at } }]);
        else if (d.to) { this.win.showBig(); this.save([{ op: 'move', slide, id: d.id, col: d.to.col, before: d.to.before }]); }
    };

    press = guarded(async (d, e) => {
        const { win } = this;
        await this.wait;   // 앞에서 고친 것이 저장된 뒤의 모습에서 엶
        if (win.closed || !win.data) return;
        const x = d.id && this.find(d.id);
        if (win.notes.open) return win.notes.pick(x?.id, d.spot);   // 의견 칸이 열려 있으면 누른 것이 의견 달 곳
        if (x?.t === 'fig' && (win.crop.open || isHole(x, win.pic))) return win.fill(x.id);
        if (win.crop.open) return;
        if (x) return this.openItem(x);
        if (d.what === 'blank') this.addMenu(e); else this.openField(d.what === 'tt' ? 'title' : 'eye');
    });

    // 저장하지 않은 모습
    preview(id, change, slide = this.slide()) { this.win.showBig({ ...slide, cols: slide.cols.map(c => c.map(x => (x.id === id ? change(x) : x))) }); }

    // 작은 창 하나. keep(): 밖을 누르거나 Enter 로 닫을 때, Esc 면 그만둠
    pop(anchor, { title, body, width = 420, sel = null, keep }) {
        let drop = false;
        const esc = e => { if (e.key === 'Escape') drop = true; };   // popover 가 Esc 를 받아 닫기 전에
        window.addEventListener('keydown', esc, true);
        const { box } = openPopover(anchor, { title, width, body, onClose: () => {
            window.removeEventListener('keydown', esc, true);
            this.sel = null;
            if (this.win.closed || !this.win.data) return;
            if (drop || !keep?.()) this.win.showBig();
        } });
        this.sel = sel;
        box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.target.matches('input'))) { e.preventDefault(); closePopover(); } });
        this.win.showBig();
        const first = box.querySelector('textarea, input');
        first?.focus();
        first?.setSelectionRange?.(first.value.length, first.value.length);
        return box;
    }

    // ---------------------------------------------------------------- 항목 고치기
    // fresh: { col, before } 를 주면 아직 원고에 없는 새 항목
    openItem(x, fresh = null) {
        const slide = this.slide(), id = x.id, far = !!slide.beyond, now = structuredClone(x), steps = {};
        const base = () => {   // 지금까지 고친 모습의 장
            const cols = fresh ? slide.cols.map(c => [...c]) : slide.cols;
            if (fresh) {
                if (fresh.col >= cols.length) cols.push([]);
                const c = cols[fresh.col], i = c.findIndex(n => n.id === fresh.before);
                c.splice(i < 0 ? c.length : i, 0, now);
            }
            return { ...slide, cols: cols.map(c => c.map(n => { const m = n.id === id ? now : n; return n.id in steps ? { ...m, step: steps[n.id] } : m; })) };
        };
        const draw = () => { this.win.showBig(base()); stepText.textContent = this.stepSay(base().cols.flat().find(n => n.id === id)); };
        const ops = () => {
            const diff = changed(x, now), out = [], mine = steps[id];
            delete diff.step;
            if (fresh) out.push({ op: 'add', slide: slide.id, col: fresh.col, before: fresh.before, value: { ...Object.fromEntries(Object.entries(now).filter(([k]) => k !== 'id')), step: mine ?? now.step } });
            else if (Object.keys(diff).length || mine !== undefined) out.push({ op: 'set', slide: slide.id, id, value: { ...diff, ...(mine === undefined ? {} : { step: mine }) } });
            for (const [k, step] of Object.entries(steps)) if (k !== id) out.push({ op: 'set', slide: slide.id, id: k, value: { step } });
            return out;
        };
        const filled = () => [now.text, now.tex, now.head, now.say, ...(now.items || []), ...(now.rows || []).flat()].flat().some(t => String(t || '').trim());
        const keep = () => {
            if (fresh && !filled()) return false;   // 아무것도 안 적은 새 항목은 넣지 않음
            const list = ops();
            if (list.length) this.save(list);
            return list.length;
        };
        const act = more => { over = true; closePopover(); if (more) this.save(more); };   // 고친 것까지 함께
        let over = false;
        const shift = d => { Object.assign(steps, stepMove(base(), id, d)); draw(); };
        if (fresh) Object.assign(steps, this.freshStep(base(), id));

        const stepText = el('span'), at = slide.cols.findIndex(c => c.includes(x)), pair = () => splitHere(base(), id);
        const tool = (name, label, run, title = '') => el('button.btn.small', { type: 'button', title, onclick: run }, icon(name), label);
        const chip = (label, key) => el('button.by-kind', { type: 'button', 'aria-pressed': String(!!now[key]), onclick: e => { if (now[key]) delete now[key]; else now[key] = true; e.currentTarget.setAttribute('aria-pressed', String(!!now[key])); draw(); } }, label);
        const body = el('div.ed-form', this.fields(now, draw, far),
            el('div.ed-row', el('div.ed-step', el('button.btn.small', { type: 'button', title: '더 먼저 나오게', 'aria-label': '더 먼저 나오게', onclick: () => shift(-1) }, '−'), stepText,
                el('button.btn.small', { type: 'button', title: '더 나중에 나오게', 'aria-label': '더 나중에 나오게', onclick: () => shift(1) }, '+')),
            x.t === 'eq' ? chip('강조', 'hl') : null, x.t !== 'fig' && !far ? chip('답', 'answer') : null, ['example', 'check'].includes(slide.kind) || far || x.t === 'fig' ? null : chip('보충 표시', 'extra')),
            fresh ? null : el('div.ed-row',
                x.t === 'fig' && !isHole(x, this.win.pic) ? tool('cut', '다시 자르기', () => { closePopover(); this.wait.then(() => this.win.fill(id)); }, '교과서에서 다시 잘라 넣기') : null,
                x.cut ? tool('book', '교과서 이름', () => { closePopover(); this.wait.then(() => this.bookName(id)); }, '출처 줄에 나오는 교과서 이름 고치기') : null,
                x.at ? tool('undo', '제자리로', () => { delete now.at; closePopover(); }, '손으로 옮긴 자리와 크기를 풀기') : null,
                x.bubble?.at ? tool('undo', '말풍선 제자리로', () => { if (now.bubble) delete now.bubble.at; closePopover(); }) : null,
                at > 0 && !this.free() ? tool('chev-left', '왼쪽 단', () => act([...ops(), { op: 'move', slide: slide.id, id, col: at - 1 }])) : null,
                !this.free() && (at < slide.cols.length - 1 || (slide.cols.length < MAX_COLS && slide.cols[at].length > 1)) ? tool('chev-right', at < slide.cols.length - 1 ? '오른쪽 단' : '새 단으로', () => act([...ops(), { op: 'move', slide: slide.id, id, col: at + 1 }])) : null,
                tool('plus', '아래에 넣기', () => { closePopover(); this.wait.then(() => { const c = this.slide().cols[at] || [], i = c.findIndex(n => n.id === id); this.kindMenu(this.node(id), { col: at, before: c[i + 1]?.id || null }); }); }),
                !far && pair() ? tool('split', '여기부터 새 장', () => act([{ op: 'split', slide: slide.id, pair: pair() }]), '이 항목과 그 뒤에 나오는 것을 다음 장으로') : null,
                far ? null : tool('ai', 'AI 에게 의견', () => { const list = ops(); act(list.length ? list : null); this.wait.then(() => this.win.notes.show(id)); }, '이 항목에 의견을 달아 AI 가 고치게'),
                tool('trash', '지우기', () => { act([{ op: 'del', slide: slide.id, id }]); this.gone(`${NAME[x.t]} 하나를 지웠어요`); })));
        const anchor = () => this.node(id) || this.win.big;
        if (fresh) this.win.showBig(base());
        this.pop(anchor(), { title: fresh ? `${NAME[x.t]} 넣기` : x.t === 'fig' ? '그림' : NAME[x.t], body, sel: id, width: x.t === 'table' ? 560 : 440, keep: () => over || keep() });
        draw();
    }

    // 새 항목은 바로 위 항목 다음에 나오게
    freshStep(s, id) {
        const col = s.cols.find(c => c.some(n => n.id === id)), up = col[col.findIndex(n => n.id === id) - 1], all = s.cols.flat().filter(n => n.id !== id);
        if (!all.length) return { [id]: 0 };
        const step = up ? up.step + 1 : 0;
        return { [id]: step, ...(up ? Object.fromEntries(all.filter(n => n.step >= step).map(n => [n.id, n.step + 1])) : {}) };
    }

    stepSay = x => (x.step ? `${x.step}번 누르면 나옴` : '처음부터 보임');
    gone(text) { this.wait.then(() => { if (!this.win.closed) toast(text, 'info', 6000, { action: this.undoAct() }); }); }

    // 알림의 [되돌리기]: 그 뒤에 다른 것을 고쳤으면 엉뚱한 것이 되돌아가므로 하지 않고 알림
    undoAct(after = null) {
        const { rev } = this.win.data;
        return { label: '되돌리기', onClick: async () => {
            await this.wait;
            if (this.win.closed) return;
            if (this.win.data?.rev !== rev) { toast('그 뒤에 고친 것이 있어요. 위의 ↶ 를 누르면 하나씩 되돌아가요', 'info', 6000); return; }
            await this.step(this.back, this.fwd);
            after?.();
        } };
    }

    fields(x, draw, far) {
        const area = (label, value, set, rows = 3) => el('label.ed-field', el('span', label), el('textarea', { rows, value, spellcheck: false, oninput: e => { set(e.target.value); draw(); } }));
        const line = (label, value, set, more = {}) => el('label.ed-field', el('span', label), el('input', { type: 'text', value, ...more, oninput: e => { set(e.target.value); draw(); } }));
        const put = k => v => { if (v) x[k] = v; else delete x[k]; };
        const tip = far ? null : el('p.muted', '글 속에 식을 쓰려면 $ 두 개 사이에 적어요. 예: $F=ma$');
        if (x.t === 'text' || x.t === 'label') return [area('내용', x.text || '', put('text')), tip];
        if (x.t === 'card') return [line('카드 이름', x.head || '', put('head')), area('내용', x.text || '', put('text')), tip];
        if (x.t === 'list') return [area('한 줄에 하나씩', (x.items || []).join('\n'), v => { x.items = v.split('\n').filter(t => t.trim()); }, 5), tip];
        if (x.t === 'fig') return [line('그림 아래 설명', x.say || '', put('say')), line('교과서 그림 이름', x.ref || '', put('ref'), { placeholder: '예: 그림 1-3' })];
        if (x.t === 'table') return [this.grid(x, draw), tip];
        const tex = area('식', x.tex || '', v => { x.tex = v; }, 2), t = tex.querySelector('textarea');
        const insert = (a, b) => { const [s, e] = [t.selectionStart, t.selectionEnd]; t.setRangeText(`${a}${t.value.slice(s, e)}${b}`, s, e, 'end'); if (s === e) t.setSelectionRange(s + a.length, s + a.length); t.focus(); x.tex = t.value; draw(); };
        const pad = el('div.ed-row', TEX.map(([label, a, b]) => el('button.by-kind', { type: 'button', onclick: () => insert(a, b) }, label)));
        return [tex, pad, line('말풍선', x.bubble?.text || '', v => { if (v) x.bubble = { ...x.bubble, text: v }; else delete x.bubble; }, { placeholder: '이 줄이 왜 이렇게 되는지 (비워도 돼요)' }), line('식 번호', x.no || '', put('no'), { placeholder: '예: (1-3)' })];
    }

    // 표: 칸마다 적고, 줄·칸 더하기와 빼기
    grid(x, draw) {
        const box = el('div.ed-field'), wide = () => Math.max(x.head.length, ...x.rows.map(r => r.length), 1);
        const cell = (row, i, name) => el('input', { type: 'text', value: row[i] || '', 'aria-label': name, oninput: e => { while (row.length < i) row.push(''); row[i] = e.target.value; draw(); } });
        const btn = (label, run) => el('button.btn.small', { type: 'button', onclick: () => { run(); show(); draw(); } }, label);
        const show = () => {
            const n = wide(), rows = x.head.length ? [x.head, ...x.rows] : x.rows;
            const table = el('div.ed-grid', rows.map((r, k) => Array.from({ length: n }, (_, i) => cell(r, i, `${k + 1}줄 ${i + 1}칸`))));
            table.style.gridTemplateColumns = `repeat(${n}, minmax(60px, 1fr))`;
            clear(box, table, el('div.ed-row', btn('+ 줄', () => x.rows.push(Array(n).fill(''))), x.rows.length > 1 ? btn('− 줄', () => x.rows.pop()) : null,
                n < 12 ? btn('+ 칸', () => rows.forEach(r => { while (r.length <= n) r.push(''); })) : null, n > 1 ? btn('− 칸', () => rows.forEach(r => r.splice(n - 1))) : null));
        };
        show();
        return box;
    }

    // ---------------------------------------------------------------- 넣기
    kindMenu(anchor, where) {
        const kinds = KINDS.filter(([k]) => !this.slide().beyond || FAR.includes(k)), heads = this.slide().beyond ? [] : [['title', '제목'], ['eye', '머리줄']].filter(([k]) => !this.slide()[k]);
        this.pop(anchor, { title: '무엇을 넣을까요', width: 300, body: el('div.ed-row', kinds.map(([k, name]) => el('button.btn.small', { type: 'button', onclick: () => {
            closePopover();
            const x = { id: NEW, t: k, step: 0, ...structuredClone(BLANK[k]) };
            if (k !== 'fig') return this.openItem(x, where);
            const s = this.slide(), cols = where.col < s.cols.length ? s.cols.length : where.col + 1, one = cols === 1 && s.cols[0]?.length && cols < MAX_COLS;   // 그림은 새 단에(한 단뿐이면)
            this.save([{ op: 'add', slide: s.id, col: one ? 1 : where.col, before: one ? null : where.before, value: { t: 'fig', say: '그림', step: 0 } }]);
        } }, name)), heads.map(([k, name]) => el('button.btn.small', { type: 'button', onclick: () => { closePopover(); this.openField(k); } }, name))) });
    }

    addMenu(e) {   // 빈 곳을 누른 자리의 단과 차례
        if (this.free()) return this.kindMenu(this.win.big, { col: Math.max(0, this.slide().cols.length - 1), before: null });
        const d = { id: '' };
        this.aim(d, e);
        const spot = d.to, line = this.win.bigSheet.querySelector('.ed-line').getBoundingClientRect(), here = el('span');
        here.getBoundingClientRect = () => ({ left: e.clientX, right: e.clientX, top: Math.min(line.top, e.clientY), bottom: Math.max(line.bottom, e.clientY) });
        this.kindMenu(here, { col: spot.col, before: spot.before });
        this.aim(d, e);   // 들어갈 자리의 줄을 다시 보임
    }

    // ---------------------------------------------------------------- 장의 제목·머리줄·메모
    openField(key, anchor = null) {
        const s = this.slide(), css = { title: 'tt', eye: 'eye' }[key], name = { title: '제목', eye: '머리줄', note: '발표자 메모' }[key];
        const was = s[key] || (key === 'eye' ? s.sec : '') || '';
        let now = was;
        const on = { value: was, spellcheck: false, oninput: e => { now = e.target.value; if (css) this.win.showBig({ ...s, [key]: now }); } };
        this.pop(anchor || this.win.bigSheet.querySelector(`.${css}`) || this.win.big, { title: name, sel: css, width: key === 'note' ? 560 : 440,
            body: el('div.ed-form', el('div.ed-field', key === 'note' ? el('textarea', { rows: 8, 'aria-label': name, ...on }) : el('input', { type: 'text', 'aria-label': name, ...on }))),
            keep: () => { if (now === was) return false; this.save([{ op: 'set', slide: s.id, value: { [key]: now } }]); return true; } });
    }

    // 출처에 나오는 교과서 이름: 한 번 고치면 그 교과서의 그림 모두에 (desk/slidestore.py named)
    bookName(id) {
        const { cut } = this.find(id);
        let now = cut.name;
        this.pop(this.node(id), { title: '교과서 이름', sel: id, body: el('div.ed-form', el('div.ed-field', el('input', { type: 'text', value: now, maxLength: 80, 'aria-label': '교과서 이름', oninput: e => { now = e.target.value; } })),
            el('p.muted', '이 교과서에서 자른 그림 모두에 반영돼요')), keep: () => {
            if (!now.trim() || now.trim() === cut.name) return false;
            this.wait = this.wait.then(guarded(async () => {
                await api.put(`/api/lesson-books/${cut.book}`, { title: now });
                this.win.crop.forget();
                await this.win.reload();
                toast('교과서 이름을 고쳤어요');
            }));
            return true;
        } });
    }

    // ---------------------------------------------------------------- 장 목록
    addSlide() { this.save([{ op: 'addSlide', after: this.slide().id }], this.win.at + 1); }

    slideMenu(anchor, i = this.win.at) {
        const { slides } = this.win.data.doc, s = slides[i], id = s.id;
        const row = (name, label, ok, run) => el('button.btn', { type: 'button', disabled: !ok, onclick: () => { closePopover(); run(); } }, icon(name), label);
        openPopover(anchor, { title: `${i + 1}장`, width: 240, body: el('div.sl-pick',
            row('merge', '앞 장과 합치기', i > 0 && !s.beyond && !slides[i - 1].beyond, () => { this.save([{ op: 'merge', slide: id }], i - 1); this.gone('두 장을 합쳤어요'); }),
            row('ai', '이 장에 의견', !s.beyond, () => { this.win.go(i); this.win.notes.show(); }),
            row('plus', '뒤에 빈 장 넣기', true, () => this.save([{ op: 'addSlide', after: id }], i + 1)),
            row('copy', '복제', true, () => this.save([{ op: 'copySlide', slide: id }], i + 1)),
            s.beyond ? null : row('brush', s.design ? '디자인 다시 입히기' : '디자인 입히기', true, () => this.win.dresser.start([s])),
            s.design ? row('slides', '디자인 빼고 기본 모양으로', true, () => { this.save([{ op: 'design', slide: id, value: null }]); this.gone('디자인을 뺐어요'); }) : null,
            row('trash', '이 장 지우기', slides.length > 1, () => { this.save([{ op: 'delSlide', slide: id }], Math.max(0, this.win.at - (i < this.win.at ? 1 : 0))); this.gone(`${i + 1}장을 지웠어요`); })) });
    }

    // 목록의 장 하나: 끌면 차례가 바뀌고, 오른쪽 단추는 장 메뉴
    thumb(n, id) {
        const at = () => this.win.data.doc.slides.findIndex(s => s.id === id);
        n.draggable = true;
        n.addEventListener('dragstart', e => { e.dataTransfer.setData(SLIDE, id); e.dataTransfer.effectAllowed = 'move'; });
        n.addEventListener('dragend', () => this.win.far.line?.remove());
        n.addEventListener('contextmenu', e => { e.preventDefault(); this.slideMenu(n, at()); });
    }

    // 목록에 놓았을 때(beyond.js dropOn 이 부름)
    takes = { [SLIDE]: (id, to) => {
        const { slides } = this.win.data.doc, from = slides.findIndex(s => s.id === id);
        if (from < 0 || to === from || to === from + 1) return null;
        return this.save([{ op: 'moveSlide', slide: id, before: slides[to]?.id || null }], to > from ? to - 1 : to);
    } };
}
