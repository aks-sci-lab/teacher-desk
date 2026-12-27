// 교과서 쪽 고르기 창 (차시 슬라이드 PR 2a, 2026-12-24): 왼쪽 소단원 목록 · 오른쪽 쪽 그림(누르거나 끌어서 고르기).
// 고르면 바로 저장. 돋보기로 크게 보며 책에 찍힌 쪽 번호도 맞춤. 사본과 글 읽기는 desk/bookread.py, 쪽 그림은 이 화면의 pdf.js 가 그림.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, askConfirm, loadingState, errorState, modal } from '../ui.js';
import { openPopup } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';
import { openPdf, pageCanvas } from '../pdfscan.js';
import { pageList, pageName, sectionOn, startPage, withRange } from './pages.js';

const KEEP = 120;         // 그려 둔 작은 그림 수(넘으면 오래된 것부터 지움)
const SIDE = 400;         // 작은 그림 긴 변(px)
const MAX_BOOK = 200 * 1024 * 1024;
const sizeText = n => `${Math.max(1, Math.round(n / 1024 / 1024))}MB`;

export const isPdf = f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

// 차시가 고른 쪽 한 줄 ('24~27쪽'). 안 골랐으면 ''
export async function pickLine(step) {
    const { pick, books } = await api.get(`/api/lesson-books?step=${step}`);
    if (!pick) return '';
    if (!books.some(b => b.id === pick.book)) return `${pick.pages.length}쪽 (이 PC 에 책 없음)`;
    return pageList(pick.pages, (await api.get(`/api/lesson-books/${pick.book}`)).book.nos);
}

// file: 끌어 놓은 PDF. 있으면 넣고 바로 보임
export function openBook(step, { file = null, onClose = null } = {}) {
    let w = null;
    openPopup({
        id: `lesson-book-${step.id}`, size: 'big', title: `${step.no}차시에 쓸 교과서 쪽`,
        render(pane) { w = new BookWin(pane, step); if (file) w.add(file); else w.load(); },
        async onClose() { await w?.close(); onClose?.(); },
    });
}

class BookWin {
    constructor(pane, step) {
        Object.assign(this, { pane, step, books: [], last: null, book: null, doc: null, picked: [], saving: Promise.resolve(), closed: false, turn: 0 });
        pane.classList.add('bk');
        this.fileIn = el('input', { type: 'file', accept: '.pdf', hidden: true, 'data-autosave': '',
            onchange: () => { const f = this.fileIn.files[0]; this.fileIn.value = ''; if (f) this.add(f); } });
        pane.addEventListener('dragover', e => {
            if (!e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            pane.classList.add('sl-over');
        });
        pane.addEventListener('dragleave', e => { if (!pane.contains(e.relatedTarget)) pane.classList.remove('sl-over'); });
        pane.addEventListener('drop', e => {
            if (!e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            e.stopPropagation();
            pane.classList.remove('sl-over');
            if (e.dataTransfer.files[0]) this.add(e.dataTransfer.files[0]);
        });
        this.up = () => { this.drag = null; };
        window.addEventListener('pointerup', this.up);
        window.addEventListener('pointercancel', this.up);
    }

    async close() {
        this.closed = true;
        window.removeEventListener('pointerup', this.up);
        window.removeEventListener('pointercancel', this.up);
        closePopover();
        this.drop();
        await this.flush();
    }

    // 펼친 책을 놓아줌(다른 책으로 바꾸기·닫기)
    drop() {
        this.turn++;
        clearTimeout(this.poll);
        this.eye?.disconnect();
        this.doc?.destroy();
        this.doc = null;
    }

    load = async () => {
        clear(this.pane, loadingState('교과서를 찾는 중…'));
        try {
            const r = await api.get(`/api/lesson-books?step=${this.step.id}`);
            if (this.closed) return;
            Object.assign(this, { books: r.books, last: r.last, pick: r.pick, picked: r.pick?.pages || [] });
            const id = [r.pick?.book, r.last?.book].find(b => b && r.books.some(x => x.id === b));
            if (id) await this.open(id); else this.renderEmpty();
        } catch (e) {
            if (!this.closed) clear(this.pane, errorState(e.message || String(e), this.load));
        }
    };

    add = guarded(async f => {
        if (!isPdf(f)) throw new Error('교과서는 PDF 파일로 놓아 주세요');
        if (f.size > MAX_BOOK) throw new Error(`교과서 PDF 는 ${sizeText(MAX_BOOK)}까지 넣을 수 있어요`);
        await this.flush();
        this.drop();
        clear(this.pane, loadingState('교과서를 넣는 중…'));
        try {
            const { book } = await api.postBytes('/api/lesson-books/add', { name: f.name }, new Uint8Array(await f.arrayBuffer()));
            const r = await api.get(`/api/lesson-books?step=${this.step.id}`);
            Object.assign(this, { books: r.books, last: r.last, pick: r.pick });
            if (!this.closed) await this.open(book.id);
        } catch (e) {
            if (!this.closed) await this.load();
            throw e;
        }
    });

    renderEmpty() {
        this.book = null;
        const lost = this.pick && !this.books.some(b => b.id === this.pick.book);
        clear(this.pane, this.fileIn, el('div.sl-empty',
            lost ? el('div.sl-warn', '이 차시에 고른 교과서가 이 PC 에 없어요. 같은 PDF 를 놓으면 고른 쪽이 그대로 이어져요') : null,
            el('div.sl-drop', { role: 'button', tabIndex: 0, onclick: () => this.fileIn.click(), onkeydown: e => { if (e.key === 'Enter') this.fileIn.click(); } },
                icon('book'), el('b', '교과서 PDF 를 여기 놓으세요'), el('span', '눌러서 파일을 골라도 돼요. 사본은 이 PC 에만 두고 백업·드라이브에는 넣지 않아요')),
            this.books.length ? el('div.bk-shelf', { dataset: { log: '교과서 펼치기' } }, this.books.map(b => el('button.btn', { type: 'button', onclick: () => this.open(b.id) }, icon('book'), b.title))) : null));
    }

    // ---------------------------------------------------------------- 책 펼치기
    async open(id) {
        this.drop();
        const turn = this.turn;
        clear(this.pane, loadingState('교과서를 펼치는 중…'));
        try {
            const [{ book }, file] = await Promise.all([api.get(`/api/lesson-books/${id}`), api.get(`/api/lesson-books/${id}/file`)]);
            const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
            if (this.closed || turn !== this.turn) return void doc.destroy();
            this.doc = doc;
            this.book = book;
            this.picked = this.pick?.book === id ? this.pick.pages : [];
            this.render();
        } catch (e) {
            if (!this.closed && turn === this.turn) clear(this.pane, errorState(e.message || String(e), this.load));
        }
    }

    render() {
        const b = this.book;
        this.state = el('span.bk-state');
        this.sum = el('span.bk-sum');
        this.none = el('button.btn.small', { type: 'button', onclick: () => this.choose([]) }, '모두 풀기');
        this.side = el('div.bk-side', { dataset: { log: '소단원' } });
        this.cells = Array.from({ length: b.pages }, (_, i) => this.cell(i + 1));
        this.grid = el('div.bk-grid', { dataset: { log: '교과서 쪽' }, onpointerdown: this.press, onpointerover: this.over }, this.cells.map(c => c.box));
        clear(this.pane, this.fileIn,
            el('div.sl-bar',
                el('button.btn.small', { type: 'button', title: '다른 교과서 고르기·이름 바꾸기·지우기', dataset: { log: '교과서 바꾸기' }, onclick: e => this.shelfPop(e.currentTarget) }, icon('book'), this.name = el('span', b.title), ' ▾'),
                this.state, el('span.spacer'), this.sum, this.none),
            el('div.sl-body', this.side, this.grid));
        this.queue = [];
        this.drawn = [];
        this.eye = new IntersectionObserver(seen => {
            for (const x of seen) {
                const p = Number(x.target.dataset.p);
                this.queue = this.queue.filter(q => q !== p);
                if (x.isIntersecting && !this.cells[p - 1].pic.firstChild) this.queue.push(p);
            }
            this.paint();
        }, { root: this.grid, rootMargin: '300px' });
        this.cells.forEach(c => this.eye.observe(c.box));
        this.names();
        this.marks();
        const at = startPage({ picked: this.picked, title: this.step.title, sections: b.sections, after: this.last?.book === b.id ? this.last.page : 0, total: b.pages });
        this.show(at);
        this.waitRead();
    }

    cell(p) {
        const pic = el('span.bk-pic'), no = el('span.bk-no');
        const btn = el('button.bk-page', { type: 'button', 'aria-pressed': 'false', onkeydown: e => {
            if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.choose(withRange(this.picked, p, p, !this.picked.includes(p))); }
        } }, pic, no);
        const box = el('div.bk-cell', { dataset: { p } }, btn,
            el('button.bk-zoom', { type: 'button', title: '크게 보기', 'aria-label': '크게 보기', onclick: () => this.zoom(p) }, icon('search')));
        return { box, btn, pic, no };
    }

    // 보이는 쪽부터 한 장씩 그림
    async paint() {
        if (this.painting) return;
        this.painting = true;
        const { turn, doc } = this;
        try {
            while (this.queue.length && turn === this.turn) {
                const p = this.queue.shift(), { pic } = this.cells[p - 1];
                const canvas = await pageCanvas(doc, p, SIDE).catch(() => el('span.bk-bad', '그림을 못 그렸어요'));
                if (turn !== this.turn) break;
                clear(pic, canvas);
                this.drawn.push(p);
                if (this.drawn.length > KEEP) clear(this.cells[this.drawn.shift() - 1].pic);
            }
        } finally {
            this.painting = false;
        }
        if (this.queue?.length && this.doc) this.paint();   // 그리는 동안 책을 바꿨으면 새 책 것을 이어서
    }

    // 찍힌 번호와 소단원(읽는 동안 새로 알게 되면 다시)
    names() {
        const b = this.book, blank = new Set(b.blank);
        this.cells.forEach((c, i) => {
            const name = pageName(i + 1, b.nos);
            c.no.textContent = b.nos[i] ? name : `(${name})`;
            c.btn.title = blank.has(i + 1) ? '글자가 없는 쪽이라 그림으로만 써요' : '';
            c.btn.setAttribute('aria-label', b.nos[i] ? `${name}쪽` : name);
        });
        const heads = [];
        let unit = null, sub = null;
        for (const s of b.sections) {
            if (s.unit !== unit || s.sub !== sub) {
                if (s.unit !== unit && s.unit) heads.push(el('div.bk-unit', s.unit));
                if (s.sub) heads.push(el('div.bk-sub', s.sub));
                ({ unit, sub } = s);
            }
            const all = el('button.bk-all', { type: 'button', role: 'checkbox', 'aria-label': `${s.title} 모두 고르기`, title: '이 소단원을 모두 고르기',
                onclick: () => this.choose(withRange(this.picked, s.first, s.last, sectionOn(s, this.picked) !== 'all')) });
            heads.push(el('div.bk-sec', { dataset: { first: s.first } }, all,
                el('button.bk-go', { type: 'button', title: '이 쪽으로 가기', onclick: () => this.show(s.first) }, el('span', s.title), el('span.muted', pageName(s.first, b.nos)))));
        }
        this.secs = heads.filter(h => h.classList.contains('bk-sec'));
        clear(this.side, heads.length ? heads : el('p.muted', b.read < Math.min(40, b.pages) ? '차례를 찾는 중…' : '차례를 찾지 못했어요. 오른쪽에서 쪽을 바로 고르세요'));
    }

    // 고른 표시
    marks() {
        const b = this.book, on = new Set(this.picked);
        this.cells.forEach((c, i) => c.btn.setAttribute('aria-pressed', String(on.has(i + 1))));
        this.secs.forEach((h, i) => h.firstChild.setAttribute('aria-checked', { all: 'true', some: 'mixed', none: 'false' }[sectionOn(b.sections[i], this.picked)]));
        clear(this.sum, this.picked.length ? ['고른 쪽 ', el('b', pageList(this.picked, b.nos)), ` (${this.picked.length}장)`] : '쪽을 누르거나 끌어서 고르세요');
        this.none.hidden = !this.picked.length;
    }

    show(p) { this.cells[p - 1].box.scrollIntoView({ block: 'start' }); }

    // 글 읽는 동안 1.5초마다 새로 물음. 창을 닫아도 서버는 계속 읽음
    waitRead() {
        const b = this.book, left = b.read < b.pages;
        this.state.textContent = left ? `글 읽는 중 ${b.read}/${b.pages}쪽` : b.blank.length > b.pages / 2 ? '글자가 없는 스캔본이라 쪽 그림으로 써요' : '';
        this.state.title = left ? '읽는 동안에도 쪽을 고를 수 있어요. 창을 닫아도 계속 읽어요' : '';
        if (!left) return;
        const turn = this.turn;
        this.poll = setTimeout(async () => {
            const r = await api.get(`/api/lesson-books/${b.id}`).catch(() => null);
            if (this.closed || turn !== this.turn) return;
            if (r) this.update(r.book); else this.waitRead();
        }, 1500);
    }

    update(book) {
        const same = JSON.stringify([book.nos, book.sections, book.blank]) === JSON.stringify([this.book.nos, this.book.sections, this.book.blank]);
        this.book = book;
        this.name.textContent = book.title;
        if (!same) { this.names(); this.marks(); }
        clearTimeout(this.poll);
        this.waitRead();
    }

    // ---------------------------------------------------------------- 고르기
    press = e => {
        const btn = e.target.closest('.bk-page');
        if (!btn || e.button) return;
        const p = Number(btn.parentNode.dataset.p);
        btn.releasePointerCapture?.(e.pointerId);   // 손가락으로 끌 때도 다른 쪽이 pointerover 를 받게
        this.drag = { from: p, base: this.picked, on: !this.picked.includes(p) };
        this.choose(withRange(this.picked, p, p, this.drag.on));
    };

    over = e => {
        const box = this.drag && e.target.closest('.bk-cell');
        if (box) this.choose(withRange(this.drag.base, this.drag.from, Number(box.dataset.p), this.drag.on));
    };

    choose(pages) {
        if (pages.join() === this.picked.join()) return;
        this.picked = pages;
        this.marks();
        this.unsaved = { step: this.step.id, book: this.book.id, pages };
        clearTimeout(this.wait);
        this.wait = setTimeout(() => this.flush(), 400);
    }

    // 고른 쪽을 차례대로 저장. 안 되면 저장된 것으로 되돌림
    flush() {
        clearTimeout(this.wait);
        const body = this.unsaved;
        this.unsaved = null;
        if (body) {
            this.saving = this.saving.then(async () => {
                try {
                    await api.put('/api/lesson-books/pick', body);
                    this.pick = body.pages.length ? { book: body.book, pages: body.pages } : null;
                } catch (e) {
                    toast(e.message || String(e), 'error', 6000);
                    if (this.closed || this.unsaved || this.book?.id !== body.book) return;
                    this.picked = this.pick?.book === body.book ? this.pick.pages : [];
                    this.marks();
                }
            });
        }
        return this.saving;
    }

    // ---------------------------------------------------------------- 크게 보기·쪽 번호 맞추기
    zoom(p) {
        const pic = el('div.bk-big');
        const no = el('input', { type: 'number', min: 1, max: 9999, 'aria-label': '이 쪽에 찍힌 번호', 'data-autosave': '',
            onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); fix(); } } });
        const pick = el('button.btn.primary', { type: 'button', onclick: () => { this.choose(withRange(this.picked, p, p, !this.picked.includes(p))); label(); } });
        const label = () => { pick.textContent = this.picked.includes(p) ? '고른 것 풀기' : '이 쪽 고르기'; };
        const fix = guarded(async () => {
            const n = Number(no.value);
            if (!Number.isInteger(n) || n < 1) throw new Error('이 쪽에 찍힌 번호를 숫자로 적어 주세요');
            this.update((await api.put(`/api/lesson-books/${this.book.id}`, { page: p, no: n })).book);
            m.box.querySelector('.modal-head h2').textContent = title();
            toast('쪽 번호를 맞췄어요. 앞뒤 쪽 번호도 봐 주세요');
        });
        const title = () => (this.book.nos[p - 1] ? `${this.book.nos[p - 1]}쪽` : `PDF ${p}번째 장 (찍힌 번호 모름)`);
        const go = d => { if (p + d >= 1 && p + d <= this.book.pages) { p += d; draw(); } };
        const draw = async () => {
            const at = p, { doc } = this;
            m.box.querySelector('.modal-head h2').textContent = title();
            no.value = this.book.nos[p - 1] || '';
            label();
            const canvas = await pageCanvas(doc, at).catch(() => el('p.muted', '이 쪽은 그림을 못 그렸어요'));
            if (at === p) clear(pic, canvas);
        };
        const m = modal({ title: title(), size: 'big', body: pic, foot: [
            el('label.bk-fix', '이 쪽에 찍힌 번호', no), el('button.btn', { type: 'button', onclick: fix }, '번호 맞추기'), el('span.spacer'),
            el('button.btn', { type: 'button', 'aria-label': '앞 쪽', onclick: () => go(-1) }, icon('chev-left')),
            el('button.btn', { type: 'button', 'aria-label': '다음 쪽', onclick: () => go(1) }, icon('chev-right')), pick] });
        draw();
    }

    // ---------------------------------------------------------------- 교과서 바꾸기
    shelfPop(anchor) {
        const rows = this.books.map(b => {
            const here = b.id === this.book.id;
            return el('div.sl-rev', el('b', b.title), el('span', `${b.pages}쪽 · ${sizeText(b.bytes)}`),
                here ? el('button.btn.small', { type: 'button', onclick: () => this.rename(anchor) }, '이름 바꾸기')
                    : el('button.btn.small', { type: 'button', onclick: guarded(async () => { closePopover(); await this.flush(); await this.open(b.id); }) }, '펼치기'),
                el('button.btn.small', { type: 'button', onclick: guarded(() => this.remove(b)) }, '지우기'));
        });
        openPopover(anchor, { title: '교과서', width: 520, body: el('div', el('div.sl-revs', rows),
            el('button.btn.small', { type: 'button', onclick: () => { closePopover(); this.fileIn.click(); } }, icon('plus'), '다른 교과서 PDF 넣기')) });
    }

    rename(anchor) {
        const name = el('input', { value: this.book.title, maxLength: 80, 'aria-label': '교과서 이름' });
        const save = guarded(async () => {
            const { book } = await api.put(`/api/lesson-books/${this.book.id}`, { title: name.value });
            this.books.find(b => b.id === book.id).title = book.title;
            closePopover();
            this.update(book);
        });
        name.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) save(); });
        openPopover(anchor, { title: '교과서 이름', body: el('div.bk-rename', name, el('button.btn.small.primary', { type: 'button', onclick: save }, '저장')) });
    }

    async remove(b) {
        closePopover();
        if (!await removeBook(b)) return;
        if (b.id === this.book?.id) { this.unsaved = null; this.drop(); }
        await this.load();
    }
}

// 사본 지우기(설정 → 내 자료와 백업 에서도 씀)
export async function removeBook(b) {
    if (!await askConfirm({ title: '교과서 사본을 지울까요?', message: `'${b.title}' 사본(${sizeText(b.bytes)})과 뽑아 둔 글을 이 PC 에서 지워요. 만든 슬라이드와 원본 파일은 그대로예요.`, ok: '지우기', danger: true })) return false;
    await api.del(`/api/lesson-books/${b.id}`);
    toast('교과서 사본을 지웠어요');
    return true;
}
