// AI 원고 창 (차시 슬라이드 PR 2b, 2026-12-24): 고른 교과서 쪽을 소단원마다 한 줄로 보이고 [자세히][그대로][빼기] 를 고른 뒤 [원고 쓰기].
// 쪽 그림을 누르면 크게 떠서, 보내지 않을 문제(수행평가에 낼 것)를 끌어서 하얗게 가림. 그림은 여기서 그려 보내고, 쓰기는 서버(desk/slidedraft.py)가 뒤에서 함.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, loadingState, errorState, modal } from '../ui.js';
import { openPopup, findPopup } from '../shell.js';
import { openPdf, pageCanvas, pageItems } from '../pdfscan.js';
import { settingsBtn } from '../gosettings.js';
import { openBook } from './book.js';
import { linkRow, linkOf } from './link.js';
import { textOutside } from './fit.js';
import { whiteOut } from './cutmath.js';

const LEVELS = [['more', '자세히', '유도와 예제를 줄이지 않고, 탐구와 자료 그림까지'], ['same', '그대로', '교과서 분량만큼'], ['skip', '빼기', '이 소단원은 원고에 넣지 않아요']];
const SIDE = 360, SEND = 1800;   // 작은 그림·보낼 그림의 긴 변(px)

// onStart: 쓰기를 시작한 뒤(슬라이드 창이 진행 줄을 보임). onClose: 창을 닫은 뒤
export function openMake(step, { onStart = null, onClose = null } = {}) {
    const id = `lesson-make-${step.id}`;
    let w = null;
    openPopup({
        id, size: 'big', title: `${step.no}차시 AI 원고`,
        render(pane) { w = new MakeWin(pane, step, () => { findPopup(id)?.close(); onStart?.(); }); w.load(); },
        async onClose() { await w?.close(); onClose?.(); },
    });
}

class MakeWin {
    constructor(pane, step, done) {
        Object.assign(this, { pane, step, done, doc: null, closed: false, saving: Promise.resolve(), again: new Set() });
        pane.classList.add('mk');
    }

    async close() {
        this.closed = true;
        clearTimeout(this.timer);
        await this.saving;
        this.doc?.destroy();
    }

    load = async () => {
        clearTimeout(this.timer);
        if (!this.data) clear(this.pane, loadingState('고른 쪽을 불러오는 중…'));
        try {
            this.data = await api.get(`/api/slide-draft?step=${this.step.id}`);
            if (this.closed) return;
            const { book, read, total } = this.data;
            if (book && read < total) {      // 소단원은 책을 다 읽어야 알 수 있음
                clear(this.pane, loadingState(`교과서를 읽는 중… ${read} / ${total}쪽`));
                this.timer = setTimeout(this.load, 1500);
                return;
            }
            this.render();
            if (this.data.book && !this.doc) {
                const file = await api.get(`/api/lesson-books/${this.data.book}/file`);
                const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
                if (this.closed) return void doc.destroy();
                this.doc = doc;
            }
            await this.paint();
        } catch (e) {
            if (!this.closed) clear(this.pane, errorState(e.message || String(e), this.load));
        }
    };

    pickPages = () => openBook(this.step, { onClose: () => { this.doc?.destroy(); this.doc = null; if (!this.closed) this.load(); } });

    writing = u => !!(this.data.job.now?.key === u.key || this.data.job.wait.some(t => t.key === u.key));
    chosen = () => this.data.units.filter(u => u.level !== 'skip' && !this.writing(u) && (!u.done || this.again.has(u.key)));

    render() {
        const d = this.data;
        if (!d.units.length) {
            clear(this.pane, el('div.sl-empty', el('button.sl-drop', { type: 'button', onclick: this.pickPages }, icon('book'),
                el('b', '이 차시에 쓸 교과서 쪽을 먼저 골라 주세요'), el('span', d.lost ? '전에 고른 교과서가 이 PC 에 없어요. 같은 PDF 를 놓으면 고른 쪽이 이어져요' : 'AI 가 고른 쪽의 글과 그림을 보고 원고를 써요'))));
            return;
        }
        this.pics = new Map();
        this.rows = d.units.map(u => this.row(u));
        this.go = el('button.btn.primary', { type: 'button', onclick: guarded(() => this.start()) });
        this.foot = el('p.muted');
        clear(this.pane,
            el('div.sl-bar', el('span.muted', '쪽 그림을 누르면 크게 보여요. 수행평가에 낼 문제는 거기서 끌어 가리면 AI 에 보내지 않아요'), el('span.spacer'),
                el('button.btn.small', { type: 'button', onclick: this.pickPages }, icon('book'), '쪽 다시 고르기')),
            d.ai.why ? el('div.sl-warn.mk-why', el('span', d.ai.why), settingsBtn('ai')) : null,
            linkRow(d.link, () => this.save()),
            el('div.mk-list', { dataset: { log: '원고 소단원' } }, this.rows.map(r => r.box)),
            el('div.mk-foot', this.foot, this.go));
        this.marks();
    }

    row(u) {
        const strip = el('div.mk-strip', u.pages.map((p, i) => {
            const pic = el('span.mk-pic'), hide = el('span.mk-hid');
            this.pics.set(p, { pic, hide });
            return el('button.mk-page', { type: 'button', title: '크게 보고 문제 가리기', 'aria-label': `${u.nos[i]}쪽 크게 보기`, onclick: () => this.cover(p, u.nos[i]) }, pic, el('span.mk-no', `${u.nos[i]}`, hide));
        }));
        const seg = el('div.seg', { role: 'group', 'aria-label': '얼마나 다룰지' }, LEVELS.map(([v, name, title]) =>
            el('button', { type: 'button', title, dataset: { v }, onclick: () => { u.level = v; this.marks(); this.save(); } }, name)));
        const state = el('div.mk-state');
        const box = el('div.mk-row', el('div.mk-name', el('b', u.title || '소단원 밖의 쪽'), u.part ? el('span.muted', u.part) : null), strip, el('div.mk-side', seg, state));
        return { u, box, seg, state };
    }

    marks() {
        const d = this.data;
        for (const { u, box, seg, state } of this.rows) {
            box.classList.toggle('off', u.level === 'skip');
            for (const b of seg.children) { b.classList.toggle('on', b.dataset.v === u.level); b.setAttribute('aria-pressed', String(b.dataset.v === u.level)); }
            const again = this.again.has(u.key);
            clear(state, this.writing(u) ? '쓰는 중' : u.done && u.level !== 'skip' ? [el('span', again ? '' : `${u.done}장 있음`),
                el('button.btn.small', { type: 'button', 'aria-pressed': String(again), onclick: () => { if (again) this.again.delete(u.key); else this.again.add(u.key); this.marks(); } }, again ? '다시 쓰기 취소' : '다시 쓰기')] : '');
        }
        for (const [p, { hide }] of this.pics) {
            const n = d.covers.filter(c => c.page === p).length;
            hide.textContent = n ? `${n}곳 가림` : '';
        }
        const on = this.chosen(), pages = on.reduce((n, u) => n + u.pages.length, 0);
        this.go.disabled = !on.length || !!d.ai.why;
        clear(this.go, icon('ai'), on.length ? `원고 쓰기 (${on.length}묶음)` : '쓸 소단원이 없어요');
        this.foot.textContent = on.length && d.ai.label ? `쪽 그림 ${pages}장과 글을 ${d.ai.label} 에 보내요. 한 묶음에 3~10분쯤 걸리고, 창을 닫아도 계속 써요` : '';
    }

    save() {
        const d = this.data;
        const body = { step: this.step.id, levels: Object.fromEntries(d.units.map(u => [u.key, u.level])), cuts: d.cuts,
            covers: d.covers.map(({ page, no, box }) => ({ page, no, box })), link: linkOf(d.link) };
        this.saving = this.saving.then(() => api.put('/api/slide-draft', body)).catch(e => toast(e.message || String(e), 'error', 6000));
        return this.saving;
    }

    async sheet(p, side) {
        return covered(this.doc, p, side, this.data.covers);
    }

    async paint(only = null) {
        for (const [p, { pic }] of this.pics || []) {
            if (only && p !== only) continue;
            const canvas = await this.sheet(p, SIDE).catch(() => null);
            if (this.closed) return;
            clear(pic, canvas || el('span.bk-bad', '그림을 못 그렸어요'));
        }
    }

    // ---------------------------------------------------------------- 문제 가리기: 끌어서 네모, 네모마다 문제 번호와 ✕
    cover(p, no) {
        if (!this.doc) return toast('교과서를 펼치는 중이에요. 잠시 뒤 눌러 주세요');
        const d = this.data, face = el('div.mk-face'), layer = el('div.mk-layer');
        let page = null, drag = null;
        const pct = v => `${v * 100}%`;
        const place = (n, [l, t, r, b]) => Object.assign(n.style, { left: pct(l), top: pct(t), width: pct(r - l), height: pct(b - t) });
        const draw = () => clear(layer, d.covers.filter(c => c.page === p).map(c => {
            const n = el('div.mk-cover', el('label', '문제', el('input', { value: c.no, maxLength: 20, size: 4, placeholder: '번호', 'data-autosave': '',
                onchange: e => { c.no = e.target.value.trim(); this.save(); } })),
            el('button.btn.small', { type: 'button', title: '가린 것 풀기', 'aria-label': '가린 것 풀기', onclick: () => { d.covers.splice(d.covers.indexOf(c), 1); done(); } }, icon('x')));
            place(n, c.box);
            return n;
        }));
        const done = () => { draw(); this.marks(); this.save(); this.paint(p); };
        const at = e => {
            const r = layer.getBoundingClientRect(), k = v => Math.min(1, Math.max(0, v));
            return [k((e.clientX - r.left) / r.width), k((e.clientY - r.top) / r.height)];
        };
        const box = ([x, y], [u, v]) => [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
        layer.addEventListener('pointerdown', e => {
            if (e.button || e.target !== layer) return;
            layer.setPointerCapture(e.pointerId);
            drag = { from: at(e), n: el('div.mk-cover') };
            layer.append(drag.n);
        });
        layer.addEventListener('pointermove', e => { if (drag) place(drag.n, box(drag.from, at(e))); });
        layer.addEventListener('pointercancel', () => { drag = null; draw(); });
        layer.addEventListener('pointerup', e => {
            if (!drag) return;
            const b = box(drag.from, at(e));
            drag = null;
            if (b[2] - b[0] < 0.02 || b[3] - b[1] < 0.01) return draw();   // 그냥 누른 것
            const inside = page ? page.items.filter(x => x.l < b[2] * page.width && x.r > b[0] * page.width && x.t < b[3] * page.height && x.b > b[1] * page.height).map(x => x.str).join('') : '';
            d.covers.push({ page: p, box: b, no: inside.match(/^\D{0,6}?0?(\d{1,2})(?!\d)/)?.[1] || '' });
            done();
        });
        modal({ title: `${no}쪽 · 보내지 않을 문제를 끌어서 가리세요`, size: 'big', body: el('div.mk-big', el('div.mk-paper', face, layer)) });
        draw();
        Promise.all([pageCanvas(this.doc, p, SEND), pageItems(this.doc, p).catch(() => null)])
            .then(([canvas, items]) => { page = items; clear(face, canvas); }, () => clear(face, el('p.muted', '이 쪽은 그림을 못 그렸어요')));
    }

    // ---------------------------------------------------------------- 보내기
    async start() {
        if (!this.doc) throw new Error('교과서를 펼치는 중이에요. 잠시 뒤 다시 눌러 주세요');
        const on = this.chosen();
        this.go.disabled = true;
        this.pane.inert = true;   // 보내는 동안 고른 것이 바뀌지 않게
        try {
            await this.saving;
            const texts = await sendPages(this.step, this.doc, on.flatMap(u => u.pages), this.data.covers, { alive: () => !this.closed, tell: t => clear(this.go, el('span.spin'), t) });
            if (!texts) return;
            await api.post('/api/slide-draft/start', { step: this.step.id, units: on.map(u => u.key), texts });
            this.done();
        } finally {
            this.pane.inert = false;
            if (!this.closed) this.marks();
        }
    }
}

// 한 쪽을 그리고 가린 자리를 하얗게 덮음
const covered = async (doc, p, side, covers) => whiteOut(await pageCanvas(doc, p, side), covers.filter(x => x.page === p).map(x => x.box));

// 쪽 그림을 서버 메모리로 → 가린 쪽의 글 {쪽: 글}. 그사이 창을 닫았으면 null. 내용 점검(notes.js)도 씀
export async function sendPages(step, doc, pages, covers, { alive, tell }) {
    const texts = {};
    for (const [i, p] of pages.entries()) {
        tell(`쪽 그림 준비 ${i + 1}/${pages.length}`);
        const boxes = covers.filter(c => c.page === p).map(c => c.box);
        if (boxes.length) {
            const got = await pageItems(doc, p);
            texts[p] = textOutside(got.items, got.width, got.height, boxes);
        }
        const canvas = await covered(doc, p, SEND, covers);
        const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.82));
        canvas.width = canvas.height = 0;
        if (!alive()) return null;
        await api.postBytes('/api/slide-draft/page', { step: step.id, page: p }, new Uint8Array(await blob.arrayBuffer()));
    }
    return texts;
}

// 끊긴 묶음을 가운데에서 나눠 적어 두고 창을 엶. 나뉜 소단원들은 지금 나뉜 자리도 함께 적음: 새 자리만 적으면 나머지가 다시 나뉘어 쪽이 빠졌음 (12-28 점검 48)
export async function cutUnit(step, key) {
    const d = await api.get(`/api/slide-draft?step=${step.id}`), u = d.units.find(x => x.key === key);
    if (u?.pages.length > 1) {
        await api.put('/api/slide-draft', { step: step.id, levels: { ...Object.fromEntries(d.units.map(x => [x.key, x.level])), [`p${u.pages[u.pages.length >> 1]}`]: u.level },
            cuts: [...d.cuts, ...d.units.filter(x => x.part).map(x => x.pages[0]), u.pages[u.pages.length >> 1]], covers: d.covers.map(({ page, no, box }) => ({ page, no, box })) });
    }
}
