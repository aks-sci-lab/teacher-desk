import { h, clear } from '../dom.js';

// AI 질문 칸: D1 은 화면만. 실제 답은 ctx.askAI(itemId, 질문) 이 열리면(D5) 받아 온다.
export function mount(item, ctx) {
    const log = h('div', { class: 'ai-log', role: 'log', 'aria-live': 'polite' });
    const ta = h('textarea', { class: 'ai-ta', rows: 2, maxlength: 600, placeholder: item.ph || 'AI 에게 물어볼 것을 쓰세요', 'aria-label': 'AI 에게 질문' });
    const left = h('span', { class: 'ai-left' });
    const send = h('button', { type: 'button', class: 'btn primary', onClick: ask }, '질문 보내기');
    function remain() { return Math.max(0, item.limit - ctx.get(item.id).used); }
    function paint() {
        const a = ctx.get(item.id);
        clear(log);
        if (!a.log.length) log.appendChild(h('p', { class: 'ai-empty' }, '궁금한 것을 물어보면 AI 가 힌트를 줘요. 답을 대신 써 주지는 않아요.'));
        a.log.forEach((m) => log.appendChild(h('div', { class: `ai-msg ${m.r}` }, h('span', { class: 'ai-who' }, m.r === 'me' ? '나' : 'AI'), h('p', null, m.t))));
        left.textContent = `남은 질문 ${remain()}번`;
        send.disabled = remain() <= 0 || ctx.readOnly;
        ta.disabled = send.disabled;
        log.scrollTop = log.scrollHeight;
    }
    async function ask() {
        const q = ta.value.trim();
        if (!q || remain() <= 0) return;
        const a = ctx.get(item.id);
        const log1 = [...a.log, { r: 'me', t: q }];
        ctx.set(item.id, { log: log1, used: a.used + 1 });
        ta.value = '';
        paint();
        send.disabled = true;
        let reply;
        try {
            reply = ctx.askAI ? await ctx.askAI(item.id, q) : '아직 AI 가 연결되지 않았어요. 선생님께 물어보세요.';
        } catch (e) {
            reply = 'AI 가 지금은 답하지 못해요. 잠시 뒤에 다시 해 보세요.';
        }
        const b = ctx.get(item.id);
        ctx.set(item.id, { log: [...b.log, { r: 'ai', t: String(reply) }], used: b.used });
        paint();
    }
    paint();
    return h('div', { class: 'ai' }, log, h('div', { class: 'ai-in' }, ta, h('div', { class: 'ai-act' }, left, send)));
}
