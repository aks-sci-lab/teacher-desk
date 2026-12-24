// 교과서 그림 잘라 넣기 칸 (차시 슬라이드 PR 2d, 2026-12-24): 빈 그림 자리를 누르면 그 교과서 쪽이 오른쪽에서 밀려 나오고, 그림 둘레를 끌면 가운데 장의 그 자리에 바로 보임.
// [넣기](Enter) 하면 다음 빈 자리로. 자른 그림은 이 PC 의 data/lesson-slides/ 에만. 가린 문제(make.js)는 여기서도, 자른 그림에서도 하얗게 덮임. AI 는 부르지 않음.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, loadingState, errorState } from '../ui.js';
import { openPdf, pageCanvas, pageRegion, pageItems } from '../pdfscan.js';
import { openBook } from './book.js';
import { boxOf, captionAt, isHole, letterSize, pageFor, pull, shave, tinted, trim, twins, whiteOut } from './cutmath.js';
import { halveFig } from './editmath.js';

const LONG = 1600, SEEN = 1500, SMALL = 24;   // 자른 그림·보이는 쪽의 긴 변(px), 이보다 작게 보이는 글자는 알림
const NEW = '\0new';                          // 아직 저장하지 않은 그림의 이름

export class Crop {
    constructor(win) {
        Object.assign(this, { win, step: win.step, open: false, id: null, doc: null, book: null, box: el('aside.sl-far.sl-crop', { hidden: true, 'aria-label': '교과서 그림 잘라 넣기' }) });
    }

    close() { this.closed = true; this.doc?.destroy(); this.doc = null; }

    figs = () => (this.win.data?.doc.slides || []).flatMap((s, i) => s.cols.flat().filter(x => x.t === 'fig').map(x => ({ x, i })));
    holes = () => this.figs().filter(f => isHole(f.x, this.win.pic));
    fig = () => this.figs().find(f => f.x.id === this.id);

    shut = () => {
        if (!this.open) return;
        this.open = false;
        this.id = this.cut = null;
        this.box.hidden = true;
        this.win.go(this.win.at);
    };

    // 자리 하나를 채우러: 번호가 없으면 보던 장부터 첫 빈 자리
    async at(id = null) {
        const next = this.holes(), to = id || (next.find(f => f.i >= this.win.at) || next[0])?.x.id;
        if (!to) return this.shut();
        const was = this.page, cut = this.cut;
        this.id = to;
        this.cut = null;
        this.open = true;
        this.box.hidden = false;
        const f = this.fig();
        if (f.i !== this.win.at) this.win.go(f.i); else this.mark();
        if (!this.book && !await this.load()) return;
        if (this.id !== to || !this.open) return;
        this.page = pageFor(f.x, this.pages, this.nos);
        await this.paint();
        const old = f.x.cut?.book === this.book && f.x.cut.p === this.page && f.x.cut.box;
        if (this.id !== to || this.closed) return;
        if (old) await this.take(old, false);
        else if (cut && was === this.page) await this.take(cut.box, false);   // 자른 것을 넣지 않고 다른 자리를 누름 → 그 자리에 보임
    }

    async load() {
        clear(this.box, this.head(), loadingState('교과서를 펼치는 중…'));
        try {
            const d = await api.get(`/api/slide-draft?step=${this.step.id}`);
            if (!d.book) {
                clear(this.box, this.head(), el('button.sl-drop', { type: 'button', onclick: this.pick }, icon('book'),
                    el('b', d.lost ? '같은 교과서 PDF 를 여기 놓으세요' : '이 차시에 쓴 교과서 쪽을 골라 주세요'),
                    el('span', d.lost ? '전에 고른 교과서가 이 PC 에 없어요. 놓으면 고른 쪽이 이어져요' : '고른 쪽에서 그림을 잘라 넣어요')));
                return false;
            }
            const [{ book }, file] = await Promise.all([api.get(`/api/lesson-books/${d.book}`), api.get(`/api/lesson-books/${d.book}/file`)]);
            const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
            if (this.closed) { doc.destroy(); return false; }
            this.doc?.destroy();
            Object.assign(this, { doc, book: d.book, title: book.title, nos: book.nos, covers: d.covers, pages: d.units.flatMap(u => u.pages).sort((a, b) => a - b), texts: new Map() });
            return true;
        } catch (e) {
            if (!this.closed) clear(this.box, this.head(), errorState(e.message || String(e), () => this.at(this.id)));
            return false;
        }
    }

    pick = () => openBook(this.step, { onClose: () => { if (!this.closed) { this.forget(); this.win.showPick(); if (this.open) this.at(this.id); } } });
    forget() { this.book = null; }   // 고른 쪽이나 가린 문제가 바뀌었을 수 있음 → 다음에 새로 읽음

    head() {
        const f = this.fig(), all = this.holes(), n = all.findIndex(h => h.x.id === this.id);
        return el('div.by-head', el('b', f?.x.ref || '그림'), all.length ? el('span.muted', n < 0 ? '다시 자르기' : `${n + 1}/${all.length}`) : null, el('span.spacer'),
            f && halveFig(this.win.data.doc.slides[f.i], f.x.id) ? el('button.btn.small', { type: 'button', title: '(가)와 (나)가 나란한 그림을 자리 둘로 나눠 크게 넣기', onclick: () => this.halve() }, icon('split'), '(가)·(나) 나누기') : null,
            el('button.btn.small', { type: 'button', title: '이 칸 닫기', 'aria-label': '이 칸 닫기', onclick: this.shut }, icon('x')));
    }

    async paint() {
        const p = this.page, i = this.pages.indexOf(p), side = (n, label) => el('button.btn.small', { type: 'button', disabled: !this.pages[i + n], onclick: () => { this.page = this.pages[i + n]; this.cut = null; this.preview(); this.paint(); } }, label);
        this.face = el('div.cr-face');
        this.layer = el('div.cr-layer');
        this.say = el('p.cr-say', '그림 둘레를 끌어 주세요. 둘레의 흰 자리와 본문 줄은 앱이 다듬어요');
        this.go = el('button.btn.primary', { type: 'button', disabled: true, onclick: guarded(() => this.put()) }, '넣기');
        this.paper = el('div.cr-paper', el('div.mk-paper', this.face, this.layer));
        clear(this.box, this.head(),
            el('div.by-row', side(-1, '◂ 앞 쪽'), el('span', this.nos[p - 1] ? `${this.nos[p - 1]}쪽` : `PDF ${p}`), side(1, '뒤 쪽 ▸'), el('span.spacer'),
                el('button.btn.small', { type: 'button', title: '이 차시에 쓸 교과서 쪽 고르기', onclick: this.pick }, icon('book'), '쪽 고르기')),
            this.paper, el('div.cr-foot', this.say, this.go));
        this.drags();
        try {
            const [canvas, text] = await Promise.all([pageCanvas(this.doc, p, SEEN), this.texts.get(p) || pageItems(this.doc, p).catch(() => null)]);
            if (this.closed || this.page !== p) return;
            this.texts.set(p, text);
            clear(this.face, whiteOut(canvas, this.hidden(p)));
            const c = text && captionAt(text.items, this.fig()?.x.ref);
            if (c) {
                const n = el('div.cr-mark');
                this.place(n, [c[0] / text.width, c[1] / text.height, c[2] / text.width, c[3] / text.height]);
                this.layer.prepend(n);
                this.paper.scrollTop = n.offsetTop - this.paper.clientHeight * 0.7;   // 그림은 이름표 위에 있음
            }
        } catch (e) {
            clear(this.face, el('p.muted', '이 쪽은 그림을 못 그렸어요'));
        }
    }

    hidden = p => this.covers.filter(c => c.page === p).map(c => c.box);
    place(n, [l, t, r, b]) { const pct = v => `${v * 100}%`; Object.assign(n.style, { left: pct(l), top: pct(t), width: pct(r - l), height: pct(b - t) }); }

    // ---------------------------------------------------------------- 끌기: 빈 곳은 새 네모, 모서리는 고치기
    drags() {
        const { layer } = this;
        let drag = null;
        const at = e => {
            const r = layer.getBoundingClientRect(), k = v => Math.min(1, Math.max(0, v));
            return [k((e.clientX - r.left) / r.width), k((e.clientY - r.top) / r.height)];
        };
        layer.addEventListener('pointerdown', e => {
            if (e.button) return;
            const corner = e.target.dataset?.corner;
            e.preventDefault();
            layer.setPointerCapture(e.pointerId);
            drag = { corner, from: at(e), box: corner ? this.cut.box : null };
            if (!corner) this.frame(null);
        });
        layer.addEventListener('pointermove', e => {
            if (!drag) return;
            drag.box = drag.corner ? pull(drag.box, drag.corner, at(e)) : boxOf(drag.from, at(e));
            this.frame(drag.box);
        });
        layer.addEventListener('pointercancel', () => { drag = null; this.frame(this.cut?.box); });
        layer.addEventListener('pointerup', guarded(async () => {
            const d = drag;
            drag = null;
            if (!d) return;
            if (d.box) await this.take(d.box, !d.corner); else this.frame(this.cut?.box);
        }));
    }

    frame(box) {
        this.layer.querySelector('.cr-box')?.remove();
        if (!box) return;
        const n = el('div.cr-box', ['lt', 'rt', 'lb', 'rb'].map(c => el(`i.${c}`, { dataset: { corner: c } })));
        this.place(n, box);
        this.layer.append(n);
    }

    // 끈 자리를 크게 그려 가운데 장에 보임(아직 저장 전)
    async take(box, tidy) {
        const p = this.page, id = this.id, turn = this.turn = (this.turn || 0) + 1, cover = this.hidden(p);
        if (tidy && this.texts.get(p)) box = shave(box, this.texts.get(p));
        this.frame(box);
        const draw = async b => whiteOut(await pageRegion(this.doc, p, b, LONG), cover, b);
        let canvas = await draw(box), color = false;
        if (tidy) {
            const px = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height), less = trim(box, px);
            color = tinted(px);
            if (less !== box) { box = less; canvas = await draw(box); }
        }
        const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.88)), data = canvas.toDataURL('image/jpeg', 0.88);
        if (this.closed || !this.open || turn !== this.turn || this.page !== p || this.id !== id) return;
        this.cut = { box, blob, data };
        this.frame(box);
        this.preview();
        this.go.disabled = false;
        this.go.focus({ preventScroll: true });
        const px = this.letters();
        clear(this.say, px && px < SMALL ? `그림 속 글자가 작아요(약 ${px}px). (가)와 (나)가 나란하면 위의 [(가)·(나) 나누기]를 눌러 따로 넣으면 커져요. 발표 때는 [크게]로 볼 수 있어요` : color ? '바탕에 색이 있는 쪽이라 둘레를 다듬지 못했어요. 옆 글이 걸렸으면 모서리를 끌어 맞춰 주세요' : '모서리를 끌어 고칠 수 있어요. Enter 를 눌러도 들어가요');
    }

    letters() {
        const pic = this.win.bigSheet.querySelector(`[data-id="${this.id}"] .pic`), text = this.texts.get(this.page), img = pic?.querySelector('img');
        if (!img || !text) return 0;
        const k = this.win.bigSheet.getBoundingClientRect().width / 1920, r = img.getBoundingClientRect(), [l, t, x, b] = this.cut.box;
        return letterSize(text, this.cut.box, Math.min(r.width, r.height * ((x - l) * text.width) / ((b - t) * text.height)) / k);
    }

    // 가운데 장의 그 자리에 자른 그림을 얹음
    preview() {
        const f = this.fig();
        if (!f || f.i !== this.win.at) return;
        const s = this.win.data.doc.slides[f.i], swap = x => (x.id === this.id ? { ...x, src: `img:${NEW}`, cut: this.cutInfo(), page: this.nos[this.page - 1] } : x);
        this.win.showBig(this.cut ? { ...s, cols: s.cols.map(c => c.map(swap)) } : s, name => (name === NEW ? { data: this.cut.data } : this.win.pic(name)));
        this.mark();
    }

    cutInfo = () => ({ book: this.book, name: this.title, p: this.page, box: this.cut.box });

    // 채울 자리에 파란 테두리
    mark() {
        for (const n of this.win.bigSheet.querySelectorAll('.fig')) n.style.outline = n.dataset.id === this.id ? '6px solid #2B6CB0' : '';
    }

    async halve() {
        const f = this.fig();
        await this.win.edit.save(halveFig(this.win.data.doc.slides[f.i], f.x.id));
        if (this.closed || !this.open || this.id !== f.x.id) return;
        this.cut = null;
        await this.at(f.x.id);
        clear(this.say, '(가) 둘레만 끌어 주세요. 넣으면 (나) 차례예요');
    }

    put = () => this.win.busy(async () => {
        await this.win.edit.wait;
        const { win, cut } = this, f = this.fig();
        if (!f || !cut) return;
        const also = twins(this.figs().map(x => x.x), f.x, win.pic).map(x => x.id), before = win.data.rev;
        const r = await win.write(async () => api.postBytes('/api/lesson-slides/image', { id: win.data.id, item: f.x.id, rev: before, cut: this.cutInfo(), page: this.nos[this.page - 1] ?? null, also },
            new Uint8Array(await cut.blob.arrayBuffer())));
        this.cut = null;
        await win.use(r.slides);
        const left = this.holes();
        toast([also.length ? `같은 그림 자리 ${also.length + 1}곳에 넣었어요` : '그림을 넣었어요', left.length ? `남은 자리 ${left.length}곳` : '빈 그림 자리를 모두 채웠어요'].join('. '), 'info', 5000,
            { action: win.edit.undoAct(() => { if (this.open) this.at(f.x.id); }) });
        const next = left.find(h => h.i >= f.i) || left[0];
        if (next) await this.at(next.x.id); else this.shut();
    });

    // 창이 원고를 새로 그린 뒤
    redraw() {
        if (!this.open) return;
        if (!this.fig()) return this.shut();
        this.box.querySelector('.by-head')?.replaceWith(this.head());   // 이름이나 남은 자리가 바뀌었을 수 있음
        this.mark();
    }
}
