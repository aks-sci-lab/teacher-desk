// 차시 슬라이드 창 (PR 1, 2026-12-24): 진도표 차시의 [슬라이드] 를 누르면 뜨는 큰 팝업 하나.
// 왼쪽 장 목록 · 가운데 큰 장 · 아래 볼 곳과 발표자 메모 · 위 ↶ ↷ [발표] [저장](교실용 파일·파워포인트, save.js) [메모 인쇄] / 원고 열기·저장·지난 판은 [⋯ 더 보기].
// 원고가 없으면 ① 교과서 쪽 고르기 ② AI 로 원고 쓰기 두 줄(12-25). 교과서 쪽 고르기는 book.js. AI 로 원고 쓰기는 make.js·draft.js, 교과서 밖 추천은 beyond.js, 교과서 그림 잘라 넣기는 crop.js, 눌러서·끌어서 고치기는 edit.js, 의견 달아 고치기는 notes.js. 원고 검사와 보관은 desk/lessonslides.py·slidestore.py.
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, clear, toast, guarded, oneAtATime, askConfirm, loadingState, errorState, download, whenLabel } from '../ui.js';
import { openPopup } from '../shell.js';
import { openPopover, closePopover } from '../popover.js';
import { undoToast } from '../undo.js';
import { josa } from '../josa.js';
import { loadMath } from './math.js';
import { loadFonts } from './fonts.js';
import { drawSlide, rich } from './draw.js';
import { dressed, withLook } from './dress.js';
import { gaugeSheets, offstage } from './gauge.js';
import { followers } from './follow.js';
import { measure } from './measure.js';
import { SHEET_CSS } from './theme.js';
import { isolated, present } from './present.js';
import { isPdf, openBook, pickLine } from './book.js';
import { Draft } from './draft.js';
import { Beyond } from './beyond.js';
import { Crop } from './crop.js';
import { Edit, EDIT_CSS } from './edit.js';
import { Notes } from './notes.js';
import { Dresser } from './dresser.js';
import { isHole } from './cutmath.js';
import { aiWarn, fileName, savePop } from './save.js';
import { cutsIn } from './export.js';

const plainSay = (kept, i) => ([...kept.values()][i]?.weighed?.[0] || '글이 길어요').replace(/ \([^)]*\)$/, '');   // 괄호 안은 AI 에게 하는 말
const THUMB = 176;   // 목록 작은 그림 너비(px)
const bytesOf = async f => new Uint8Array(await f.arrayBuffer());

// step: 진도표의 차시 { id, no, title }. [문서 작성]에서 만든 발표 슬라이드는 차시가 없어 id 가 -(슬라이드 번호) (talk.js). onClose: 닫을 때(진도표의 장 수 새로 고치기)
// play: 열자마자 발표하고, 끝나면 창도 닫음(브리핑 수업 작은 창 [발표])
export function openSlides(step, { onClose = null, play = false } = {}) {
    let w = null;
    openPopup({
        id: `lesson-slides-${step.id}`, size: 'big', title: `${step.id < 0 ? '' : `${step.no}차시 `}슬라이드${step.title ? ` · ${step.title}` : ''}`,
        render(pane, tab) { w = new SlideWin(pane, step); w.load().then(() => { if (play) w.playNow(() => tab.close()); }); },
        onClose() { w?.close(); onClose?.(); },
    });
}

class SlideWin {
    constructor(pane, step) {
        Object.assign(this, { pane, step, talk: step.id < 0, data: null, orphans: [], at: 0, pics: new Map(), thumbs: [], checks: [], kept: new Map(), shell: false, turn: 0, closed: false });
        pane.classList.add('sl');
        this.busy = oneAtATime(fn => fn());   // 단추를 두 번 눌러도 한 번만
        this.fileIn = el('input', { type: 'file', accept: '.zip,.json', hidden: true, 'data-autosave': '',
            onchange: () => { const f = this.fileIn.files[0]; this.fileIn.value = ''; if (f) this.openFile(f); } });
        pane.addEventListener('dragover', e => {
            if (!e.dataTransfer.types.includes('Files')) return;
            e.preventDefault();
            this.lightHole(e);
            pane.classList.add('sl-over');
        });
        pane.addEventListener('dragleave', e => { if (!pane.contains(e.relatedTarget)) { pane.classList.remove('sl-over'); this.lightHole(null); } });
        pane.addEventListener('drop', e => this.drop(e));
        this.picIn = el('input', { type: 'file', accept: 'image/*', hidden: true, 'data-autosave': '', onchange: () => { const f = this.picIn.files[0]; this.picIn.value = ''; if (f) this.putImage(f, this.picFor); } });
        this.sizer = new ResizeObserver(() => this.fit());
        this.draft = new Draft(this);
        this.far = new Beyond(this);
        this.crop = new Crop(this);
        this.edit = new Edit(this);
        this.notes = new Notes(this);
        this.dresser = new Dresser(this);
    }

    close() { this.closed = true; this.draft.close(); this.far.close(); this.crop.close(); this.edit.close(); this.notes.close(); this.dresser.close(); this.sizer.disconnect(); this.show?.quit(); closePopover(); }

    load = async () => {
        this.shell = false;
        clear(this.pane, loadingState('슬라이드를 불러오는 중…'));
        try {
            const r = await api.get(`/api/lesson-slides?step=${this.step.id}`);
            this.orphans = this.talk ? [] : r.orphans;   // 차시 없는 슬라이드는 진도표 것
            await this.use(r.slides);
            this.draft.look();
            this.dresser.look();
            this.notes.load();
        } catch (e) {
            if (!this.closed) clear(this.pane, errorState(e.message || String(e), this.load));
        }
    };

    // AI 가 새 판을 만들었을 때: 보던 장을 그대로 두고 새로 그림
    async reload() {
        const id = this.data?.doc.slides[this.at]?.id, r = await api.get(`/api/lesson-slides?step=${this.step.id}`);
        if (this.closed || !r.slides || this.show) return;   // 발표 중이면 끝난 뒤에
        this.at = Math.max(0, r.slides.doc.slides.findIndex(s => s.id === id));
        await this.use(r.slides);
    }

    // ---------------------------------------------------------------- 원고 → 화면
    async use(data) {
        const turn = ++this.turn, was = this.data;
        this.edit.saw(this.data, data);
        this.data = data;
        if (!data) return this.renderEmpty();
        this.at = Math.min(this.at, data.doc.slides.length - 1);
        if (!this.shell) clear(this.pane, loadingState('슬라이드를 그리는 중…'));
        const [math] = await Promise.all([loadMath().then(() => '', e => e.message), this.loadPics()]);
        if (this.closed || turn !== this.turn) return;
        withLook(data.doc.slides, data.doc.look);
        const kept = new Map(), sheets = data.doc.slides.map(s => {   // 안 바뀐 장은 그린 것·잰 것을 다시 씀
            const key = JSON.stringify([s, s.cols.flat().map(x => !!x.src && this.pics.has(x.src.slice(4)))]), old = this.kept.get(key) || { sheet: drawSlide(s, { img: this.pic }) };
            kept.set(key, old);
            return old.sheet;
        });
        const fonts = await loadFonts(sheets);
        await this.weigh(data.doc.slides, [...kept.values()]);
        if (this.closed || turn !== this.turn) return;
        this.kept = kept;
        this.render([...kept.values()].map(k => k.sheet), math || (fonts ? '' : '슬라이드 글꼴을 받지 못해 컴퓨터 글꼴로 보여요. 인터넷에 연결한 뒤 다시 열면 바르게 보여요'));
        if (was && was.rev !== data.rev && this.notes.data?.notes.some(n => n.state === 'found')) this.notes.load();   // 점검에서 찾은 것이 바뀐 장에도 맞는지
    }

    // 디자인을 입힌 장을 재어, 글이 넘치거나 겹치면 그 장은 기본 모양으로. design.over 는 화면에서만 씀 → 발표·저장·인쇄도 같은 모양
    async weigh(slides, kept) {
        const at = slides.map((s, i) => i).filter(i => dressed(slides[i]) && !kept[i].weighed);
        const says = await gaugeSheets(at.map(i => slides[i]), at.map(i => kept[i].sheet));
        at.forEach((i, n) => { kept[i].weighed = says[n]; });
        const ties = await offstage(at.map(i => kept[i].sheet), followers);   // 차례가 빠진 그림. design.tie 도 화면에서만 씀
        at.forEach((i, n) => { kept[i].tie = ties[n]; });
        slides.forEach((s, i) => {
            if (kept[i].tie && s.design) s.design.tie = kept[i].tie;
            if (at.includes(i) && !kept[i].weighed.length && Object.keys(kept[i].tie).length) kept[i].sheet = drawSlide(s, { img: this.pic });
            if (!kept[i].weighed?.length) return;
            s.design.over = true;
            if (at.includes(i)) kept[i].sheet = drawSlide(s, { img: this.pic });
        });
    }

    pic = name => this.pics.get(name) || null;

    async loadPics() {   // 그림은 이름이 곧 내용 지문이라 한 번만 받음
        const names = [...new Set(this.data.doc.slides.flatMap(s => s.cols.flat()).filter(x => x.src).map(x => x.src.slice(4)))];
        await Promise.all(names.filter(n => !this.pics.has(n)).map(async n => {
            try {
                const res = await api.get(`/api/lesson-slides/${this.data.id}/img/${n}`);
                if (n.endsWith('.svg')) return this.pics.set(n, { svg: await res.text() });
                const blob = await res.blob();
                this.pics.set(n, { data: await new Promise((ok, no) => {
                    const r = new FileReader();
                    r.onload = () => ok(r.result);
                    r.onerror = no;
                    r.readAsDataURL(blob);
                }) });
            } catch (e) { /* 다른 PC 에서 이어 쓰면 그림이 없을 수 있음 → 빈 그림 자리로 보임 */ }
        }));
    }

    renderEmpty() {
        this.sizer.disconnect();
        this.shell = false;
        if (this.talk) return clear(this.pane, this.draft.line, el('div.sl-empty', this.gone ? el('p.muted', '슬라이드를 지웠어요') : [el('p.muted', '다 쓰면 여기에 나와요. 고른 자료에 없는 내용은 비워 두거나 (확인 필요) 로 적어요'),
            el('button.btn.small', { type: 'button', title: '쓰던 것까지 지우기 (되돌릴 수 있어요)', onclick: guarded(() => this.busy(() => this.remove(-this.step.id))) }, icon('trash'), '만들지 않기')]));
        clear(this.pane, this.fileIn, this.draft.line, el('div.sl-empty',
            el('ol.sl-steps',
                el('li', el('span', el('b', '교과서 쪽 고르기'), this.pickSay = el('span.muted', '교과서 PDF 를 이 창에 끌어 놓아도 돼요')), this.pickBtn = el('button.btn', { type: 'button', onclick: () => this.book() }, icon('book'), '고르기')),
                el('li', el('span', el('b', 'AI 로 원고 쓰기'), el('span.muted', '고른 쪽의 글과 그림으로 슬라이드를 만들어요')), this.makeBtn = el('button.btn', { type: 'button', onclick: this.draft.open }, icon('ai'), '쓰기'))),
            el('button.btn.ghost', { type: 'button', title: '[⋯ 더 보기 → 원고 저장] 으로 만든 파일(ZIP). 이 창에 끌어 놓아도 돼요', onclick: () => this.fileIn.click() }, icon('folder'), '저장해 둔 슬라이드 파일 열기'),
            this.orphans.length ? el('button.btn', { type: 'button', onclick: e => this.orphanPop(e.currentTarget) }, `차시 없는 슬라이드 ${this.orphans.length}`) : null));
        this.showPick();
    }

    holes = list => list.flatMap(s => s.cols.flat()).filter(x => isHole(x, this.pic)).length;
    fill = guarded(async id => { if (this.talk) { this.picFor = id || this.data.doc.slides.flatMap(s => s.cols.flat()).find(x => isHole(x, this.pic)).id; return this.picIn.click(); } if (this.far.open) this.far.toggle(); this.notes.shut(); await this.crop.at(id); });

    // 교과서 쪽 고르기(book.js). 고른 쪽은 [교과서] 단추에 적어 둠
    book(f) { openBook(this.step, { file: f, onClose: () => { if (!this.closed) { this.crop.forget(); this.showPick(); if (this.data) guarded(() => this.reload())(); } } }); }   // 교과서 이름을 고쳤으면 그림 출처도 새로

    showPick = async () => {
        if (this.talk) return;
        const line = await pickLine(this.step.id).catch(() => '');   // 못 읽어도 슬라이드는 그대로 씀
        if (this.data) { if (this.bookText) this.bookText.textContent = line ? `교과서 ${line}` : '교과서'; return; }
        if (!this.pickBtn) return;   // 첫 창: 쪽을 고르기 전에는 ①이, 고른 뒤에는 ②가 주 단추
        const ready = !!line && !line.includes('책 없음');
        if (line) this.pickSay.textContent = ready ? `${line} 골랐어요` : `전에 고른 ${line}`;
        this.pickBtn.lastChild.textContent = ready ? '다시 고르기' : '고르기';
        this.pickBtn.classList.toggle('primary', !ready);
        this.makeBtn.classList.toggle('primary', ready);
        this.makeBtn.disabled = !ready;
    };

    render(sheets, warn) {
        if (!this.shell) this.frame();
        const { slides, ai } = this.data.doc, kept = [...this.kept.values()];
        kept.forEach((k, i) => {
            k.item ||= this.thumb(k.sheet, slides[i].id);
            k.item.querySelector('.sl-cap b').textContent = i + 1;
            k.item.setAttribute('aria-label', `${i + 1}장 ${slides[i].title}`);
        });
        this.sheets = sheets;
        this.thumbs = kept.map(k => k.item);
        [...this.list.children].filter(n => !this.thumbs.includes(n)).forEach(n => n.remove());
        this.thumbs.forEach((n, i) => { if (this.list.children[i] !== n) this.list.insertBefore(n, this.list.children[i] || null); });   // 자리가 그대로인 장은 건드리지 않음(굴린 자리와 누르던 것이 남게)
        this.checks = kept.map((k, i) => (k.check ||= measure(k.sheet, slides[i].kind)));
        clear(this.warns, ai ? el('div.sl-warn', aiWarn(this)) : null, warn ? el('div.sl-warn', warn) : null);
        if (this.far.data) this.far.render();
        this.flags();
        this.go(this.at);
    }

    thumb(sheet, id) {
        const host = el('div.sl-thumb');
        sheet.style.cssText = `transform: scale(${THUMB / 1920}); transform-origin: 0 0;`;
        isolated(host, SHEET_CSS).append(sheet);
        const n = el('button.sl-item', { type: 'button', onclick: () => this.go(this.thumbs.indexOf(n)) }, host, el('span.sl-cap', el('b'), el('span.sl-flag')));
        this.edit.thumb(n, id);
        return n;
    }

    // 창의 틀. 고칠 때마다 다시 만들지 않음
    frame() {
        const btn = (cls, name, label, title, run) => el(`button.btn.small${cls}`, { type: 'button', title, onclick: e => run(e.currentTarget) }, icon(name), label);
        const job = fn => guarded(async a => { await this.edit.wait; await this.busy(() => fn(a)); });   // 방금 고친 것이 저장된 뒤에
        this.shell = true;
        this.big = el('div.sl-big');
        this.edit.wire(this.big);
        this.bigRoot = isolated(this.big, SHEET_CSS + EDIT_CSS);
        this.bigSheet = null;
        this.stage = el('div.sl-stage', this.big);
        this.look = el('div.sl-look');
        this.note = el('div.sl-note');
        this.count = el('div.sl-count');
        this.warns = el('div.sl-warns');
        this.list = el('div.sl-list', { dataset: { log: '슬라이드 고르기' }, onkeydown: e => {
            const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
            if (d) { e.preventDefault(); this.go(this.at + d, true); }
        } });
        clear(this.pane, this.fileIn, this.picIn,
            el('div.sl-bar',
                btn('.primary', 'play', '발표', '이 장부터 전체 화면으로 (Esc 로 끝)', job(() => this.present())),
                btn('', 'download', '저장', this.talk ? '파워포인트나 발표 파일로 저장' : '교실용 파일이나 파워포인트로 저장', a => savePop(this, a, job)),
                btn('', 'printer', '메모 인쇄', '작은 그림과 발표자 메모', job(async () => (await import('./print.js')).printNotes(this.data.doc, this.pic))),
                this.edit.undoBtn, this.edit.redoBtn,
                el('span.spacer'),
                this.talk ? btn('', 'ai', '다시 쓰기', '부탁을 고치거나 길이를 바꿔 처음부터 다시 써요', a => this.draft.open(a)) : btn('', 'ai', 'AI 원고', '고른 교과서 쪽으로 AI 가 원고를 써요', () => { this.crop.forget(); this.draft.open(); }),
                btn('', 'brush', '디자인', '색 분위기를 고르거나, AI 로 그림까지 입혀요', a => this.dresser.open(a)),
                btn('', 'edit', this.notes.label, '의견을 달면 AI 가 고칠 것을 보여 주고, 고른 것만 바꿔요', () => this.notes.toggle()),
                this.talk ? null : btn('', 'globe', '교과서 밖 추천', '이 차시와 이어지는 바깥 이야기를 출처까지 확인해 보여 줘요', () => { this.crop.shut(); this.notes.shut(); this.far.toggle(); }),
                this.talk ? null : btn('', 'book', this.bookText = el('span', '교과서'), '이 차시에 쓸 교과서 쪽 고르기', () => this.book()),
                el('button.btn.small', { type: 'button', title: '원고 열기·저장, 지난 판, 지우기', onclick: e => this.more(e.currentTarget) }, '⋯ 더 보기')),
            this.draft.line, this.dresser.line, this.warns,
            el('div.sl-body', el('div.sl-side', this.count, this.list, this.edit.foot), el('div.sl-main', this.stage, el('div.sl-under', this.look, this.note)), this.far.box, this.crop.box, this.notes.box));
        this.far.dropOn(this.list, this.edit.takes);
        this.showPick();
        this.sizer.disconnect();
        this.sizer.observe(this.stage);
    }

    more(anchor) {
        const row = (name, label, title, run) => el('button.btn', { type: 'button', title, onclick: () => { closePopover(); run(anchor); } }, icon(name), label);
        openPopover(anchor, { title: '더 보기', width: 260, body: el('div.sl-pick',
            this.talk ? null : row('folder', '원고 열기', '저장해 둔 슬라이드 파일(ZIP)을 새 판으로 (이 창에 끌어 놓아도 돼요)', () => this.fileIn.click()),
            row('save', '원고 저장', '원고와 그림을 ZIP 하나로', guarded(a => this.saveBundle(a))),
            row('history', '지난 판', '전에 열었던 판으로 되돌리기', guarded(a => this.revPop(a))),
            this.orphans.length ? row('slides', `차시 없는 슬라이드 ${this.orphans.length}`, '차시가 지워져 남은 슬라이드', a => this.orphanPop(a)) : null,
            row('trash', '슬라이드 지우기', '슬라이드 지우기 (되돌릴 수 있어요)', guarded(() => this.busy(() => this.remove())))) });
    }

    // 장마다 볼 곳: 그려서 잰 것(넘침·겹침·식 오류) + 원고에서 찾은 것(서버 marks) + 빈 곳
    looks(i) {
        const s = this.data.doc.slides[i], c = this.checks[i];
        const holes = this.holes([s]);
        const mine = this.data.marks.filter(m => m.slide === s.id);
        return { bad: [...(c?.say || []), ...mine.filter(m => m.bad).map(m => m.text)], see: [...mine.filter(m => !m.bad).map(m => m.text),
            ...(s.design?.off ? ['내용이 바뀌어 디자인과 안 맞아요. 이 장은 기본 모양으로 보여요'] : s.design?.over ? [`디자인 자리에 안 맞아 이 장은 기본 모양으로 보여요: ${plainSay(this.kept, i)}`] : []),
            ...(holes ? [`그림 자리 ${holes}곳이 비어 있어요. ${this.talk ? '누르거나 그림 파일을 끌어 놓아 채워요' : '누르면 교과서에서 잘라 넣고, 그림 파일을 끌어 놓아도 돼요'}`] : []),
            ...(c?.sparse && !c.say.length && !s.beyond ? [`내용 자리의 ${Math.round(c.fill * 100)}%만 찼어요. 앞뒤 장과 합칠지 봐 주세요`] : [])] };
    }

    flags() {
        let over = 0, see = 0;
        this.thumbs.forEach((t, i) => {
            const l = this.looks(i), f = t.querySelector('.sl-flag');
            if (l.bad.length) over++; else if (l.see.length) see++;
            const note = this.notes.flag(this.data.doc.slides[i].id);
            f.className = `sl-flag${note ? ' note' : l.bad.length ? ' bad' : l.see.length ? ' see' : ''}`;
            f.textContent = note || (l.bad.length ? '고칠 곳' : l.see.length ? '볼 곳' : '');
            t.title = [...l.bad, ...l.see].join('\n');
        });
        clear(this.count, el('b', `${this.thumbs.length}장`), over ? el('span.bad', `고칠 곳 ${over}장`) : null, see ? el('span', `볼 곳 ${see}장`) : null);
    }

    go(i, focus = false) {
        const { doc } = this.data;
        this.at = Math.min(Math.max(i, 0), doc.slides.length - 1);
        this.thumbs.forEach((t, k) => { t.classList.toggle('on', k === this.at); t.tabIndex = k === this.at ? 0 : -1; });
        this.thumbs[this.at].scrollIntoView({ block: 'nearest' });
        if (focus) this.thumbs[this.at].focus({ preventScroll: true });
        this.showBig();
        this.crop.redraw();
        this.notes.redraw();
        const l = this.looks(this.at), s = doc.slides[this.at], holes = this.holes(doc.slides);
        clear(this.look, holes && !this.crop.open ? el('button.btn.small', { type: 'button', onclick: () => this.fill() }, icon('pic'), `빈 그림 ${holes}곳 채우기`) : null,
            this.data.marks.some(m => m.slide === s.id && m.seen) && dressed(s) ? el('button.btn.small', { type: 'button', title: '그림이 내용과 맞는 것을 봤어요. 숫자가 바뀌면 다시 알려 줘요', onclick: () => this.edit.save([{ op: 'design', slide: s.id, value: 'seen' }]) }, icon('check'), '그림 맞아요') : null,
            this.data.marks.some(m => m.slide === s.id && m.odd) ? el('button.btn.small', { type: 'button', title: '직접 확인한 숫자예요. 다시 알리지 않아요', onclick: guarded(async () => { await this.edit.wait; await this.use((await api.post(`/api/slide-talk/${this.data.id}/okay`, { slide: s.id })).slides); }) }, icon('check'), '숫자 맞아요') : null,
            l.bad.map(t => el('span.bad', t)), l.see.map(t => el('span', t)));
        if (s.beyond) clear(this.note, this.far.note(s));
        else clear(this.note, el('b', '메모'), el('p', s.note ? rich(s.note) : '적어 둔 메모가 없어요'), el('span.spacer'),
            el('button.btn.small', { type: 'button', 'aria-label': '메모 고치기', title: '발표자 메모 고치기', onclick: e => this.edit.openField('note', e.currentTarget) }, icon('edit')));
    }

    // 가운데 큰 장. slide 를 주면 아직 저장하지 않은 모습(crop.js 가 자른 그림을 얹어 봄)
    showBig(slide = null, img = this.pic) {
        this.bigRoot.querySelector('.sheet')?.remove();
        this.bigSheet = slide ? drawSlide(slide, { img }) : this.sheets[this.at].cloneNode(true);
        this.bigRoot.append(this.bigSheet);
        this.edit.dress(this.bigSheet);
        this.fit();
    }

    fit() {
        if (!this.bigSheet) return;
        const k = Math.min(this.stage.clientWidth / 1920, this.stage.clientHeight / 1080);
        if (!k) return;
        Object.assign(this.big.style, { width: `${1920 * k}px`, height: `${1080 * k}px` });
        this.bigSheet.style.cssText = `transform: scale(${k}); transform-origin: 0 0;`;
    }

    // ---------------------------------------------------------------- 끌어 놓기
    holeAt(e) { return e?.composedPath().find(n => n.classList?.contains('fig') && n.dataset.id) || null; }

    lightHole(e) {
        const n = this.holeAt(e);
        if (n === this.lit) return;
        if (this.lit) this.lit.style.outline = '';
        if (n) n.style.outline = '8px solid #2B6CB0';
        this.lit = n;
    }

    drop(e) {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.stopPropagation();
        const hole = this.holeAt(e), f = e.dataTransfer.files[0];
        this.lightHole(null);
        this.pane.classList.remove('sl-over');
        if (!f) return;
        const pic = /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name);
        if (this.talk && !pic) return toast('여기에는 그림 파일만 놓을 수 있어요', 'error');
        if (isPdf(f)) return this.book(f);
        if (!pic) return this.openFile(f);
        if (!hole) return toast(this.data ? '그림은 가운데 큰 장의 그림 자리에 놓아 주세요' : '슬라이드를 먼저 만든 뒤 그림을 넣어 주세요', 'error');
        this.putImage(f, hole.dataset.id);
    }

    // ---------------------------------------------------------------- 저장이 일어나는 일
    // 판이 어긋나면(409) 새로 불러옴
    async write(run) {
        try {
            return await run();
        } catch (e) {
            if (e.status === 409) await this.load();
            throw e;
        }
    }

    openFile = guarded(f => this.busy(async () => {
        const r = await this.write(async () => api.postBytes('/api/lesson-slides/open', { step: this.step.id, rev: this.data?.rev ?? null }, await bytesOf(f)));
        this.at = 0;
        await this.use(r.slides);
        toast([`슬라이드 ${r.slides.doc.slides.length}장을 열었어요`, ...r.said].join('. '), 'info', r.said.length ? 9000 : 3500);
    }));

    putImage = guarded((f, item) => this.busy(async () => {
        const r = await this.write(async () => api.postBytes('/api/lesson-slides/image', { id: this.data.id, item, rev: this.data.rev }, await bytesOf(f)));
        await this.use(r.slides);
        toast('그림을 넣었어요', 'info', 5000, { action: this.edit.undoAct() });
    }));

    async revert(to, quiet = false) {
        const r = await this.write(() => api.post(`/api/lesson-slides/${this.data.id}/revert`, { to, rev: this.data.rev }));
        await this.use(r.slides);
        if (!quiet) toast('그 판으로 되돌렸어요');
    }

    async remove(id = this.data.id) {
        const r = await api.del(`/api/lesson-slides/${id}`);
        this.gone = true;
        this.at = 0;
        await this.use(null);
        undoToast('슬라이드를 지웠어요', r.undo, () => { this.gone = false; return this.closed ? null : this.load(); });
    }

    revPop = async anchor => {
        const { revs } = await api.get(`/api/lesson-slides/${this.data.id}/revs`);
        const rows = revs.map(r => el('div.sl-rev', el('b', `${r.rev}번째`), el('span', `${whenLabel(r.at)} · ${r.why} · ${r.n}장`),
            r.rev === this.data.rev ? el('span.muted', '지금 판')
                : el('button.btn.small', { type: 'button', onclick: guarded(() => this.busy(async () => { closePopover(); await this.revert(r.rev); })) }, '되돌리기')));
        openPopover(anchor, { title: '지난 판', body: el('div.sl-revs', rows), width: 400 });
    };

    orphanPop(anchor) {
        const rows = this.orphans.map(o => el('div.sl-rev', el('b', o.title || '이름 없음'), el('span', `${whenLabel(o.updated_at)} · ${o.n}장`),
            el('button.btn.small', { type: 'button', disabled: !!this.data, title: this.data ? '이 차시에는 이미 슬라이드가 있어요' : '이 차시의 슬라이드로 씀',
                onclick: guarded(() => this.busy(async () => { closePopover(); await api.post(`/api/lesson-slides/${o.id}/attach`, { step: this.step.id }); await this.load(); })) }, '이 차시에 붙이기'),
            el('button.btn.small', { type: 'button', onclick: guarded(() => this.busy(async () => {
                closePopover();
                const r = await api.del(`/api/lesson-slides/${o.id}`);
                await this.load();
                undoToast(`${josa(`'${o.title || '이름 없음'}'`, '을')} 지웠어요`, r.undo, () => (this.closed ? null : this.load()));
            })) }, '지우기')));
        openPopover(anchor, { title: '차시 없는 슬라이드', body: el('div.sl-revs', rows), width: 460 });
    }

    playNow = guarded(async onEnd => { if (this.data && !this.closed) await this.present(onEnd); });

    // ---------------------------------------------------------------- 발표·파일
    async present(onEnd = null) {
        if (this.data.doc.ai && !this.told && !await askConfirm({ title: '확인이 필요한 원고예요', message: aiWarn(this), ok: '확인하고 발표' })) return;
        this.told = true;   // 이 창을 열어 둔 동안 한 번만
        const sheets = this.data.doc.slides.map(s => drawSlide(s, { img: this.pic, ids: false }));
        this.show = present(sheets, { at: this.at, onEnd: last => { this.show = null; if (this.closed) return; if (onEnd) return onEnd(); this.draft.look(); this.go(last, true); } });
    }

    async saveBundle(anchor) {
        const save = guarded(plain => this.busy(async () => {
            closePopover();
            const res = await api.get(`/api/lesson-slides/${this.data.id}/bundle${plain ? '?plain=1' : ''}`);
            download(await res.blob(), fileName(this.data.title || this.step.title, ' 원고.zip'));
        }));
        if (!cutsIn(this.data.doc)) return save(false);
        openPopover(anchor, { title: '교과서 그림도 넣을까요', width: 340, body: el('div.sl-pick',
            el('button.btn', { type: 'button', onclick: () => save(false) }, '그림 넣어서 (내 다른 PC)'),
            el('button.btn', { type: 'button', onclick: () => save(true) }, '교과서 그림 빼고 (다른 선생님)'),
            el('p.muted', '빼고 저장해도 자른 자리는 남아, 같은 교과서가 있으면 [넣기]만 눌러 채워요')) });
    }
}
