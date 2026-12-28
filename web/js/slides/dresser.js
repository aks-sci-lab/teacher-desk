// [디자인] 팝업과 진행 줄 (디자인 입히기 PR 3): 색 분위기 셋은 누르면 바로 바뀌고(AI 없이), [그림까지 입히기] 는 AI 가 장마다 자리와 그림을 짬.
// 쓰는 일은 서버(desk/slidedress.py)가 뒤에서 하고, 그린 것을 재고 찍는 일은 여기서 함 → 이 창을 닫으면 그 자리에서 기다리다가 다시 열면 이어 감.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, guarded, oneAtATime } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { settingsBtn } from '../gosettings.js';
import { drawSlide } from './draw.js';
import { loadFonts } from './fonts.js';
import { gaugeSheets } from './gauge.js';
import { isolated } from './present.js';
import { shot, sizes } from './shot.js';
import { SHEET_CSS } from './theme.js';

const LOOKS = [['lesson', '수업'], ['paper', '문서'], ['warm', '따뜻하게']];
const EVERY = 3000, SMALL = 150;   // 묻는 간격(ms), 색 분위기 작은 그림 너비(px)
const span = s => (s < 60 ? `${s}초` : `${Math.floor(s / 60)}분`);

export class Dresser {
    constructor(win) {
        Object.assign(this, { win, line: el('div.sl-draft', { hidden: true }), last: null });
        this.busy = oneAtATime(fn => fn());
    }

    close() { this.closed = true; clearTimeout(this.timer); }

    // 한 번에 입힌 것은 판 하나로 합쳐짐 → 그 사이의 판은 ↶ 에 넣지 않음
    mine = rev => !!this.last?.run?.revs.includes(rev);

    can = s => !s.beyond;
    bare = () => this.win.data.doc.slides.filter(s => this.can(s) && (!s.design || s.design.off || s.design.over));

    send = (path, body = {}) => api.post(`/api/slide-dress${path}`, { id: this.win.data.id, ...body });

    // ---------------------------------------------------------------- 팝업
    open = guarded(async anchor => {
        this.last = await api.get(`/api/slide-dress?id=${this.win.data.id}`);
        if (this.closed) return;
        const { doc } = this.win.data, { ai, run } = this.last, now = doc.look || LOOKS[0][0], slide = doc.slides[this.win.at];
        const tiles = LOOKS.map(([look, name]) => {
            const host = el('div.dr-pic'), sheet = drawSlide({ ...slide, tone: look, design: slide.design && { ...slide.design, look } }, { img: this.win.pic });
            sheet.style.cssText = `transform: scale(${SMALL / 1920}); transform-origin: 0 0;`;
            isolated(host, SHEET_CSS).append(sheet);
            return el('button.dr-look', { type: 'button', 'aria-pressed': String(look === now), onclick: () => {
                tiles.forEach(t => t.setAttribute('aria-pressed', String(t === tiles[LOOKS.findIndex(l => l[0] === look)])));
                this.win.edit.save([{ op: 'look', value: look }]);
            } }, host, el('span', name));
        });
        const bare = this.bare(), all = doc.slides.filter(this.can);
        const go = (slides, label, cls = '') => el(`button.btn${cls}`, { type: 'button', onclick: () => { closePopover(); this.start(slides); } }, label);
        openPopover(anchor, { title: '디자인', width: 520, body: el('div.dr',
            el('div.dr-looks', tiles),
            ai.why ? el('div.dr-ai', el('p', ai.why), settingsBtn('ai'))
                : run?.busy ? el('p.muted', 'AI 가 입히는 중이에요. 색은 지금 바꿔도 돼요')
                    : el('div.dr-ai', el('p', el('b', 'AI 로 그림까지 입히기'), el('span.muted', [
                        '글과 식은 그대로 두고 자리와 그림을 새로 짜요', ai.slow ? `${ai.label} 는 한 장에 5~8분 걸려요` : `${ai.label}, 한 장에 1분쯤`].join('. '))),
                    bare.length && bare.length < all.length ? go(all, `모두 다시 ${all.length}장`) : null,
                    go(bare.length ? bare : all, bare.length ? `${bare.length < all.length ? '남은 ' : ''}${bare.length}장 입히기` : `모두 다시 ${all.length}장`, '.primary'))) });
    });

    // 고른 장들에 입히기 시작
    start = guarded(slides => this.busy(async () => {
        await this.win.edit.wait;
        const now = this.win.data.doc.slides.filter(s => slides.some(x => x.id === s.id));
        const got = await sizes(now);
        await this.show(await this.send('', { sizes: Object.fromEntries(now.map((s, i) => [s.id, got[i]])) }));
    }));

    // ---------------------------------------------------------------- 진행
    look = async () => {
        clearTimeout(this.timer);
        if (this.closed || !this.win.data) return;
        const s = await api.get(`/api/slide-dress?id=${this.win.data.id}`).catch(() => null);
        if (this.closed) return;
        if (!s || !await this.show(s).then(() => true, () => false)) this.again();
    };

    again() { clearTimeout(this.timer); if (!this.closed) this.timer = setTimeout(this.look, EVERY); }

    async show(s) {
        this.last = s;
        this.paint(s.run);
        const { win } = this;
        if (s.run && s.rev !== win.data?.rev && s.run.revs.includes(s.rev)) await win.reload();   // 새로 입힌 장
        if (this.closed) return;
        for (const job of s.run?.see || []) {
            if (!await this.measure(job).then(() => true, () => false)) return this.again();   // 못 보냈으면 잠시 뒤 다시
            if (this.closed) return;
        }
        if (s.run?.see.length) this.look();   // 다 쟀으면 바로 다음을 물음
        else if (s.run?.busy) this.again();
    }

    // 서버가 받은 조각을 그려서 재고 찍어 보냄. 못 찍으면(글꼴을 못 받음) 잰 것만
    async measure({ page, round, html }, sees = this.last?.ai.sees) {
        const { data, pic } = this.win, i = data.doc.slides.findIndex(s => s.id === page);
        if (i < 0) return this.send('/seen', { page, round, say: [] });   // 지운 장: 서버가 보고 넣지 않음
        const slide = { ...data.doc.slides[i], design: { html, look: data.doc.look || LOOKS[0][0] } }, sheet = drawSlide(slide, { img: pic });
        await loadFonts([sheet]);
        const [say] = await gaugeSheets([slide], [sheet]);
        const seen = round === 1 && sees ? await shot(sheet).catch(() => null) : null;
        await this.send('/seen', { page, round, say, ...(seen ? { pic: seen } : {}) });
    }

    // 지금 디자인을 AI 에게 보일 것: 글 크기, 지금 있는 문제, 찍은 그림 (모양 의견, notes.js)
    async now(s, sees) {
        const slide = { ...s, design: { html: s.design.html, look: this.win.data.doc.look || LOOKS[0][0] } }, sheet = drawSlide(slide, { img: this.win.pic });
        await loadFonts([sheet]);
        const [[size], [say]] = [await sizes([s]), await gaugeSheets([slide], [sheet])];
        const pic = sees ? await shot(sheet).catch(() => null) : null;
        return { sizes: size, say, ...(pic ? { pic } : {}) };
    }

    paint(run) {
        this.line.hidden = !run;
        if (!run) return;
        const { slides } = this.win.data.doc, name = page => `${slides.findIndex(s => s.id === page) + 1}장`;
        const see = run.said.length ? el('details', el('summary', `기본 모양으로 둔 장 ${run.said.length}`), el('ul', run.said.map(x => el('li', `${name(x.page)}: ${x.text}`)))) : null;
        const act = (path, label, title) => el('button.btn.small', { type: 'button', title, 'aria-label': title, onclick: guarded(async () => this.show(await this.send(path))) }, label);
        this.line.classList.toggle('bad', !!run.error);
        clear(this.line, run.busy ? [el('span.spin'), el('b', `디자인 입히는 중 ${run.done} / ${run.total}`),
            el('span.muted', [run.now.length ? run.now.map(name).join(', ') : '', span(run.secs), '이 창을 열어 두세요'].filter(Boolean).join(' · ')), el('span.spacer'), see, act('/stop', '멈추기', '남은 장은 입히지 않음')]
            : [run.error ? [el('b', '디자인을 다 입히지 못했어요'), el('span', run.error)] : el('b', run.kept ? `${run.kept}장에 디자인을 입혔어요` : '디자인을 입힌 장이 없어요'),
                !run.error && run.kept ? el('span.muted', '↶ 를 누르면 한 번에 돌아가요') : null, el('span.spacer'), see, act('/clear', icon('x'), '이 줄 지우기')]);
    }
}
