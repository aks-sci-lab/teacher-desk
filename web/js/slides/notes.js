// 의견 달아 고치기 (PR 4, 2026-12-24 선생님 "슬라이드에 의견을 붙이면서 수정하게"): 슬라이드 창 오른쪽 칸.
// 칸이 열려 있으면 큰 장에서 누른 것이 의견 달 곳이 됨 → [AI 에게 보내기] → 답과 고칠 것 목록, 큰 장에 '후' 모습 → [적용].
// [내용 점검] 은 AI 에게 다시 읽혀 찾은 것을 같은 칸에 보임(desk/slidecheck.py) → [고쳐 달라고 하기] 면 의견이 됨, [넘기기].
// 디자인을 입힌 장은 [모양] 의견도 됨: AI 가 그 장의 그림·색·자리만 다시 짬(desk/slidewish.py). 고친 것을 재는 일은 dresser.js.
// 묻기·고침 계산은 서버(desk/slidenotes.py)가 뒤에서 함. 저절로 바뀌는 것은 없음.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, loadingState, errorState } from '../ui.js';
import { rich } from './draw.js';
import { withLook } from './dress.js';
import { measure } from './measure.js';
import { NAME } from './edit.js';
import { pagesWith, wantsLook } from './editmath.js';
import { openPdf } from '../pdfscan.js';
import { sendPages } from './make.js';

const EVERY = 1500;

export class Notes {
    constructor(win) {
        Object.assign(this, { win, open: false, data: null, item: '', look: null, picks: new Map(), draft: '', many: null, kind: '', box: el('aside.sl-far.nt', { hidden: true, 'aria-label': '의견' }) });
        this.label = el('span', '의견');
    }

    close() { this.closed = true; clearTimeout(this.timer); }
    url = (tail = '') => `/api/slide-notes/${this.win.data.id}${tail}`;
    page = () => this.win.data.doc.slides[this.win.at];
    mine = () => (this.data?.notes || []).filter(n => n.page === this.page().id);
    answer = () => this.data?.answers[this.page().id];

    toggle = () => { if (this.open) this.shut(); else this.show(); };

    canShape = s => !!s.design && !s.design.off;
    // 지금 적는 것이 모양 의견인지. 고르지 않았으면 적은 말과 누른 곳으로 짐작
    shape = () => this.canShape(this.page()) && (this.kind ? this.kind === 'shape' : this.item[0] === '@' || wantsLook(this.draft));

    show(item = '') {
        this.win.crop.shut();
        if (this.win.far.open) this.win.far.toggle();
        this.open = true;
        this.box.hidden = false;
        this.item = item;
        this.win.fit();
        return this.load();
    }

    shut = () => {
        if (!this.open) return;
        this.open = false;
        this.box.hidden = true;
        this.item = '';
        this.preview(null);
    };

    // 창을 열 때와 새 원고가 왔을 때도 부름(목록의 '의견'·'답 옴' 표시)
    load = async () => {
        if (!this.win.data) return;
        if (this.open && !this.data) clear(this.box, this.head(), loadingState('불러오는 중…'));
        const id = this.win.data.id;
        try {
            const got = await api.get(this.url());
            if (this.closed || this.win.data?.id !== id) return;
            this.take(got);
        } catch (e) {
            if (!this.closed && this.open) clear(this.box, this.head(), errorState(e.message || String(e), this.load));
        }
    };

    take(got) {
        const had = this.data?.answers || {}, ran = this.data?.check;
        this.data = got;
        for (const [k, a] of Object.entries(got.answers)) if (!had[k] || had[k].notes.join() !== a.notes.join() || had[k].reply !== a.reply) this.picks.delete(k);
        const n = got.notes.filter(x => x.state !== 'found').length;
        this.label.textContent = n ? `의견 ${n}` : '의견';
        this.win.flags();
        this.render();
        if (ran && !got.check && !got.errors[''] && !this.stopped) this.checked(got.notes);
        clearTimeout(this.timer);
        if (got.see.length) this.gauge(got);
        else if (got.check || Object.keys(got.asking).length) this.timer = setTimeout(this.load, EVERY);
    }

    // 모양을 고친 조각을 그려서 재어 보냄 → 문제가 있으면 AI 가 한 번 더 고침
    async gauge(got) {
        if (this.gauging) return;
        this.gauging = true;
        for (const job of got.see) {
            if (this.closed || !await this.win.dresser.measure(job, got.shape.sees).then(() => true, () => false)) break;   // 못 보냈으면 잠시 뒤 다시
        }
        this.gauging = false;
        clearTimeout(this.timer);
        if (!this.closed) this.timer = setTimeout(this.load, EVERY);
    }

    // 목록의 장에 붙일 표시
    flag(id) {
        const d = this.data;
        if (!d) return '';
        if (id in d.asking) return '답 쓰는 중';
        if (d.answers[id]) return '답 옴';
        const mine = d.notes.filter(x => x.page === id), found = mine.filter(x => x.state === 'found').length, fresh = mine.filter(x => x.state === 'found' && !x.old).length;
        return mine.length > found ? `의견 ${mine.length - found}` : fresh ? `점검 ${fresh}` : '';
    }

    // 다른 장으로 갔거나 원고가 바뀜 (window.js go 가 부름)
    redraw() {
        this.look = null;
        if (!this.page().cols.flat().some(x => x.id === this.item)) this.item = '';
        this.kind = '';
        if (this.open && this.data) this.render();
    }

    // 큰 장에서 누름 (edit.js press). 고친 뒤 모습을 보는 중이면 고르지 않음
    pick(id, at = null) {
        if (this.look) return;
        const spot = !id && at && this.canShape(this.page()) && this.kind !== 'text' ? `@${at.map(v => Math.max(0, v))}` : '';
        this.item = id === this.item ? '' : id || spot;
        this.many = null;
        this.render();
        this.input?.focus();
    }

    head() {
        return el('div.by-head', el('b', '의견'), el('span.muted', `${this.win.at + 1}장`), el('span.spacer'),
            el('button.btn.small', { type: 'button', title: '이 칸 닫기', 'aria-label': '이 칸 닫기', onclick: this.shut }, icon('x')));
    }

    say(id) {   // 의견을 단 곳을 짧게
        const x = this.page().cols.flat().find(n => n.id === id);
        return x ? NAME[x.t] : id?.[0] === '@' ? '누른 곳' : id ? '지워진 항목' : '장 전체';
    }

    render() {
        if (!this.open) return;
        const { win } = this, s = this.page(), a = this.answer(), notes = this.mine(), wait = this.data.asking[s.id], top = this.box.scrollTop;
        win.edit.sel = this.item || null;
        const asked = new Set(a?.notes || []), left = notes.filter(n => !asked.has(n.id) && n.state !== 'found'), found = notes.filter(n => n.state === 'found');
        clear(this.box, this.head(), this.checkRow(),
            s.beyond ? el('p.muted', '교과서 밖 추천 장은 출처와 맞춰 둔 글이라 AI 가 고치지 않아요. 직접 눌러 고쳐 주세요') : null,
            a ? this.answerCard(a, notes.filter(n => asked.has(n.id))) : null,
            found.some(n => n.old) ? el('p.muted', '점검한 뒤에 이 장이 바뀌었어요. 아래는 바뀌기 전 글에서 찾은 거예요') : null,
            found.map(n => this.foundCard(n, wait !== undefined)),
            left.length ? el('div.nt-list', left.map(n => this.noteRow(n))) : null,
            this.data.errors[s.id] ? el('div.sl-warn', this.data.errors[s.id]) : null,
            wait !== undefined ? el('div.by-run', { role: 'status' }, el('span.spin'), el('b', wait < 0 ? '차례를 기다리는 중' : '답을 쓰는 중'), wait < 0 ? null : el('span.muted', `${wait}초`)) : this.sendRow(left),
            s.beyond ? null : this.form(), this.others());
        this.box.scrollTop = top;
        if (a && !a.old && a.changes.length) this.preview(this.look?.page === s.id ? this.look : null, a); else this.preview(null);
    }

    noteRow(n, done = false) {
        return el('div.nt-note', el('span.by-type', `${n.state === 'shape' ? '모양 · ' : ''}${this.say(n.item)}`), el('span', rich(n.text)),
            done ? null : el('button.btn.small', { type: 'button', title: '의견 지우기', 'aria-label': '의견 지우기', onclick: guarded(async () => this.take(await api.del(this.url(`/${n.id}`)))) }, icon('x')));
    }

    sendRow(left) {
        const ask = left.filter(n => n.state === 'open'), looks = left.filter(n => n.state === 'shape'), pics = left.length - ask.length - looks.length, { label, why } = this.data.ai, { shape } = this.data, can = this.canShape(this.page());
        const n = list => (list.length > 1 ? ` (${list.length}개 한 번에)` : '');
        return [looks.length ? el('button.btn.primary', { type: 'button', disabled: !!shape.why || !can, title: shape.why || `${shape.label} 가 이 장의 그림·색·자리만 고쳐요. 글과 식은 그대로예요`, onclick: this.sendShape }, icon('brush'), `모양 고쳐 달라고 하기${n(looks)}`) : null,
            looks.length && (shape.why || !can) ? el('div.sl-warn', shape.why || '이 장의 디자인이 빠졌거나 내용과 안 맞아요. [디자인]에서 다시 입힌 뒤 보내 주세요') : null,
            ask.length ? el('button.btn.primary', { type: 'button', disabled: !!why, title: why || (label ? `${label} 에게 이 장의 원고와 ${this.win.talk ? '고른 자료를' : '교과서 해당 쪽을'} 함께 보내요` : ''), onclick: this.send }, icon('send'), `AI 에게 보내기${n(ask)}`) : null,
            ask.length && why ? el('div.sl-warn', why) : null,
            pics ? el('p.muted', '앱의 AI 는 교과서 그림을 고치지 못해요. 이 그림 의견은 [⋯ 더 보기]의 [원고 저장]에 부탁.md 로 함께 담기니, 그 파일을 Claude 에게 주세요') : null];
    }

    send = guarded(async () => {
        await this.win.edit.wait;   // 방금 고친 것까지 저장된 장을 보냄
        this.take(await api.post(this.url('/ask'), { page: this.page().id }));
    });

    sendShape = guarded(() => this.win.busy(async () => {
        await this.win.edit.wait;
        this.take(await this.askShape(this.page()));
    }));

    askShape = async s => api.post(this.url('/shape'), { page: s.id, ...await this.win.dresser.now(s, this.data.shape.sees) });

    // ---------------------------------------------------------------- 내용 점검
    checkRow() {
        const { check, left, ai, errors } = this.data;
        if (check) return el('div.by-run', { role: 'status' }, el('span.spin'), el('b', `내용 점검 ${check.done + 1}/${check.total}`), el('span.muted', `${check.secs}초`), el('span.spacer'),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => { this.stopped = true; this.take(await api.del(this.url('/check'))); }) }, '멈추기'));
        const go = this.go = el('button.btn.small', { type: 'button', disabled: !left || !!ai.why, onclick: () => this.check(),
            title: ai.why || (left ? `${ai.label} 에게 원고를 ${this.win.talk ? '고른 자료와 견줘 다시 읽게 해요. 자료에 없는 말, 다르게 옮긴 것, 빠진 내용을' : '교과서와 견줘 다시 읽게 해요. 틀린 말, 빠진 조건·까닭, 먼저 보이는 답을'} 찾아요` : '점검한 뒤로 바뀐 장이 없어요') }, icon('check'), '내용 점검');
        const n = this.win.data.doc.slides.length;
        return [el('div.by-row', go, el('span.muted', !left ? '점검한 뒤로 바뀐 장이 없어요' : left < n - 2 ? `바뀐 ${left}장만 봐요` : `${left}장, 몇 분 걸려요`)), errors[''] ? el('div.sl-warn', `점검이 멈췄어요. ${errors['']}`) : null];
    }

    check = guarded(() => this.win.busy(async () => {
        const { win } = this, tell = t => clear(this.go, el('span.spin'), t);
        await win.edit.wait;
        this.stopped = false;
        this.go.disabled = true;
        let doc = null;
        try {
            const plan = await api.get(this.url('/check'));
            let texts = {};
            if (plan.pages.length) {
                tell('교과서 펼치는 중');
                doc = await openPdf(new Uint8Array(await (await api.get(`/api/lesson-books/${plan.book}/file`)).arrayBuffer()));
                texts = await sendPages(win.step, doc, plan.pages, plan.covers, { alive: () => !this.closed, tell });
                if (!texts) return;
            }
            this.take(await api.post(this.url('/check'), { texts }));
        } finally {
            doc?.destroy();
            if (!this.closed && !this.data.check) this.render();
        }
    }));

    checked(notes) {
        const pages = this.foundPages(notes);
        toast(pages.length ? `볼 곳을 ${notes.filter(n => n.state === 'found').length}개 찾았어요. AI 가 본 것이라 틀릴 수 있어요` : '찾은 것이 없어요. AI 가 본 것이라 다 맞다는 뜻은 아니에요', 'info', 8000,
            pages.length && !(this.open && pages.includes(this.win.at)) ? { action: { label: '보기', onClick: () => { if (!this.open) this.show(); this.win.go(pages[0]); } } } : {});
    }

    foundPages = notes => this.win.data.doc.slides.flatMap((s, i) => (notes.some(n => n.state === 'found' && !n.old && n.page === s.id) ? [i] : []));

    foundCard(n, busy) {
        const [, kind, say, fix] = n.text.match(/^\[([^\]]+)\] ([\s\S]*?)(?: → ([\s\S]*))?$/) || [null, '점검', n.text, ''], fig = this.say(n.item) === NAME.fig;
        const act = (run) => guarded(async () => { await this.win.edit.wait; this.take(await run()); });
        return el('div.by-card.nt-answer', { class: n.old ? 'by-card nt-answer nt-old' : 'by-card nt-answer', onclick: e => { if (!e.target.closest('button') && n.item) this.pick(n.item); } },
            el('div.nt-note', el('span.by-type', kind), el('span', rich(say))), fix ? el('p.muted', rich(fix)) : null,
            el('div.by-foot', el('span.spacer'), el('button.btn.small', { type: 'button', title: '고치지 않고 넘김. 다음 점검에서 다시 알리지 않아요', onclick: act(() => api.del(this.url(`/${n.id}`))) }, '넘기기'),
                el('button.btn.small.primary', { type: 'button', disabled: busy, onclick: act(() => api.post(this.url(`/${n.id}/take`), {})) }, fig ? '부탁 목록에 담기' : '고쳐 달라고 하기')));
    }

    // ---------------------------------------------------------------- 의견 적기
    form() {
        const x = this.item, can = this.canShape(this.page()), fig = this.page().cols.flat().find(n => n.id === x)?.t === 'fig';
        const input = this.input = el('textarea', { rows: 3, value: this.draft, 'aria-label': '의견', 'data-autosave': '',
            placeholder: this.shape() ? '그림·색·크기·자리를 어떻게 바꿀까요? 큰 장에서 고칠 곳을 누르고 적어도 돼요' : x ? '이 항목을 어떻게 고칠까요? 물어보셔도 돼요' : '이 장을 어떻게 고칠까요? 물어보셔도 돼요. 큰 장에서 항목을 누르면 그 항목에 달려요',
            oninput: () => { this.draft = input.value; add.disabled = !input.value.trim(); paint(); },
            onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.add(); } } });
        const add = el('button.btn.small', { type: 'button', disabled: !this.draft.trim(), title: 'Enter', onclick: () => this.add() }, icon('plus'), '의견 달기');
        const kinds = [['text', '내용'], ['shape', '모양']].map(([k, name]) => el('button', { type: 'button', title: k === 'shape' ? '그림·색·크기·자리만 고쳐요. 글과 식은 그대로예요' : '글과 식을 고쳐요',
            onclick: () => { this.kind = k; if (k === 'text' && this.item[0] === '@') this.item = ''; this.render(); this.input.focus(); } }, name));
        const paint = () => kinds.forEach((b, i) => { b.classList.toggle('on', this.shape() === !!i); b.setAttribute('aria-pressed', String(this.shape() === !!i)); });
        paint();
        return el('div.nt-form', can ? el('div.seg.nt-kind', { role: 'group', 'aria-label': '고칠 것' }, kinds) : null,
            el('div.by-row', el('span.by-chip', { class: x ? 'by-chip on' : 'by-chip' }, el('span.nt-to', this.many ? `${this.many.on.size}장에` : this.say(x)), x || this.many ? el('button', { type: 'button', title: '장 전체에 달기', 'aria-label': '장 전체에 달기', onclick: () => { this.many = null; this.pick(''); } }, icon('x')) : null),
                el('span.spacer'), this.many || fig ? null : el('button.btn.small', { type: 'button', title: '같은 의견을 여러 장에', onclick: () => { this.item = ''; this.many = { word: '', on: new Set([this.page().id]) }; this.render(); this.box.querySelector('.nt-find')?.focus(); } }, '여러 장에')),
            this.many ? this.manyRow() : null, input, el('div.by-row', el('span.spacer'), add));
    }

    // 여러 장: 앱이 낱말·기호로 장을 찾고, 선생님이 고름
    manyRow() {
        const { slides } = this.win.data.doc, m = this.many, list = el('div.by-chips');
        const paint = () => {
            const show = slides.filter(s => m.on.has(s.id) || m.found?.includes(s.id));
            clear(list, show.map(s => el('button.by-kind', { type: 'button', title: s.title, 'aria-pressed': String(m.on.has(s.id)), onclick: () => { if (!m.on.delete(s.id)) m.on.add(s.id); paint(); } }, `${slides.indexOf(s) + 1}장`)), m.word && !m.found.length ? el('span.muted', '그 글이 있는 장이 없어요') : null);
            const to = this.box.querySelector('.nt-to');
            if (to) to.textContent = `${m.on.size}장에`;
        };
        const input = el('input.nt-find', { type: 'text', value: m.word, placeholder: '어떤 글이나 기호가 있는 장? 예: v_x', 'aria-label': '장 찾기', 'data-autosave': '',
            oninput: () => { m.word = input.value; m.found = pagesWith(slides, m.word); m.on = new Set(m.found.length ? m.found : [this.page().id]); paint(); } });
        paint();
        return el('div.nt-many', input, list);
    }

    add = guarded(async () => {
        const text = this.draft.trim(), pages = this.many ? [...this.many.on] : [this.page().id];
        if (!text || this.adding) return;
        if (!pages.length) { toast('의견을 달 장을 골라 주세요', 'error'); return; }
        this.adding = true;
        try {
            await this.win.edit.wait;
            const shape = this.shape(), got = await api.post(this.url(), { pages, item: this.item, text, shape });
            this.draft = '';
            this.kind = '';
            this.many = null;
            this.item = '';
            this.take(got);
            this.input?.focus();
            if (pages.length > 1) toast(`${pages.length}장에 의견을 달았어요. 장마다 답이 따로 와요`, 'info', 8000, { action: { label: '모두 보내기', onClick: guarded(async () => { for (const page of pages) got.last = shape ? await this.askShape(this.win.data.doc.slides.find(s => s.id === page)) : await api.post(this.url('/ask'), { page }); this.take(got.last); }) } });
        } finally {
            this.adding = false;
        }
    });

    // ---------------------------------------------------------------- 답
    answerCard(a, notes) {
        const { id } = this.page(), pick = this.picks.get(id) || new Set(a.changes.flatMap((c, i) => (c.on ? [i] : [])));
        this.picks.set(id, pick);
        const shut = done => guarded(async () => { this.look = null; this.take(await api.post(this.url('/close'), { page: id, done })); });
        const row = (c, i) => el('label.nt-change', el('input', { type: 'checkbox', 'data-autosave': '', checked: pick.has(i), onchange: e => { if (e.target.checked) pick.add(i); else pick.delete(i); this.look = null; this.preview(null, a); this.apply.disabled = !pick.size; } }),
            el('span', el('b', c.say), c.why ? el('span.muted', ' ', rich(c.why)) : null));
        const all = a.changes.map((c, i) => [c, i]), on = all.filter(([c]) => c.on), off = all.filter(([c]) => !c.on);
        this.both = el('div.nt-both', { role: 'group', 'aria-label': '전과 후' });
        this.over = el('div.sl-warn', { hidden: true });
        this.apply = el('button.btn.primary', { type: 'button', disabled: !pick.size, onclick: () => this.use(id, pick) }, '적용');
        return el('div.by-card.nt-answer', notes.map(n => this.noteRow(n, true)), a.reply ? el('p.nt-reply', rich(a.reply)) : null,
            a.old ? el('div.sl-warn', '의견을 보낸 뒤에 이 장이 바뀌어 고칠 수 없어요. 다시 보내 주세요') : null,
            a.old || !a.changes.length ? null : [notes.some(n => n.state === 'shape') ? null : on.map(([c, i]) => row(c, i)), off.length ? el('p.muted', '함께 바꾸기: 의견을 단 곳이 아니라 꺼 두었어요') : null, off.map(([c, i]) => row(c, i)), this.both, this.over],
            el('div.by-foot', el('span.spacer'), a.old ? [el('button.btn.small', { type: 'button', onclick: shut(false) }, '답 지우기'), el('button.btn.primary', { type: 'button', onclick: notes.some(n => n.state === 'shape') ? this.sendShape : this.send }, '다시 보내기')]
                : a.changes.length ? [el('button.btn', { type: 'button', title: '고치지 않고 의견을 끝냄', onclick: shut(true) }, '그대로 두기'), this.apply]
                    : el('button.btn.primary', { type: 'button', onclick: shut(true) }, '확인')));
    }

    // 큰 장에 고친 뒤 모습. look: { page, slides, at } (at -1 이면 고치기 전)
    preview(look, a = null) {
        const { win } = this, { id } = this.page();
        if (!a) {
            const had = this.look;
            this.look = null;
            if (win.data && (had || win.bigSheet)) win.showBig();
            return;
        }
        if (look) { this.look = look; return this.paintLook(); }
        const pick = [...this.picks.get(id)], turn = this.turn = (this.turn || 0) + 1;
        if (!pick.length) { clear(this.both); this.over.hidden = true; win.showBig(); return; }
        guarded(async () => {
            const { slides } = await api.post(this.url('/look'), { page: id, pick });
            if (turn !== this.turn || !this.open || this.closed || this.page().id !== id) return;
            this.look = { page: id, slides: withLook(slides, this.win.data.doc.look), at: 0 };
            this.paintLook();
        })();
    }

    paintLook() {
        const { win, look } = this, tab = (label, at) => el('button.by-kind', { type: 'button', 'aria-pressed': String(look.at === at), onclick: () => { look.at = at; this.paintLook(); } }, label);
        clear(this.both, tab('전', -1), look.slides.map((s, i) => tab(i ? `새 장${look.slides.length > 2 ? ` ${i}` : ''}` : '후', i)));
        win.showBig(look.at < 0 ? null : look.slides[look.at]);
        const c = look.at < 0 ? null : measure(win.bigSheet, look.slides[look.at].kind);
        this.over.hidden = !c?.say.length;
        this.over.textContent = c?.say.length ? `${c.say.join('. ')}. 적용한 뒤 장을 나누거나, 짧게 해 달라고 다시 의견을 달아 주세요` : '';
    }

    use = guarded((page, pick) => this.win.busy(async () => {
        const { win } = this;
        await win.edit.wait;
        const r = await win.write(() => api.post(this.url('/use'), { page, pick: [...pick], rev: win.data.rev }));
        this.look = null;
        this.picks.delete(page);
        delete this.data.answers[page];
        await win.use(r.slides);
        await this.load();
        toast('의견대로 고쳤어요', 'info', 6000, { action: win.edit.undoAct() });
    }));

    // 답이 와 있는 다른 장으로
    others() {
        const { slides } = this.win.data.doc, list = slides.flatMap((s, i) => (i !== this.win.at && this.data.answers[s.id] ? [i] : []));
        const row = (label, at) => (at.length ? el('div.by-chips', el('span.muted', label), at.map(i => el('button.by-kind', { type: 'button', onclick: () => this.win.go(i) }, `${i + 1}장`))) : null);
        return [row('답이 온 장', list), row('점검에서 찾은 장', this.foundPages(this.data.notes).filter(i => i !== this.win.at))];
    }
}
