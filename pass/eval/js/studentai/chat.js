import { h, clear } from '../dom.js';
import { showModal } from '../modal.js';
import { countChars } from '../sheet.js';
import { guardPaste, guardCopy, noticeBar } from '../guard.js';
import { AI_NOTE, aiItems, usedTotal, nextNumber } from './rules.js';
import { backTotal, qLabels, applyQuestions, marksOf } from './questions.js';

// 학생 AI 모듈(D5)의 화면: 어떤 수행평가의 AI 블록이든 이 한 곳에서 그린다(D1 blocks/ai.js 를 옮김).
// 학생이 AI 에게 묻고, 그 질문(프롬프트)이 평가 대상이다. 질문 횟수는 평가 전체(모든 AI 블록 합), 번호 n 도 평가 전체에서 차례대로.
// 기록 모양(늘 같음): 질문 {r:'me', t, n, at 보낸 시각, ms 쓰는 데 걸린 시간, pa 붙여넣기 시도, big 긴 입력}, 답 {r:'ai', t, n, wait?}.
// 이 기록은 교사가 '확인할 것'으로 보는 참고용이고 감점 근거가 아니다.
// 거절·돌려준 질문은 {rej, back} 표시가 붙고 Q 번호에서 빠진다(rules.js). 돌려준 횟수는 한도(aiExtra)가 늘어난 것이라 한도를 다시 읽는다.
// 질문은 ctx.askAI(itemId, 질문, {n, ms, pa, big}) 로 클라우드에 올라가고 데스크 AI 가 답을 단다. 한도·글자 수는 클라우드 규칙이 지킨다 — 여기는 안내와 1차 막기.
// askAI 가 던진 오류에 kept === false 면 질문이 전달되지 않은 것(횟수를 쓰지 않음), kept === true 면 전달됐지만 답이 아직 없는 것
// → 답 자리에 '기다리는 중'을 두고 [답 다시 확인](ctx.checkAI(n))으로 나중에 받는다.
export function mount(item, ctx) {
    const cur = { t0: 0, pa: 0, big: 0 }; // 지금 쓰는 질문의 기록
    const note = noticeBar();
    const log = h('div', { class: 'ai-log', role: 'log', 'aria-live': 'polite' });
    if (item.noCopy) guardCopy(log);
    const ta = h('textarea', {
        class: 'ai-ta', rows: 3, maxlength: item.qMax, placeholder: item.ph || 'AI 에게 물어볼 것을 쓰세요', 'aria-label': 'AI 에게 질문', spellcheck: 'false',
    });
    const cnt = h('span', { class: 'ai-cnt' });
    const left = h('span', { class: 'ai-left' });
    const send = h('button', { type: 'button', class: 'btn primary', onClick: ask }, '질문 보내기');
    const done = h('div', { class: 'ai-done' },
        // 풀이를 종이에 쓰는 평가(AI 칸만 있음)에는 갈 정리 칸이 없음
        h('p', null, ctx.onlyAi ? '질문을 모두 썼어요. 받은 힌트로 활동지에 이어서 풀어 보세요.' : '질문을 모두 썼어요. 이제 AI 와 나눈 내용을 바탕으로 자기 말로 정리해 보세요.'),
        ctx.onlyAi ? null : h('button', { type: 'button', class: 'btn primary', onClick: () => ctx.jumpNext(item.id) }, '정리 칸으로 ▼'),
        ctx.aiLimit && !ctx.readOnly ? h('button', { type: 'button', class: 'btn ghost ai-more', onClick: (e) => moreLimit(e.target) }, '🔄 선생님이 질문을 더 주셨으면 눌러요') : null);
    const guard = item.noPaste ? guardPaste(ta, {
        onPaste: () => { cur.pa++; ctx.noteTrace('pa'); },
        onBig: () => { cur.big++; ctx.noteTrace('big'); },
        notice: note.show,
    }) : null;
    ta.addEventListener('input', () => {
        if (!cur.t0 && ta.value) cur.t0 = Date.now();
        if (!ta.value) cur.t0 = 0;
        paintInput();
    });

    let pending = false; // AI 답을 기다리는 동안은 다음 질문을 못 보냄
    // 질문 횟수는 평가 전체라 AI 칸이 여럿이면 다른 칸의 '남은 횟수'도 같이 고쳐 그린다
    const views = ctx.aiViews || (ctx.aiViews = []);
    const others = () => views.forEach((f) => { if (f !== paint) f(); });
    const remain = () => Math.max(0, item.limit - usedTotal(ctx.sheet, ctx.answersRef()));
    function paintInput() {
        const n = countChars(ta.value);
        const lack = item.qMin && n < item.qMin ? ` · ${item.qMin}자 이상 쓰세요` : '';
        cnt.textContent = `${n}/${item.qMax}자${lack}`;
        const off = remain() <= 0 || ctx.readOnly;
        send.disabled = off || pending || n < Math.max(1, item.qMin);
        ta.disabled = off;
    }
    function paint() {
        const a = ctx.get(item.id);
        clear(log);
        if (!a.log.length) log.appendChild(h('p', { class: 'ai-empty' }, '궁금한 것을 물어보면 AI 가 힌트를 줘요. 답을 대신 써 주지는 않아요.'));
        const labels = qLabels(ctx.sheet, ctx.answersRef());
        a.log.forEach((m) => {
            const mine = m.r === 'me' ? m : a.log.find((x) => x.r === 'me' && x.n === m.n) || {};
            const off = !!(mine.rej || mine.back);
            const who = m.r === 'ai' ? (mine.rej ? '안내' : 'AI')
                : mine.back ? '나의 질문 · 횟수에 안 셈' : mine.rej ? '나의 질문 · 받지 않은 질문' : `${labels.has(m.n) ? `Q${labels.get(m.n)} · ` : ''}나의 질문`;
            const box = h('div', { class: `ai-msg ${m.r}${m.wait ? ' wait' : ''}${off ? ' off' : ''}` }, h('span', { class: 'ai-who' }, who), h('p', null, m.t));
            if (m.wait && ctx.checkAI && Number.isInteger(m.n) && !ctx.readOnly) {
                const btn = h('button', { type: 'button', class: 'btn ghost ai-recheck', onClick: () => recheck(m, btn) }, '🔄 답 다시 확인');
                box.appendChild(btn);
            }
            log.appendChild(box);
        });
        const back = backTotal(ctx.sheet, ctx.answersRef());
        const used = usedTotal(ctx.sheet, ctx.answersRef());
        left.textContent = `질문 ${used - back}/${item.limit - back}번 사용${item.minAsk ? ` · 최소 ${item.minAsk}번` : ''}${ctx.aiCount > 1 ? ' (모든 AI 칸 합)' : ''}`;
        done.classList.toggle('on', remain() <= 0);
        paintInput();
        log.scrollTop = log.scrollHeight;
    }
    // 데스크 AI 답이 늦게 온 질문: 한 번 더 읽어 와서 답 자리를 채운다
    async function recheck(m, btn) {
        btn.disabled = true;
        btn.textContent = '확인 중…';
        let r = null;
        try { r = await ctx.checkAI(m.n); } catch (e) { r = null; }
        if (r && r.back) await growLimit(1);
        const b = ctx.get(item.id);
        if (r && typeof r.a === 'string') {
            ctx.set(item.id, { ...b, log: b.log.map((x) => (x.n !== m.n ? x : x.r === 'me' ? { ...x, ...marksOf(r) } : { r: 'ai', t: r.a, n: m.n })) });
            ctx.saveNow();
        } else {
            note.show('아직 답이 오지 않았어요. 조금 뒤에 다시 눌러 보세요.');
        }
        paint();
        others();
    }
    // 횟수를 돌려받은 뒤 늘어난 한도를 읽어 모든 AI 칸에. 못 읽으면 add 만큼만 늘려 둠(진짜 한도는 클라우드 규칙이 지킴)
    async function growLimit(add) {
        let total = 0;
        try { const r = ctx.aiLimit ? await ctx.aiLimit() : null; total = r ? r.n + r.extra : 0; } catch (e) { total = 0; }
        if (!total) total = item.limit + add;
        for (const it of aiItems(ctx.sheet)) it.limit = Math.max(it.limit, total);
    }
    // 클라우드에 있는 질문으로 번호·대화를 다시 맞춤(다른 태블릿에서 보낸 질문이 있을 때) → 됐으면 true
    async function resync() {
        if (!ctx.loadQuestions) return false;
        try {
            const next = applyQuestions(ctx.sheet, ctx.answersRef(), await ctx.loadQuestions());
            for (const it of aiItems(ctx.sheet)) ctx.set(it.id, next[it.id]);
            await growLimit(0);
            return true;
        } catch (e) { return false; }
    }
    // 선생님이 자리표에서 질문을 더 줬는지 다시 읽음(D4). 한도가 늘었으면 모든 AI 칸의 한도를 같이 고침.
    async function moreLimit(btn) {
        if (btn) btn.disabled = true;
        let r = null;
        try { r = await ctx.aiLimit(); } catch (e) { r = null; }
        if (btn) btn.disabled = false;
        const total = r ? r.n + r.extra : 0;
        if (!r || total <= item.limit) { note.show(r ? '아직 더 받은 질문이 없어요. 선생님께 말해 보세요.' : '확인하지 못했어요. 인터넷을 확인해 주세요.'); return; }
        for (const it of aiItems(ctx.sheet)) it.limit = total;
        note.show(`질문을 ${total - backTotal(ctx.sheet, ctx.answersRef())}번까지 할 수 있어요.`);
        paint();
        others();
    }
    async function ask() {
        const q = ta.value.trim();
        if (!q || remain() <= 0 || countChars(q) < item.qMin) return;
        if (!ctx.get(item.id).ack) {
            const ok = await showModal({
                title: '질문을 보낼까요?',
                body: h('div', null, h('p', null, '보낸 질문은 고칠 수 없어요.'),
                    h('p', null, `질문은 모두 ${item.limit - backTotal(ctx.sheet, ctx.answersRef())}번까지 할 수 있고, 지금 보내면 1번을 써요.`)),
                buttons: [{ label: '더 고쳐 쓸게요', value: false, kind: 'ghost' }, { label: '보내기', value: true, kind: 'primary' }],
            });
            if (!ok) return;
            ctx.set(item.id, { ...ctx.get(item.id), ack: true });
        }
        const sent = { at: Date.now(), ms: cur.t0 ? Date.now() - cur.t0 : 0, pa: cur.pa, big: cur.big };
        cur.t0 = 0; cur.pa = 0; cur.big = 0;
        ta.value = '';
        if (guard) guard.resync();
        pending = true;
        let reply = null;
        let wait = false;
        let n = 0;
        for (let tries = 0; !reply; tries++) {
            // n = 평가 전체에서 몇 번째 질문인지. 클라우드는 이 번호로 질문을 기록하고(한도는 규칙이 지킴) 데스크 AI 의 답을 기다린다.
            n = nextNumber(ctx.sheet, ctx.answersRef());
            const rec = { r: 'me', t: q, n, ...sent };
            const a = ctx.get(item.id);
            ctx.set(item.id, { ...a, log: [...a.log, rec], used: a.used + 1 });
            paint();
            others();
            try {
                reply = ctx.askAI ? await ctx.askAI(item.id, q, { n, ms: rec.ms, pa: rec.pa, big: rec.big }, ctx.saveNow) : '아직 AI 가 연결되지 않았어요. 선생님께 물어보세요.';
                if (typeof reply === 'string') reply = { a: reply }; // 미리보기의 가짜 답은 글
            } catch (e) {
                if (e && e.kept === false) {
                    // 질문이 선생님께 전달되지 않음 → 질문 횟수를 쓰지 않은 것으로 되돌림
                    const b = ctx.get(item.id);
                    ctx.set(item.id, { ...b, log: b.log.filter((m) => m !== rec), used: Math.max(0, b.used - 1) });
                    // 그 번호를 다른 태블릿에서 이미 썼으면 번호를 맞춰 다시 보냄
                    if (e.kind === 'taken' && tries < 2 && await resync() && remain() > 0) continue;
                    ta.value = q; // 쓰던 글을 돌려 줌
                    if (guard) guard.resync();
                    cur.t0 = Date.now() - rec.ms;
                    cur.pa = rec.pa; cur.big = rec.big;
                    pending = false;
                    note.show(e.kind === 'taken' && remain() <= 0 ? '다른 태블릿에서 이미 질문을 모두 썼어요.' : e.message || '질문을 보내지 못했어요. 다시 보내 보세요.');
                    paint();
                    others();
                    return;
                }
                reply = { a: e && e.message ? e.message : 'AI 가 지금은 답하지 못해요. 잠시 뒤에 다시 해 보세요.' };
                wait = !!(e && e.kind === 'noanswer');
            }
        }
        if (reply.back) await growLimit(1);
        const b = ctx.get(item.id);
        const log = b.log.map((m) => (m.r === 'me' && m.n === n ? { ...m, ...marksOf(reply) } : m));
        ctx.set(item.id, { ...b, log: [...log, { r: 'ai', t: String(reply.a), n, ...(wait ? { wait: true } : {}) }] });
        pending = false;
        ctx.saveNow();
        paint();
        others();
    }
    views.push(paint);
    paint();
    return h('div', { class: 'ai' },
        item.goal ? h('div', { class: 'ai-goal' }, h('b', null, '과제 목표 '), item.goal) : null,
        h('p', { class: 'ai-role' }, `🤖 ${AI_NOTE}`),
        log, done,
        h('div', { class: 'ai-in' }, ta, note.el, h('div', { class: 'ai-act' }, h('span', { class: 'ai-meta' }, left, cnt), send)));
}
