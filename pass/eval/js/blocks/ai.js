import { h, clear } from '../dom.js';
import { showModal } from '../modal.js';
import { countChars } from '../sheet.js';
import { guardPaste, guardCopy, noticeBar } from '../guard.js';

// AI 대화 과제: 학생이 AI 에게 묻고, 그 질문(프롬프트)이 평가 대상이다.
// 질문마다 {at 보낸 시각, ms 쓰는 데 걸린 시간, pa 붙여넣기 시도, big 긴 입력}을 남긴다(교사가 '확인할 것'으로 보는 참고 기록).
// 질문은 ctx.askAI(itemId, 질문, {n, ms, pa, big}) 로 클라우드에 기록되고(D2), 선생님 AI 의 답은 D5 가 채운다. 한도·글자 수는 클라우드 규칙도 지킨다 — 여기는 안내와 1차 막기.
// askAI 가 던진 오류에 kept === false 면 질문이 전달되지 않은 것(횟수를 쓰지 않음), kept === true 면 전달됐지만 답이 없는 것.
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
        h('p', null, '질문을 모두 썼어요. 이제 AI 와 나눈 내용을 바탕으로 자기 말로 정리해 보세요.'),
        h('button', { type: 'button', class: 'btn primary', onClick: () => ctx.jumpNext(item.id) }, '정리 칸으로 ▼'));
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
    const remain = () => Math.max(0, item.limit - ctx.get(item.id).used);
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
        a.log.forEach((m) => log.appendChild(h('div', { class: `ai-msg ${m.r}` }, h('span', { class: 'ai-who' }, m.r === 'me' ? '나의 질문' : 'AI'), h('p', null, m.t))));
        const used = a.used;
        left.textContent = `질문 ${used}/${item.limit}번 사용${item.minAsk ? ` · 최소 ${item.minAsk}번` : ''}`;
        done.classList.toggle('on', remain() <= 0);
        paintInput();
        log.scrollTop = log.scrollHeight;
    }
    async function ask() {
        const q = ta.value.trim();
        if (!q || remain() <= 0 || countChars(q) < item.qMin) return;
        if (!ctx.get(item.id).ack) {
            const ok = await showModal({
                title: '질문을 보낼까요?',
                body: h('div', null, h('p', null, '보낸 질문은 고칠 수 없어요.'),
                    h('p', null, `질문은 모두 ${item.limit}번까지 할 수 있고, 지금 보내면 1번을 써요.`)),
                buttons: [{ label: '더 고쳐 쓸게요', value: false, kind: 'ghost' }, { label: '보내기', value: true, kind: 'primary' }],
            });
            if (!ok) return;
            ctx.set(item.id, { ...ctx.get(item.id), ack: true });
        }
        const a = ctx.get(item.id);
        const rec = { r: 'me', t: q, at: Date.now(), ms: cur.t0 ? Date.now() - cur.t0 : 0, pa: cur.pa, big: cur.big };
        ctx.set(item.id, { ...a, log: [...a.log, rec], used: a.used + 1 });
        cur.t0 = 0; cur.pa = 0; cur.big = 0;
        ta.value = '';
        if (guard) guard.resync();
        pending = true;
        paint();
        let reply;
        try {
            // rec.n = 몇 번째 질문인지. 클라우드는 이 번호로 질문을 기록하고(한도는 규칙이 지킴) 선생님 AI 의 답을 기다린다.
            reply = ctx.askAI ? await ctx.askAI(item.id, q, { n: a.used + 1, ms: rec.ms, pa: rec.pa, big: rec.big }) : '아직 AI 가 연결되지 않았어요. 선생님께 물어보세요.';
        } catch (e) {
            if (e && e.kept === false) {
                // 질문이 선생님께 전달되지 않음 → 질문 횟수를 쓰지 않은 것으로 되돌리고 쓰던 글을 돌려 줌
                const b = ctx.get(item.id);
                ctx.set(item.id, { ...b, log: b.log.filter((m) => m !== rec), used: Math.max(0, b.used - 1) });
                ta.value = q;
                if (guard) guard.resync();
                cur.t0 = rec.at - rec.ms;
                pending = false;
                note.show(e.message || '질문을 보내지 못했어요. 다시 보내 보세요.');
                paint();
                return;
            }
            reply = e && e.message ? e.message : 'AI 가 지금은 답하지 못해요. 잠시 뒤에 다시 해 보세요.';
        }
        const b = ctx.get(item.id);
        ctx.set(item.id, { ...b, log: [...b.log, { r: 'ai', t: String(reply) }] });
        pending = false;
        paint();
    }
    paint();
    return h('div', { class: 'ai' },
        item.goal ? h('div', { class: 'ai-goal' }, h('b', null, '과제 목표 '), item.goal) : null,
        item.role ? h('p', { class: 'ai-role' }, `🤖 ${item.role}`) : null,
        log, done,
        h('div', { class: 'ai-in' }, ta, note.el, h('div', { class: 'ai-act' }, h('span', { class: 'ai-meta' }, left, cnt), send)));
}
