// 슬라이드 창에 붙는 AI 원고 진행 (PR 2b): 위쪽 진행 줄, 새로 쓴 장이 오면 다시 불러오기, 넘친 장을 재서 나누거나 다시 묻게 하기.
// 쓰는 일은 서버가 뒤에서 하므로 창을 닫아도 계속하고, 다시 열면 여기서 이어 봄.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, guarded, oneAtATime } from '../ui.js';
import { openMake, cutUnit } from './make.js';
import { sortOut } from './fit.js';
import { againPop } from './talk.js';

const EVERY = 3000;
const clock = s => (s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`);

export class Draft {
    constructor(win) {
        Object.assign(this, { win, step: win.step, line: el('div.sl-draft', { hidden: true }), last: null });
        this.busy = oneAtATime(fn => fn());
    }

    close() { this.closed = true; clearTimeout(this.timer); }

    open = at => (this.win.talk ? againPop(this.step, at || this.line, this.look) : openMake(this.step, { onStart: () => this.look(), onClose: () => { if (!this.closed) this.look(); } }));

    // 상태를 묻고, 도는 동안은 몇 초마다 다시
    look = async () => {
        clearTimeout(this.timer);
        const s = await api.get(`/api/slide-draft/status?step=${this.step.id}`).catch(() => null);
        if (this.closed) return;
        if (s) await this.show(s);
        if (this.closed) return;
        clearTimeout(this.timer);
        if (!s || s.job.now || s.job.wait.length || Object.keys(s.fit).length) this.timer = setTimeout(this.look, EVERY);
    };

    async show(s) {
        this.last = s;
        this.paint(s);
        if (s.rev !== (this.win.data?.rev ?? null) && s.rev !== null) await this.win.reload();   // 새로 쓴 장
        else await this.fit();
    }

    paint({ job, said }) {
        const { now, wait, error } = job, left = wait.length + (now ? 1 : 0);
        const see = said.length ? el('details', el('summary', `알릴 말 ${said.length}개`), el('ul', said.map(t => el('li', t)))) : null;
        const shut = el('button.btn.small', { type: 'button', title: '이 줄 지우기', 'aria-label': '이 줄 지우기', onclick: guarded(async () => this.show(await api.post('/api/slide-draft/seen', { step: this.step.id }))) }, icon('x'));
        this.line.hidden = !(left || error || said.length);
        this.line.classList.toggle('bad', !!error && !left);
        clear(this.line, left ? [el('span.spin'), el('b', now ? (now.kind === 'fit' ? '넘친 장을 고치는 중' : `AI 가 '${now.title || '고른 쪽'}' 쓰는 중`) : '차례를 기다리는 중'),
            el('span.muted', [now ? clock(now.secs) : '', wait.length ? `남은 것 ${wait.length}` : '', '창을 닫아도 계속 써요'].filter(Boolean).join(' · ')), el('span.spacer'), see,
            this.win.talk ? null : el('button.btn.small', { type: 'button', title: '지금 쓰는 것까지만 쓰고 멈춤', onclick: guarded(async () => this.show(await api.post('/api/slide-draft/stop', { step: this.step.id }))) }, '멈추기')]
            : error ? [el('b', `'${error.title || '고른 쪽'}' 을 쓰지 못했어요`), el('span', error.text), el('span.spacer'), see,
                error.cut ? el('button.btn.small', { type: 'button', onclick: guarded(async () => { await cutUnit(this.step, error.key); this.open(); }) }, '둘로 나눠 다시 쓰기')
                    : el('button.btn.small', { type: 'button', onclick: e => this.open(e.currentTarget) }, this.win.talk ? '다시 쓰기' : '이어서 쓰기'), shut]
                : [see, el('span.spacer'), shut]);
    }

    // 그려 둔 장을 재서: 괜찮으면 끝, 넘치면 앱이 나누고, 안 되면 그 장만 다시 묻게 함
    fit = () => this.busy(async () => {
        const { data, checks } = this.win, fresh = this.last?.fit;
        if (!data || !fresh || data.rev !== this.last.rev || checks.length !== data.doc.slides.length || checks.some(c => !c)) return;
        const waiting = new Set([this.last.job.now, ...this.last.job.wait].filter(t => t?.kind === 'fit').map(t => t.key));
        const got = sortOut(data.doc.slides, checks, Object.fromEntries(Object.entries(fresh).filter(([id]) => !waiting.has(id))));
        if (!got.ok.length && !got.asks.length && !Object.keys(got.swap).length) return;
        const s = await api.post('/api/slide-draft/fit', { step: this.step.id, rev: data.rev, ...got }).catch(e => { if (e.status !== 409) throw e; return null; });
        clearTimeout(this.timer);
        if (!this.closed) this.timer = setTimeout(this.look, s && s.rev !== data.rev ? 0 : EVERY);
    }).catch(() => {});   // 못 재면 '고칠 곳' 표시만 남음
}
