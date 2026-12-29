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
// opts: {answers, trace, submittedAt, meta, onChange(answers), askAI(itemId,q,rec), checkAI(n), submit(payload), readOnly, code(위 막대에 늘 보일 인증코드),
//        paged(기본 켬), startStep, onStep(i)}
// paged: 한 화면에 활동(문항) 카드 하나씩, 아래 [← 이전] ○/전체 [다음 →]. [다음]·[이전]을 누를 때 onStep 으로 바로 저장(선생님 12-16
//        "한 화면에 한 문항씩, 다음으로 넘어갈 때 저장, 이전 문항으로 돌아가기, 몇 번째/전체 표시"). 끄면 예전처럼 한 쪽에 모두(종이 활동지 미리보기).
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
        askAI: opts.askAI, checkAI: opts.checkAI, aiLimit: opts.aiLimit, loadQuestions: opts.loadQuestions, saveNow: opts.saveNow || (() => {}), onlyAi: order.length > 0 && order.every((i) => i.kind === 'ai'), aiCount: allItems(sheet).filter((i) => i.kind === 'ai').length, submit: opts.submit || (async () => ({ at: Date.now() })),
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
            const si = steps.findIndex((g) => g.some((x) => x.contains(el)));
            if (paged && si >= 0 && si !== cur) go(si, true);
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
    const paged = opts.paged !== false;
    const steps = [];   // 한 화면에 하나씩 보일 활동 카드 묶음(쪽을 넘어 차례대로). 제목 없는 [제출하기] 카드는 마지막 문항과 같은 화면에
    const pages = sheet.pages.map((p, pi) => h('section', { class: 'page' },
        sheet.pages.length > 1 ? h('h2', { class: 'page-h' }, `${pi + 1}쪽${p.per ? ` · ${p.per}` : ''}`) : null,
        h('div', { class: 'acts' }, p.acts.map((a, ai, arr) => {
            const wide = paged || wideAct(arr, ai);
            const art = h('article', { class: `act${wide ? ' wide' : ''}` },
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
            const submitOnly = !a.t && a.items.length && a.items.every((i) => i.kind === 'submit');
            if (submitOnly && steps.length) steps[steps.length - 1].push(art); else steps.push([art]);
            return art;
        }))));

    const head = h('header', { class: 'banner' },
        h('h1', null, sheet.title),
        sheet.subject || opts.meta ? h('p', { class: 'banner-meta' }, [sheet.subject, opts.meta].filter(Boolean).join(' · ')) : null,
        sheet.intro ? h('p', { class: 'banner-intro' }, sheet.intro) : null);
    const bar = h('div', { class: 'topbar' }, h('strong', { class: 'topbar-t' }, sheet.title), opts.code ? h('span', { class: 'topbar-code' }, `코드 ${opts.code}`) : null, prog, save);
    const notice = h('p', { class: 'topnote', role: 'alert' }); // 마감 1분 전 알림(있을 때만 위 막대 아랫줄에)

    // ---- 한 화면에 하나씩: 아래 넘기기 줄 ----
    let cur = 0;
    const prevB = h('button', { type: 'button', class: 'btn ghost step-prev', onClick: () => go(cur - 1) }, '← 이전');
    // 마지막 화면에서는 [다음 →] 자리가 [📨 제출하기](선생님 12-16 시뮬레이션: 제출 단추가 글 아래로 밀려 안 보였음)
    const onSubmitStep = () => cur === steps.length - 1 && !!ctx.submitBtn && steps[cur].some((x) => x.contains(ctx.submitBtn));
    const nextB = h('button', { type: 'button', class: 'btn primary step-next', onClick: () => (onSubmitStep() && ctx.doSubmit ? ctx.doSubmit() : go(cur + 1)) }, '다음 →');
    function paintNext() {
        const sub = onSubmitStep();
        nextB.hidden = cur === steps.length - 1 && !sub;
        nextB.textContent = sub ? (ctx.state.submittedAt ? '📨 다시 제출' : '📨 제출하기') : '다음 →';   // 폰 폭에서 두 줄이 되지 않게 짧게
        nextB.disabled = sub ? !!ctx.submitBtn.disabled : false;
        nextB.classList.toggle('is-submit', sub);
    }
    ctx.onSubmitPaint = paintNext;
    const count = h('span', { class: 'step-count', 'aria-live': 'polite' });
    const fill = h('span', { class: 'step-fill' });
    const nav = h('nav', { class: 'stepnav', 'aria-label': '문항 넘기기' }, prevB, h('span', { class: 'step-mid' }, count, h('span', { class: 'step-bar' }, fill)), nextB);
    function go(i, quiet) {
        if (!paged || !steps.length) return;
        const next = Math.max(0, Math.min(steps.length - 1, i));
        if (next !== cur && opts.onStep) opts.onStep(next);   // 넘길 때마다 바로 저장
        cur = next;
        steps.forEach((g, k) => g.forEach((x) => { x.hidden = k !== cur; }));
        for (const pg of pages) pg.hidden = !steps[cur].some((x) => pg.contains(x));
        head.hidden = cur > 0;   // 제목·안내는 첫 화면에만(아래 칸을 넓게)
        count.textContent = `${cur + 1} / ${steps.length}`;
        fill.style.width = `${Math.round(((cur + 1) / steps.length) * 100)}%`;
        prevB.disabled = cur === 0;
        paintNext();
        if (!quiet && typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, 0);
        fitSoon();
    }
    // 글쓰기 칸 높이를 화면에 맞춤(선생님 12-16 "입력 칸 크기를 정해놓지 말고 높이를 페이지 크기에 맞춰"):
    // 이 화면의 서술 칸을 정한 줄 수로 먼저 놓고, 화면 아래까지 남는 높이를 칸 수만큼 나눠 더함(폰·태블릿 세로/가로 모두).
    // 쓰는 중(칸에 커서가 있을 때)에는 키보드가 올라와도 칸이 줄었다 늘었다 하지 않게 다시 맞추지 않음.
    let fitRaf = 0;
    function fitTall() {
        if (!paged || !steps.length || typeof window === 'undefined' || !window.innerHeight) return;
        const tas = steps[cur].flatMap((x) => [...x.querySelectorAll('textarea.lines-ta')]);
        if (!tas.length) return;
        for (const ta of tas) ta.style.height = '';
        // 이 화면 카드의 아래 끝 ~ 아래 넘기기 줄 위(여백 16px)까지가 남는 높이
        const bottom = Math.max(...steps[cur].map((x) => x.getBoundingClientRect().bottom)) + (window.scrollY || 0);
        const extra = window.innerHeight - (nav.isConnected ? nav.offsetHeight : 0) - 16 - bottom;
        if (extra > 8) for (const ta of tas) ta.style.height = `${ta.offsetHeight + Math.floor(extra / tas.length)}px`;
    }
    function fitSoon() {
        if (typeof window === 'undefined' || !window.requestAnimationFrame) { fitTall(); return; }
        cancelAnimationFrame(fitRaf);
        fitRaf = requestAnimationFrame(fitTall);
    }
    const onResize = () => { const a = document.activeElement; if (!(a && a.tagName === 'TEXTAREA')) fitSoon(); };

    root.textContent = '';
    root.append(bar, head, ...pages);
    if (paged && steps.length > 1) { root.append(nav); root.classList.add('paged'); } else root.classList.remove('paged');
    go(Number.isInteger(opts.startStep) ? opts.startStep : 0, true);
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
    if (paged && typeof window !== 'undefined' && window.addEventListener) window.addEventListener('resize', onResize);

    return {
        getAnswers: () => cleanAnswers(sheet, answers),
        getTrace: () => cleanTrace(trace),
        destroy() { document.removeEventListener('visibilitychange', onVis); if (typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('resize', onResize); },
        ctx,
        jumpTo: ctx.jumpTo,
        step: () => cur,
        go,
        setSaveStatus(text, kind) { save.textContent = text; save.setAttribute('data-k', kind || ''); },
        setNotice(text) { notice.textContent = text || ''; bar.classList.toggle('noted', !!text); if (text) bar.appendChild(notice); else notice.remove(); },
        setSubmitted(at) { ctx.state.submittedAt = at || 0; if (ctx.onSubmittedChange) ctx.onSubmittedChange(); },
    };
}
