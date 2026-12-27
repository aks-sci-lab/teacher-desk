// 교과서 밖 추천 칸 (차시 슬라이드 PR 2c, 2026-12-24): 슬라이드 창 오른쪽에서 밀려 나와, 출처까지 확인된 이야기만 카드로 보임.
// [+ 넣기] 는 보던 장 다음에, 왼쪽 장 목록으로 끌어 놓으면 그 자리에. 찾고 대조하는 일은 서버(desk/slidebeyond.py)가 뒤에서 함 → 창을 닫아도 계속.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, loadingState, errorState } from '../ui.js';
import { raise } from './draw.js';

const EVERY = 2000, DRAG = 'text/x-td-beyond';
const flat = s => String(s || '').replace(/\s+/g, '');

export const dayOf = s => (s.date ? `${s.date}${s.date_from === '고친 날' ? ' 고침' : ''}` : '날짜 적혀 있지 않음');
export const openSource = s => el('a.btn.small', { href: s.url, target: '_blank', rel: 'noopener noreferrer', title: s.url }, icon('link'), '출처 열기');
// 근거 문장: 그 쪽에서 꺼낸 글 그대로
export const quoteList = quotes => el('ul.by-quotes', quotes.map(q => el('li', raise(q), /[가-힣]/.test(q) ? null : el('span.by-en', '영어 글'))));

export class Beyond {
    constructor(win) {
        Object.assign(this, { win, step: win.step, data: null, open: false, box: el('aside.sl-far', { hidden: true, 'aria-label': '교과서 밖 추천' }) });
    }

    close() { this.closed = true; clearTimeout(this.timer); }

    toggle = () => {
        this.open = !this.open;
        this.box.hidden = !this.open;
        this.win.fit();   // 다른 칸이 닫히며 넓게 그린 큰 장을 다시 맞춤 (12-28 점검 53)
        if (this.open) this.load(); else clearTimeout(this.timer);
    };

    load = async () => {
        if (!this.data) clear(this.box, loadingState('불러오는 중…'));
        try {
            this.data = await api.get(`/api/lesson-beyond?step=${this.step.id}`);
            this.topics ??= [...this.data.topics];
            this.kinds ??= new Set(this.data.kinds);
        } catch (e) {
            if (!this.closed) clear(this.box, this.head(), errorState(e.message || String(e), this.load));
            return;
        }
        if (this.closed) return;
        this.render();
        this.wait();
    };

    // 찾는 동안 몇 초마다 물음
    wait() {
        clearTimeout(this.timer);
        if (this.open && this.data.job.on) this.timer = setTimeout(this.look, EVERY);
    }

    look = async () => {
        const job = await api.get(`/api/lesson-beyond/status?step=${this.step.id}`).catch(() => null);
        if (this.closed) return;
        if (job && !job.on) return this.load();
        if (job) { this.data.job = job; this.paintJob(); }
        this.wait();
    };

    head() {
        return el('div.by-head', el('b', '교과서 밖 추천'), el('span.spacer'),
            el('button.btn.small', { type: 'button', title: '이 칸 닫기', 'aria-label': '이 칸 닫기', onclick: this.toggle }, icon('x')));
    }

    render() {
        const at = this.top ?? this.box.scrollTop, d = this.data;
        this.job = el('div.by-job', { role: 'status' });
        this.cards = el('div.by-cards');
        this.sum = el('p.by-sum');
        clear(this.box, this.head(), d.why ? el('div.sl-warn', d.why) : this.form(), this.job, this.sum, this.cards);
        this.paintJob();
        this.paintCards();
        this.box.scrollTop = at;
        this.top = null;
    }

    form() {
        const chips = el('div.by-chips', { dataset: { log: '추천 주제' } });
        const input = el('input', { type: 'text', maxLength: 40, placeholder: '주제 더하기', 'aria-label': '주제 낱말 더하기', 'data-autosave': '',
            onkeydown: e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } }, onblur: () => add() });
        const paint = () => clear(chips, this.topics.map(t => el('span.by-chip', t, el('button', { type: 'button', title: '빼기', 'aria-label': `${t} 빼기`,
            onclick: () => { this.topics = this.topics.filter(x => x !== t); paint(); } }, icon('x')))), input);
        const add = () => {
            const t = input.value.trim();
            if (!t) return;
            input.value = '';
            if (!this.topics.includes(t)) this.topics.push(t);
            paint();
            input.focus();
        };
        paint();
        const kinds = el('div.by-chips', { role: 'group', 'aria-label': '종류' }, Object.entries(this.data.names).map(([k, name]) => {
            const b = el('button.by-kind', { type: 'button', 'aria-pressed': String(this.kinds.has(k)), onclick: () => {
                if (!this.kinds.delete(k)) this.kinds.add(k);
                b.setAttribute('aria-pressed', String(this.kinds.has(k)));
            } }, name);
            return b;
        }));
        this.go = el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
            add();
            this.data.job = await api.post('/api/lesson-beyond/find', { step: this.step.id, topics: this.topics, kinds: [...this.kinds] });
            this.paintJob();
            this.wait();
        }) }, icon('search'), '찾기');
        kinds.append(this.go);   // 고르는 칩과 한 줄에: 노트북에서 카드가 바로 보이게
        return el('div.by-form', chips, kinds);
    }

    paintJob() {
        const { job, found } = this.data;
        if (this.go) this.go.disabled = job.on;
        const words = job.on ? job.words : found?.words || [];
        const out = words.length ? el('div.by-out', el('span.muted', job.on ? '웹에 나가는 찾을 말은 이것뿐이에요' : '웹에 나간 찾을 말'), words.map(w => el('span.by-word', w))) : null;
        clear(this.job, job.on ? el('div.by-run', el('span.spin'), el('b', job.say), el('span.muted', `${job.secs}초`), el('span.spacer'),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => { this.data.job = await api.post('/api/lesson-beyond/stop', { step: this.step.id }); this.paintJob(); }) }, '멈춤'))
            : job.error ? el('div.sl-warn', job.error) : null,
        !words.length && !this.data.why ? el('p.muted', '웹에는 교과서 글이 아니라 찾을 말만 나가고, 출처를 열어 확인된 것만 보여 드려요. 창을 닫아도 계속 찾아요') : null, out);
    }

    slides = () => (this.win.data?.doc.slides || []).filter(s => s.kind === 'beyond');

    paintCards() {
        const f = this.data.found, used = this.slides();
        const mins = used.reduce((n, s) => n + (s.beyond.min || 0), 0);
        const out = Object.entries(f?.out || {}), n = out.reduce((a, [, k]) => a + k, 0), why = n ? `AI 가 쓴 ${n}장은 뺐어요 (${out.map(([w, k]) => `${w} ${k}장`).join(', ')})` : '';
        this.sum.textContent = [f && (f.cards.length ? `${f.opened}곳을 열어 ${f.cards.length}가지를 확인했어요` : f.opened ? '확인된 것이 없어요. 낱말을 바꾸거나 종류를 더 켜 보세요' : '열리는 출처가 없었어요. 낱말을 바꿔 보세요'), why,
            used.length && `넣은 것 ${used.length}장, 어림 ${mins}분`].filter(Boolean).join(' · ');
        clear(this.cards, f?.cards.map(c => this.card(c, used)));
    }

    card(c, used) {
        const s = c.source, there = used.some(x => x.beyond.sources[0].url === s.url && flat(x.title) === flat(c.title));
        const box = el('article.by-card', { draggable: 'true', dataset: { log: '추천 카드' }, title: '왼쪽 장 목록으로 끌어 놓을 수 있어요' },
            el('div.by-top', el('span.by-type', this.data.names[c.kind]), el('span.muted', `${c.page}쪽 · 어림 ${c.min}분 · ${c.level}`)),
            el('b.by-title', raise(c.title)),
            el('ul', c.facts.map(x => el('li', raise(x.text)))),
            el('p', raise(c.link)),
            c.ask ? el('p.by-ask', raise(c.ask)) : null,
            c.kind === 'demo' ? el('p.by-safe', '안전은 선생님이 확인해 주세요') : null,
            el('div.by-src', el('b', s.org), ` ${s.title}`, el('span.muted', ` ${dayOf(s)} · 확인한 날 ${s.checked}`)),
            quoteList([...new Set(c.facts.flatMap(x => x.quotes))]),
            el('div.by-foot', openSource(s), el('span.spacer'),
                el('button.btn.small', { type: 'button', disabled: there, onclick: guarded(() => this.put(c.id, this.win.at + 1)) }, there ? '넣음 ✓' : '+ 넣기')));
        box.addEventListener('dragstart', e => { e.dataTransfer.setData(DRAG, c.id); e.dataTransfer.effectAllowed = 'copy'; this.win.pane.classList.add('sl-drag'); });
        box.addEventListener('dragend', () => { this.win.pane.classList.remove('sl-drag'); this.line?.remove(); });
        return box;
    }

    put = (card, at) => this.win.busy(async () => {
        const { win } = this, before = win.data.rev;
        this.top = this.box.scrollTop;   // 창을 다시 그려도 보던 카드 그대로
        const r = await win.write(() => api.post(`/api/lesson-slides/${win.data.id}/beyond`, { card, at, rev: before }));
        win.at = at;
        await win.use(r.slides);
        toast('교과서 밖 추천을 한 장으로 넣었어요', 'info', 6000, { action: win.edit.undoAct() });
    });

    // 왼쪽 장 목록: 끌고 있는 동안 들어갈 자리에 줄을 보임. more: { 끄는 것의 이름: (글, 자리) => … } (장 차례 바꾸기는 edit.js)
    dropOn(list, more = {}) {
        const take = { [DRAG]: (card, at) => this.put(card, at), ...more }, kind = e => Object.keys(take).find(k => e.dataTransfer.types.includes(k));
        this.line = el('div.sl-here');
        const spot = e => {
            const n = [...list.querySelectorAll('.sl-item')].findIndex(t => { const r = t.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
            return n < 0 ? list.querySelectorAll('.sl-item').length : n;
        };
        list.addEventListener('dragover', e => {
            if (!kind(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = kind(e) === DRAG ? 'copy' : 'move';
            const next = list.querySelectorAll('.sl-item')[spot(e)] || null;
            if (this.line.nextSibling !== next || !this.line.isConnected) list.insertBefore(this.line, next);
        });
        list.addEventListener('dragleave', e => { if (!list.contains(e.relatedTarget)) this.line.remove(); });
        list.addEventListener('drop', e => {
            const k = kind(e);
            if (!k) return;
            e.preventDefault();
            const at = spot(e);
            this.line.remove();
            guarded(async () => take[k](e.dataTransfer.getData(k), at))();
        });
    }

    // 교과서 밖 장의 메모 자리: 출처·근거 문장·[다시 확인]
    note(slide) {
        return slide.beyond.sources.map(s => el('div.by-under',
            el('div.by-row', el('b', s.org), el('span.by-name', { title: s.title }, s.title), openSource(s),
                el('span.muted', `${dayOf(s)} · ${s.checked ? `확인한 날 ${s.checked}` : '아직 확인 안 함'}`), el('span.spacer'),
                el('button.btn.small', { type: 'button', title: '출처를 다시 열어 아래 글이 그대로 있는지 봐요', onclick: guarded(() => this.recheck(slide.id)) }, icon('refresh'), '다시 확인')),
            quoteList(s.quotes)));
    }

    recheck = id => this.win.busy(async () => {
        const { win } = this;
        const r = await win.write(() => api.post(`/api/lesson-slides/${win.data.id}/recheck`, { slide: id, rev: win.data.rev }));
        await win.use(r.slides);
        toast(r.said, 'info', 6000);
    });
}
