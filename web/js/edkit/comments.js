// 댓글로 고치기 (2026-12-28, 선생님 "클릭해서 댓글 달고 댓글 단 부분만 보도록 / 예전 클로드에서 슬라이드 편집하던 것 처럼") — 편집기 공통.
// 흐름: [댓글]을 켬 → 고칠 곳을 누름 → 그 옆 작은 칸에 적고 Enter → AI 가 그곳만 보고 고침 → 바뀐 낱말을 견주어 보고 [넣기].
// 여러 곳에 달아 두고 [모두 고치기]도 됨(차례로 하나씩). 댓글은 이 화면에만 있고 파일에는 안 들어감(닫으면 사라짐).
// 참고할 파일·폴더는 댓글마다 [참고 자료]에서 고름(commentrefs.js — 고르는 목록은 앱 공통 부품 refpick.js).
// 어디를 골랐는지·글 읽기·넣기·자리 그리기는 편집기 몫(host): 한글 views/hwpcomment.js, 엑셀 views/xlsxcomment.js.
//   host = { wrap, area(굴리는 칸), hint(위 한 줄 안내), docName(), name(targets), items(targets) → [{ text, where, around }], piece(targets) → [글],
//            rect(targets) → 화면 사각형 | null, put(댓글, texts) → 되돌리기 함수, redraw(), focus(), alive(), reveal(targets),
//            (있으면) label(target) 견주기 앞에 붙일 칸 이름, extra(targets) 서버에 더 보낼 것, check(targets, 옛 글, 새 글) → { texts, note } 넣어도 되는지 }
import { api } from '../api.js';
import { el, toast, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { wordDiff } from './textdiff.js';
import { createRefs, usedRefs } from './commentrefs.js';

const MAX_ITEMS = 200, MAX_TEXT = 4000, MAX_ALL = 14000;   // desk/docfix.py 와 같음 (모두 합친 글자 수는 화면에서만)

export class Comments {
    constructor(host) {
        this.h = host;
        this.on = false;
        this.list = [];
        this.no = 0;
        this.open = null;   // 열린 댓글
        this.refSeen = new Map();   // 이 문서에서 참고했던 파일
        this.queue = Promise.resolve();
        this.place = this.place.bind(this);
        this.away = this.away.bind(this);
        host.wrap.addEventListener('keydown', e => {   // 문서에서 Esc = 댓글 끝내기 (칸 안 Esc 는 칸만 닫음)
            if (this.on && e.key === 'Escape' && !e.isComposing && this.h.area.contains(e.target)) { e.preventDefault(); e.stopPropagation(); this.toggle(false); }
        }, true);
    }

    // ---- 켜고 끄기 ----
    toggle(on = !this.on) {
        this.on = !!on;
        this.h.wrap.classList.toggle('commenting', this.on);
        if (!this.on) this.shut();
        this.drawStrip();
        this.h.redraw();
        this.h.focus();
    }

    // 문서 위 한 줄: 지금 무엇을 하면 되는지 + 모아서 할 일
    drawStrip() {
        this.strip?.remove();
        this.strip = null;
        const n = s => this.list.filter(c => c.state === s).length;
        const drafts = n('draft'), done = this.list.filter(c => c.state === 'done' || c.state === 'fail').length, run = n('wait') + n('run');
        if (!this.on && !done && !run) return;
        const b = (t, tip, fn, cls = '') => el(`button.btn.small${cls}`, { type: 'button', title: tip, onclick: guarded(fn) }, t);
        this.strip = el('div.ed-cmt-strip', icon('comment'),
            el('span', { role: 'status' }, run ? `AI 가 ${run}곳을 고치는 중이에요` : this.on ? this.h.hint : 'AI 가 고친 곳이 있어요'),
            el('span.sp'),
            drafts > 1 ? b(`모두 고치기 ${drafts}`, '적어 둔 댓글을 차례로 AI 에게 보내요', () => this.sendAll()) : null,
            done ? b(`고친 곳 보기 ${done}`, 'AI 가 고친 글을 견주어 보고 넣어요', () => this.next()) : null,
            this.on ? b('댓글 끝내기', '보통 고치기로 돌아가기 (Esc). 달아 둔 댓글은 남아요', () => this.toggle(false)) : null);
        this.h.area.before(this.strip);
    }

    // ---- 댓글 달기 ----
    start(targets) {
        if (!targets?.length) return;
        const same = this.list.find(c => JSON.stringify(c.targets) === JSON.stringify(targets));
        if (same) return this.show(same);
        if (targets.length > MAX_ITEMS) return toast(`한 댓글에는 ${MAX_ITEMS}곳까지예요. 조금 나눠서 골라 주세요.`);
        const c = { n: ++this.no, targets, say: '', state: 'draft', before: [] };
        this.list.push(c);
        this.show(c);
    }

    drop(c) {
        for (const f of c.refs?.picked() || []) this.refSeen.set(f.path, f);
        this.list = this.list.filter(x => x !== c);
        if (this.open === c) this.closeBox();
        this.refresh();
    }

    refresh() { if (this.h.alive()) { this.drawStrip(); this.h.redraw(); } }

    next() {
        const c = this.list.find(x => (x.state === 'done' || x.state === 'fail') && x !== this.open) || this.open;
        if (c) { this.h.reveal(c.targets); requestAnimationFrame(() => this.show(c)); }
    }

    // ---- AI 에게 ----
    sendAll() { this.shut(); for (const c of this.list.filter(x => x.state === 'draft' && x.say.trim())) this.send(c); }

    send(c) {
        const say = c.say.trim();
        if (!say) return;
        const all = this.h.items(c.targets), sum = all.reduce((n, x) => n + x.text.length, 0);
        if (all.some(x => x.text.length > MAX_TEXT) || sum > MAX_ALL) {
            c.err = '고른 글이 길어서 한 번에 못 고쳐요. 고칠 부분만 끌어서 댓글을 달아 주세요.';
            c.state = 'fail';
            return this.changed(c);
        }
        c.state = 'wait'; c.err = '';
        c.refs?.fold();
        this.changed(c);
        this.queue = this.queue.then(() => this.run(c, say)).catch(() => {});   // 한 번에 하나씩 (CLI 는 한 줄로만 됨)
    }

    async run(c, say) {
        if (!this.list.includes(c) || !this.h.alive()) return;
        c.state = 'run';
        const old = this.h.piece(c.targets), sent = JSON.stringify(old);
        try {
            const r = await api.post('/api/ai/docfix', { doc: this.h.docName(), say, items: this.h.items(c.targets), before: c.before, files: c.refs?.paths() || [], ...this.h.extra?.(c.targets) });
            if (!this.h.alive() || !this.list.includes(c)) return;
            if (JSON.stringify(this.h.piece(c.targets)) !== sent) throw new Error('고치는 사이 이 부분의 글이 바뀌었어요. [다시 고치기]를 눌러 주세요.');
            const last = c.before[c.before.length - 1]?.texts;   // 더 고치기에서 AI 가 안 보낸 곳은 앞에 고친 글 그대로
            const texts = old.map((t, i) => r.items.find(x => x.i === i)?.text ?? last?.[i] ?? t);
            const chk = this.h.check?.(c.targets, old, texts) || { texts, note: '' };
            Object.assign(c, { state: 'done', texts: chk.texts, old, note: [r.note, chk.note].filter(Boolean).join(' '), model: r.model, used: r.refs || [], said: say, say: '' });
        } catch (e) {
            if (!this.h.alive()) return;
            Object.assign(c, { state: 'fail', err: e.message || String(e) });
        }
        this.changed(c);
    }

    changed(c) {
        if (this.open === c) this.show(c);
        this.refresh();
    }

    // 고친 글을 더 고쳐 달라고
    again(c) {
        if (c.state === 'done') c.before = [...c.before, { say: c.said, texts: c.texts }].slice(-3);
        this.send(c);
    }

    put(c) {
        const texts = c.texts.map((t, i) => (t === c.old[i] ? null : t));
        let undo;
        try { undo = this.h.put(c, texts); } catch (e) {
            Object.assign(c, { state: 'fail', err: `넣지 못했어요: ${e.message || e}` });
            return this.changed(c);
        }
        this.drop(c);
        this.h.focus();
        toast('고친 글을 넣었어요.', 'ok', 8000, { action: { label: '되돌리기', onClick: undo } });
    }

    // 문서가 바뀐 뒤 편집기가 부름: 자리를 옮긴 targets, 그 글을 직접 고쳤으면 edited, 자리가 없어졌으면 null
    moved(c, r) {
        if (!r) { if (!c.say && c.state !== 'done') return this.drop(c); Object.assign(c, { gone: true, state: 'fail', err: '댓글을 단 곳이 문서에서 없어졌어요.' }); return this.changed(c); }
        c.targets = r.targets;
        if (r.edited && c.state === 'done') { Object.assign(c, { state: 'fail', say: c.said, before: [], err: '그사이 이 부분의 글을 고치셨어요. 다시 고치면 지금 글로 해요.' }); this.changed(c); }
    }

    // ---- 작은 칸 ----
    show(c) {
        this.closeBox();
        this.open = c;
        const busy = c.state === 'wait' || c.state === 'run', done = c.state === 'done';
        const ta = busy || c.gone ? null : el('textarea.ed-cmt-say', { rows: done ? 1 : 2, value: c.say, 'aria-label': '댓글',
            placeholder: done ? '더 고칠 말이 있으면 적으세요' : '어떻게 고칠까요? 예: 더 짧게, 존댓말로, 날짜를 12월 30일로' });
        const go = () => { c.say = ta.value; if (!c.say.trim()) return ta.focus(); this.again(c); };
        if (ta) c.refs ||= createRefs({ about: () => `${this.h.docName().replace(/\.\w+$/, '')} ${c.say || c.said || ''}`.trim(), recent: () => this.refsBefore(c) });
        const btn = (t, tip, fn, cls = '') => el(`button.btn.small${cls}`, { type: 'button', title: tip, onclick: guarded(fn) }, t);
        const same = done && c.texts.every((t, i) => t === c.old[i]);
        const send = ta && btn(done ? '더 고치기' : c.state === 'fail' ? '다시 고치기' : '고치기', 'AI 가 이곳만 보고 고쳐요 (Enter, 줄 바꿈은 Shift+Enter)', go, done && !same ? '' : '.primary');
        const box = this.box = el('div.ed-cmt', { role: 'dialog', 'aria-label': `댓글 ${c.n}` },
            el('div.ed-cmt-head', icon('comment'), el('b', c.gone ? `댓글 ${c.n}` : this.h.name(c.targets)),
                el('button.ed-find-x', { type: 'button', title: '닫기 (Esc)', 'aria-label': '닫기', onclick: () => this.shut() }, '×')),
            done ? el('p.ed-cmt-said', c.said) : null,
            done && !same ? el('div.ed-cmt-diff', c.texts.map((t, i) => (t === c.old[i] ? null : diffNode(...[c.old[i], t].map(this.h.shown || String), c.texts.length > 1 ? this.h.label?.(c.targets[i]) : '')))) : null,
            same ? el('p.ed-cmt-note', c.note || '바꿀 곳이 없다고 해요.') : null,
            done && !same && c.note ? el('p.ed-cmt-note', `확인할 점: ${c.note}`) : null,
            done ? usedRefs(c.used) : null,
            busy ? el('p.ed-cmt-wait', { role: 'status' }, el('span.spin', { 'aria-hidden': 'true' }), '고치는 중… 그동안 다른 곳에 댓글을 달아도 돼요.') : null,
            c.state === 'fail' ? el('p.ed-cmt-note.err', { role: 'alert' }, c.err) : null,
            ta, ta ? c.refs.panel : null,
            el('div.ed-cmt-row', btn(c.state === 'draft' ? '지우기' : '댓글 지우기', '이 댓글 없애기 (문서 글은 그대로)', () => { this.drop(c); this.h.focus(); }, '.ghost'), ta ? c.refs.button : null, el('span.sp'),
                send, done && !same ? btn('넣기', '고친 글을 문서에 넣기 (되돌리기 한 번으로 돌아가요)', () => this.put(c), '.primary') : null));
        ta?.addEventListener('input', () => { c.say = ta.value; grow(ta); });
        box.addEventListener('keydown', e => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyS') return;   // 저장은 여기서도
            e.stopPropagation();   // 칸 안 글쇠가 문서를 고치지 않게
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Escape') { e.preventDefault(); this.shut(); }
            else if (e.key === 'Enter' && !e.shiftKey && e.target === ta) { e.preventDefault(); if (done && !ta.value.trim()) return; guarded(go)(); }
        });
        for (const ev of ['mousedown', 'pointerdown', 'wheel']) box.addEventListener(ev, e => e.stopPropagation(), { passive: true });
        if (ta) c.refs.dropOn(box);
        this.h.wrap.append(box);
        this.place();
        this.grown = new ResizeObserver(() => this.settle());   // 참고 자료 목록이 펼쳐지면 자리를 다시 잡음
        this.grown.observe(box);
        this.h.area.addEventListener('scroll', this.place, { passive: true });
        document.addEventListener('pointerdown', this.away, true);
        if (ta) { grow(ta); this.place(); ta.focus({ preventScroll: true }); } else box.querySelector('button')?.focus({ preventScroll: true });
        this.refresh();
    }

    // 고른 곳을 가리지 않게: 아래 → 위 → 오른쪽 → 왼쪽 차례로 들어가는 자리
    place() {
        const box = this.box;
        if (!box) return;
        const w = this.h.wrap.getBoundingClientRect(), a = this.h.area.getBoundingClientRect(), r = this.open.gone ? null : this.h.rect(this.open.targets);
        const bw = box.offsetWidth, bh = box.offsetHeight, gap = 8;
        const lo = { x: a.left + 4, y: a.top + 4 }, hi = { x: a.right - bw - 16, y: a.bottom - bh - 4 };
        const fit = (v, x, y) => Math.max(x, Math.min(v, y));
        let x = hi.x, y = lo.y;
        if (r) {
            x = fit(r.left, lo.x, hi.x); y = fit(r.bottom + gap, lo.y, hi.y);
            if (r.bottom + gap > hi.y) {
                if (r.top - gap - bh >= lo.y) y = r.top - gap - bh;
                else if (r.right + gap <= hi.x) { x = r.right + gap; y = fit(r.top, lo.y, hi.y); }
                else if (r.left - gap - bw >= lo.x) { x = r.left - gap - bw; y = fit(r.top, lo.y, hi.y); }
            }
        }
        Object.assign(box.style, { left: `${x - w.left}px`, top: `${y - w.top}px` });
    }

    // 칸이 커져 고른 곳을 덮으면 문서를 그만큼 밀어 올림 (낮은 노트북 화면). 손으로 굴릴 때는 안 함
    settle() {
        this.place();
        const r = this.box && !this.open.gone && this.h.rect(this.open.targets);
        if (!r) return;
        const b = this.box.getBoundingClientRect(), a = this.h.area.getBoundingClientRect();
        if (b.top >= r.bottom || b.bottom <= r.top || b.left >= r.right || b.right <= r.left) return;
        const up = Math.min(r.bottom + 8 - b.top, r.top - a.top - 8);
        if (up > 0) { this.h.area.scrollTop += up; this.place(); }
    }

    away(e) {   // 문서의 딴 곳을 누르면 닫음 (적던 글은 댓글에 남음). 다른 메뉴·알림을 누를 때는 그대로
        if (this.box && !this.box.contains(e.target) && this.h.area.contains(e.target)) this.shut();
    }

    // 앞 댓글에서 고른 자료: 목록 맨 위에 보이기만 하고 체크는 선생님이
    refsBefore(c) {
        for (const x of this.list) if (x !== c && x.refs) for (const f of x.refs.picked()) this.refSeen.set(f.path, f);
        return [...this.refSeen.values()];
    }

    closeBox() {
        this.grown?.disconnect();
        this.box?.remove();
        this.box = this.open = null;
        this.h.area.removeEventListener('scroll', this.place);
        document.removeEventListener('pointerdown', this.away, true);
    }

    shut() {
        const c = this.open;
        this.closeBox();
        if (c && c.state === 'draft' && !c.say.trim()) this.list = this.list.filter(x => x !== c);   // 아무것도 안 적은 댓글은 없앰
        this.refresh();
        if (c) this.h.focus();
    }

    dispose() { this.closeBox(); this.strip?.remove(); this.list = []; }
}

function grow(ta) { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 140)}px`; }

function diffNode(a, b, label) {
    const at = label ? el('span.ed-cmt-at', label) : null;
    if (!b) return el('div.ed-cmt-one', at, el('del', a), el('span.muted', ' (지움)'));
    const d = wordDiff(a, b);
    if (d.length === 2 && d[0].k && d[1].k) return el('div.ed-cmt-one', at, el('del', a), ' → ', el('ins', b));   // 통째로 바뀐 숫자·짧은 글
    return el('div.ed-cmt-one', at, d.map(p => (p.k ? el(p.k, p.t) : p.t)));
}

// 댓글 번호표에 쓸 모양: 적는 중 · 고치는 중 · 고침 나옴 · 못 함
export const PIN = { draft: ['', '적어 둔 댓글'], wait: ['…', '차례를 기다려요'], run: ['…', '고치는 중'], done: ['✓', '고친 글이 나왔어요'], fail: ['!', '못 고쳤어요'] };
