import { h } from './dom.js';
import { ANSWER_KINDS, allItems, blankAnswer, blankTrace, cleanAnswers, cleanTrace, progress, statusOf } from './sheet.js';
import * as info from './blocks/info.js';
import * as lines from './blocks/lines.js';
import * as choice from './blocks/choice.js';
import * as scale from './blocks/scale.js';
import * as table from './blocks/table.js';
import * as sort from './blocks/sort.js';
import * as photo from './blocks/photo.js';
import * as draw from './blocks/draw.js';
import * as ai from './studentai/index.js';
import * as submit from './blocks/submit.js';

export const BLOCKS = { info, lines, choice, scale, table, sort, photo, draw, ai, submit };
const STATE_TXT = { empty: '', partial: '쓰는 중', done: '✓ 완료' };

// 두 칸으로 놓을 때 짝이 없는 카드가 옆을 비우지 않게: 넓은 카드 사이에 끼인 홀수 줄의 마지막 카드는 한 줄 전체로.
const isWide = (a) => a.items.some((i) => i.wide || i.kind === 'submit');
export function wideAct(acts, idx) {
    if (isWide(acts[idx])) return true;
    let start = idx;
    while (start > 0 && !isWide(acts[start - 1])) start--;
    let end = idx;
    while (end < acts.length - 1 && !isWide(acts[end + 1])) end++;
    return (end - start + 1) % 2 === 1 && idx === end;
}

// 쪽 JSON(normalizeSheet 거친 것)을 root 안에 그린다. 학생 화면과 D3 작업대 미리보기가 같이 쓴다.
// opts: {answers, trace, submittedAt, meta, onChange(answers), askAI(itemId,q,rec), checkAI(n), submit(payload), readOnly}
export function mountSheet(root, sheet, opts = {}) {
    const saved = cleanAnswers(sheet, opts.answers || {});
    const answers = {};
    for (const it of allItems(sheet)) {
        const blank = blankAnswer(it);
        if (blank !== null) answers[it.id] = saved[it.id] !== undefined ? saved[it.id] : blank;
    }
    const trace = opts.trace ? cleanTrace(opts.trace) : blankTrace();
    const order = allItems(sheet).filter((i) => ANSWER_KINDS.includes(i.kind));
    const badges = new Map();
    const itemOf = new Map(allItems(sheet).map((i) => [i.id, i]));
    const prog = h('span', { class: 'prog', role: 'status' });
    const save = h('span', { class: 'savestate' });
    const ctx = {
        sheet, readOnly: !!opts.readOnly, state: { submittedAt: opts.submittedAt || 0 },
        askAI: opts.askAI, checkAI: opts.checkAI, aiLimit: opts.aiLimit, aiCount: allItems(sheet).filter((i) => i.kind === 'ai').length, submit: opts.submit || (async () => ({ at: Date.now() })),
        get: (id) => answers[id],
        set(id, v) {
            answers[id] = v;
            const b = badges.get(id);
            if (b) paintBadge(b, itemOf.get(id), v);
            paintProg();
            if (opts.onChange) opts.onChange(answers);
        },
        answersRef: () => answers,
        traceRef: () => trace,
        // 붙여넣기 시도(pa)·긴 입력(big) 같은 쪽 전체 기록을 하나 더한다
        noteTrace(kind, n = 1) { trace[kind] = (trace[kind] || 0) + n; if (opts.onChange) opts.onChange(answers); },
        jumpNext(id) { const i = order.findIndex((x) => x.id === id); if (order[i + 1]) ctx.jumpTo(order[i + 1].id); },
        jumpTo(id) {
            const el = root.querySelector(`[data-id="${id}"]`);
            if (!el) return;
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('flash');
            setTimeout(() => el.classList.remove('flash'), 1400);
        },
        afterSubmit() { if (opts.onSubmitted) opts.onSubmitted(ctx.state.submittedAt); },
    };

    function paintBadge(b, it, v) {
        const st = statusOf(it, v);
        b.textContent = STATE_TXT[st];
        b.setAttribute('data-st', st);
    }
    function paintProg() {
        const p = progress(sheet, answers);
        prog.textContent = `${p.done}/${p.total} 문항`;
        prog.classList.toggle('all', p.total > 0 && p.done === p.total);
    }

    let no = 0;
    const pages = sheet.pages.map((p, pi) => h('section', { class: 'page' },
        sheet.pages.length > 1 ? h('h2', { class: 'page-h' }, `${pi + 1}쪽${p.per ? ` · ${p.per}` : ''}`) : null,
        h('div', { class: 'acts' }, p.acts.map((a, ai, arr) => {
            const wide = wideAct(arr, ai);
            return h('article', { class: `act${wide ? ' wide' : ''}` },
                a.t ? h('h3', { class: 'act-t' }, a.t) : null,
                a.d ? h('p', { class: 'act-d' }, a.d) : null,
                a.items.map((it) => {
                    const answerable = ANSWER_KINDS.includes(it.kind);
                    const n = answerable ? ++no : 0;
                    const badge = answerable ? h('span', { class: 'blk-state' }) : null;
                    if (badge) { badges.set(it.id, badge); paintBadge(badge, it, answers[it.id]); }
                    const body = BLOCKS[it.kind].mount(it, ctx);
                    return h('section', { class: `blk k-${it.kind}`, 'data-id': it.id },
                        it.ask || answerable ? h('header', { class: 'blk-h' },
                            n ? h('span', { class: 'blk-no' }, String(n)) : null,
                            h('h4', { class: 'blk-ask' }, it.ask || `${n}번`), badge) : null,
                        body);
                }));
        }))));

    const head = h('header', { class: 'banner' },
        h('h1', null, sheet.title),
        sheet.subject || opts.meta ? h('p', { class: 'banner-meta' }, [sheet.subject, opts.meta].filter(Boolean).join(' · ')) : null,
        sheet.intro ? h('p', { class: 'banner-intro' }, sheet.intro) : null);
    const bar = h('div', { class: 'topbar' }, h('strong', { class: 'topbar-t' }, sheet.title), prog, save);

    root.textContent = '';
    root.append(bar, head, ...pages);
    paintProg();

    // 화면을 벗어난 횟수·시간(다른 앱·탭으로 나갔다 온 것). 쓰는 도중 기록이라 답과 따로 저장한다.
    let hiddenAt = 0;
    const onVis = () => {
        if (typeof document === 'undefined') return;
        if (document.visibilityState === 'hidden') hiddenAt = Date.now();
        else if (hiddenAt) {
            trace.away += 1;
            trace.awayMs += Date.now() - hiddenAt;
            hiddenAt = 0;
            if (opts.onChange) opts.onChange(answers);
        }
    };
    if (!opts.readOnly) document.addEventListener('visibilitychange', onVis);

    return {
        getAnswers: () => cleanAnswers(sheet, answers),
        getTrace: () => cleanTrace(trace),
        destroy() { document.removeEventListener('visibilitychange', onVis); },
        ctx,
        jumpTo: ctx.jumpTo,
        setSaveStatus(text, kind) { save.textContent = text; save.setAttribute('data-k', kind || ''); },
        setSubmitted(at) { ctx.state.submittedAt = at || 0; if (ctx.onSubmittedChange) ctx.onSubmittedChange(); },
    };
}
