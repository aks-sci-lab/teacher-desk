// AI 채팅창 '🤖 맡은 일' 카드 (에이전트 AG2·AG3, 2026-12-26, 개발 중 기능): 여러 일을 한 번에 시키면 할 일 카드를 한 장씩 보여 줌.
// - 일정·할 일: 처음엔 아무것도 안 고른 채. 고르고 [고른 것 넣기 (N)] → 줄마다 [되돌리기] (선생님 12-11 "카드가 여러개면 선택하도록")
// - 쪽지·결석계·증·문서: 지금 채팅 카드 그대로. 누르기 전에는 쓰기 칸·양식을 열지 않음(ctx.hold)
// - 서버(desk/agent.py)는 읽고 카드만 만들고, 넣기는 여기서 원래 화면과 같은 API 로. 넣은 것·뺀 것은 '한 일'(/api/agent/step)에 적음
import { api } from './api.js';
import { el, clear } from './ui.js';
import { emit } from './shell.js';
import { on } from './bus.js';
import { setAnswer } from './aidock-md.js';
import './aidock-agentlog.js';   // 채팅창 머리의 '🤖 한 일' 단추

const MARK = { running: '✱', done: '✓', error: '⚠' };
const MADE = { event: ['/api/events', '📅'], todo: ['/api/todos', '✔'] };
const EVERY = 1000, LIMIT = 300;   // 1초마다, 길어도 5분
const wait = ms => new Promise(r => setTimeout(r, ms));
const day = iso => {
    const d = new Date(`${iso}T00:00:00`);
    return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
};

export function agentCard(plan, ctx, actionCard) {
    const steps = el('ul.agent-steps');
    const status = el('div.dock-card-status', { role: 'status' }, '무엇을 할지 나누는 중…');
    const out = el('div.agent-out');
    const halt = el('button.btn.small', { type: 'button', hidden: true }, '그만');
    const node = el('div.dock-card.agent-card', el('div.agent-line', el('div.dock-card-title', '🤖 맡은 일'), halt), steps, status, out);
    const fail = msg => { halt.hidden = true; status.classList.add('err'); status.textContent = msg; ctx.done(`🤖 ${msg}`); ctx.scroll(); };
    (async () => {
        const { id } = await api.post('/api/agent/start', { ask: plan.ask, item_id: plan.item_id ?? null });
        halt.hidden = false;
        halt.onclick = async () => {
            halt.disabled = true;
            status.textContent = '지금 묻는 것이 끝나면 멈춰요…';
            await api.post('/api/agent/stop', { id }).catch(e => { halt.disabled = false; status.textContent = e.message; });
        };
        const run = await follow(id, r => { drawSteps(steps, r); ctx.scroll(); });
        if (run.state === 'error') return fail(run.note || '하다가 멈췄어요.');
        halt.hidden = true;
        status.textContent = run.state === 'stopped' ? run.note || '멈췄어요.' : '';
        if (run.state === 'stopped') return ctx.done(`🤖 ${status.textContent}`);
        drawResult(out, run, ctx, actionCard);
        const log = node.closest('.dock-log');   // 카드가 길어도 첫 줄부터 보이게
        if (log) log.scrollTop += node.getBoundingClientRect().top - log.getBoundingClientRect().top - 16;
    })().catch(e => fail(e.message || String(e)));
    return node;
}

async function follow(id, show) {
    let miss = 0;
    for (let i = 0; i < LIMIT; i++) {
        try {
            const r = await api.get(`/api/agent/run?id=${id}`);
            miss = 0;
            show(r);
            if (r.state !== 'running') return r;
        } catch (e) {
            if (++miss >= 5) throw e;   // 잠깐 끊긴 것은 넘김
        }
        await wait(EVERY);
    }
    throw new Error('시간이 오래 걸려 기다리기를 멈췄어요. 다시 부탁해 주세요.');
}

const isCard = s => s.args?.kind === s.tool;
const drawSteps = (box, run) => clear(box, run.steps.filter(s => !isCard(s) && (s.tool !== 'ai' || s.state === 'running')).map(s => el(`li.${s.state}`, `${MARK[s.state] || '✓'} ${s.label}`, s.result ? el('small', ` · ${s.result}`) : null)));

function drawResult(out, run, ctx, actionCard) {
    const cards = run.steps.filter(isCard);
    const said = run.answer && el('div.dock-text');
    if (said) setAnswer(said, run.answer);
    const puts = cards.filter(s => MADE[s.tool]);
    clear(out, said, puts.length ? putList(puts, ctx) : null,
        cards.filter(s => !MADE[s.tool]).map(s => el('div.agent-other', actionCard(s.args, { ...ctx, hold: true,
            done: text => { api.post('/api/agent/step', { step: s.id, state: 'done' }).catch(() => {}); ctx.done(text); } }))),
        run.note ? el('p.dock-card-hint', run.note) : null,
        !cards.length && !run.answer ? el('p', '카드로 만들 일을 찾지 못했어요. 나누어 다시 말해 주세요.') : null);
    ctx.done(['🤖 ' + (run.answer || '맡은 일을 카드로 준비했어요.'), ...cards.map(s => `- ${s.label}`)].join('\n'));
}

// ---------------------------------------------------------------- 일정·할 일 고르기
function putList(puts, ctx) {
    const one = puts.length === 1;   // 한 장이면 고르는 칸 없이 [넣기] 하나
    const status = el('div.dock-card-status', { role: 'status' });
    const go = el('button.btn.primary.small', { type: 'button' });
    const all = el('input', { type: 'checkbox' });
    let busy = false;
    const rows = puts.map(s => putRow(s, { one, ctx, changed: () => { if (!busy) status.textContent = ''; sync(); } }));
    const open = () => rows.filter(r => !r.added());
    const picked = () => open().filter(r => one || r.box.checked);
    const sync = () => {
        const n = picked().length;
        go.textContent = one ? '넣기' : `고른 것 넣기 (${n})`;
        go.disabled = busy || !n;
        go.hidden = !open().length;
        all.disabled = busy || !open().length;
        all.checked = !!open().length && n === open().length;
    };
    all.onchange = () => { open().forEach(r => { r.box.checked = all.checked; }); sync(); };
    go.onclick = async () => {
        const list = picked();
        busy = true;
        sync();
        status.classList.remove('err');
        status.textContent = '넣는 중…';
        let ok = 0;
        for (const r of list) if (await r.put()) ok++;   // 하나가 안 돼도 나머지는 넣음
        if (!one) for (const r of open()) if (!list.includes(r)) r.skip();
        busy = false;
        const bad = list.length - ok;
        status.classList.toggle('err', !!bad);
        status.textContent = `${ok ? `✅ ${ok}개 넣었어요.` : ''}${bad ? ` ${bad}개는 못 넣었어요. 빨간 줄을 봐 주세요.` : ''}`.trim();
        if (ok) { emit('data-changed'); ctx.done(`✅ 넣음: ${list.filter(r => r.added()).map(r => r.name()).join(' · ')}`); }
        sync();
    };
    sync();
    return el('div.agent-puts', one ? null : el('label.check.agent-all', all, el('span', '모두 고르기')), rows.map(r => r.node), el('div.dock-card-btns', go), status);
}

function putRow(step, { one, ctx, changed }) {
    const p = step.args, isEvent = step.tool === 'event';
    const [path, icon] = MADE[step.tool];
    const text = el('input', { type: 'text', value: p.text || '', maxLength: 300, 'aria-label': '내용' });
    const date = el('input', { type: 'date', value: p.date || '', 'aria-label': '날짜' });
    const end = el('input', { type: 'date', value: p.end_date || '', 'aria-label': '끝 날짜' });
    const time = el('input', { type: 'time', value: p.time || '', 'aria-label': '시각' });
    const kind = el('select', { 'aria-label': '종류' }, el('option', { value: 'event', selected: p.event_kind !== 'deadline' }, '일정'),
        el('option', { value: 'deadline', selected: p.event_kind === 'deadline' }, '마감'));
    const box = el('input', { type: 'checkbox', onchange: changed });
    const title = el('span.agent-what');
    const note = el('div.agent-note', { role: 'status' });
    const undo = el('button.btn.small', { type: 'button', hidden: true }, '되돌리기');
    const fields = el('div.agent-fields', { hidden: true }, text, el('div.dock-card-row', date, isEvent ? end : null, time, isEvent ? kind : null));
    const fix = el('button.btn.small', { type: 'button', 'aria-expanded': 'false', onclick: () => openFields(fields.hidden) }, '고치기');
    const row = el('div.agent-row', el('div.agent-line', el('label.check', one ? null : box, title), undo, fix),
        p.warn?.length ? el('ul.dock-card-warn', p.warn.map(w => el('li', `⚠ ${w}`))) : null, fields, note);
    let made = null;

    const openFields = on => { fields.hidden = !on; fix.setAttribute('aria-expanded', String(on)); fix.textContent = on ? '접기' : '고치기'; };
    const when = () => `${date.value ? day(date.value) : ''}${isEvent && end.value > date.value ? `~${day(end.value)}` : ''}${time.value ? ` ${time.value}` : ''}`.trim();
    const name = () => `${when()} ${text.value.trim()}`.trim();
    const drawTitle = () => clear(title, `${icon} `, el('b', text.value.trim() || '(내용 없음)'), el('small', ` ${[when() || (isEvent ? '날짜 없음' : ''),
        isEvent ? (kind.value === 'deadline' ? '마감' : '일정') : '할 일', p.item_id ? '받은 자료에서' : ''].filter(Boolean).join(' · ')}`));
    fields.addEventListener('input', drawTitle);
    fields.addEventListener('change', drawTitle);
    drawTitle();
    if (isEvent && !p.date) openFields(true);   // 날짜를 모르면 처음부터 채울 칸을 보여 줌

    const say = (msg, bad = false) => { note.textContent = msg; row.classList.toggle('bad', bad); };
    const values = () => {
        if (!text.value.trim()) throw new Error('내용을 적어 주세요.');
        const v = { text: text.value.trim(), date: date.value || null, time: time.value || null };
        if (p.item_id) v.item_id = p.item_id;
        if (!isEvent) return { ...v, origin: 'ai' };
        if (!date.value) throw new Error('날짜를 골라 주세요.');
        return { ...v, end_date: end.value > date.value ? end.value : null, kind: kind.value,
            category: kind.value === 'deadline' ? '제출·마감' : (p.category === '제출·마감' ? '참고' : p.category || '참고') };
    };
    const state = () => {
        row.classList.toggle('added', !!made);
        box.disabled = !!made;
        undo.hidden = !made;
        fix.hidden = !!made;
        if (made) openFields(false);
    };
    let deaf = null;   // 넣은 동안만 '한 일' 팝업에서 되돌린 알림을 들음
    const undone = () => {
        deaf?.();
        made = deaf = null;
        box.checked = false;
        say('↩ 되돌렸어요.');
        ctx.done(`↩ 되돌림: ${name()}`);
        state();
        changed();
    };
    undo.onclick = async () => {
        undo.disabled = true;
        try {
            await api.post('/api/agent/undo', { step: step.id });
            emit('data-changed');
            undone();
        } catch (e) { say(e.message, true); }
        undo.disabled = false;
    };
    return {
        node: row, box, name, added: () => !!made,
        async put() {
            try {
                made = await api.post(path, values());
                say('✅ 넣었어요.');
            } catch (e) {
                say(e.message, true);
                openFields(true);
                return false;
            }
            state();
            deaf = on('agent-undone', id => { if (id === step.id) undone(); });
            // '한 일'에 못 적으면 [되돌리기]가 안 되므로 알려 줌 (넣은 것은 그대로)
            await api.post('/api/agent/step', { step: step.id, state: 'added', made_id: made.id }).catch(() => { undo.hidden = true; say('✅ 넣었어요. 지우려면 그 화면에서 지워 주세요.'); });
            return true;
        },
        skip() {
            say('뺐어요. 넣으려면 골라서 다시 누르세요.');
            api.post('/api/agent/step', { step: step.id, state: 'skipped' }).catch(() => {});
        },
    };
}
