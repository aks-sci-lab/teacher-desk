// 오른쪽 AI 채팅창에 '지금 화면의 일' 붙이기 (0.6.144, 수행평가 작업대 D3에서 처음 씀).
// 화면마다 AI 칸을 따로 만들지 않고(선생님 2026-12-04 "AI 채팅은 하나"), 화면이 setDockTask 로 일을 알려 주면
// 채팅창이 그 화면의 단추를 보여 주고, '지금 화면 같이 보내기'가 켜진 질문을 그 화면에 넘김.
// 답은 카드로 보여 주고 [✅ 적용]을 눌러야 화면이 바뀜(↩ 되돌리기 가능).
import { el } from './ui.js';
import { setAnswer } from './aidock-md.js';

let task = null;
const subs = new Set();

// t = { title, hint, buttons: [{ label, title, run() }], ask(question, history) → Promise<{reply, model, card?}> } 또는 null
export function setDockTask(t) {
    if (t === task && !t) return;
    task = t;   // 같은 일이어도 다시 알림(평가 이름이 바뀌면 단추 줄 글도 바뀌게)
    for (const f of subs) f();
}
export const getDockTask = () => task;
export function onDockTask(f) { subs.add(f); }

// 채팅창 안에서 한 번 묻고 답하기. d = 채팅창이 주는 도구 { bubble, busy(), setBusy(v), history(), done(q, a, model), scroll(), status(msg) }
// spec = { me, note, wait, run(history) → Promise<{reply, model, card?: Node}> }
export async function runTask(spec, d) {
    if (d.busy()) { d.status('앞의 답을 아직 만드는 중이에요. 끝나면 다시 해 주세요.'); return; }
    d.bubble('me', spec.me, spec.note || null);
    const pending = d.bubble('ai', spec.wait || '만드는 중… (1~3분 걸릴 수 있어요)');
    pending.node.classList.add('wait');
    d.setBusy(true);
    try {
        const res = await spec.run(d.history());
        pending.node.classList.remove('wait');
        setAnswer(pending.body, res.reply || '');
        if (res.card) pending.node.append(res.card);
        pending.node.append(el('div.dock-note', `${res.model ? `${res.model} · ` : ''}AI 답은 틀릴 수 있어요`));
        d.done(spec.me, res.reply || '', res.model || '');
    } catch (e) {
        pending.node.classList.remove('wait');
        pending.node.classList.add('err');
        pending.body.textContent = e.message || String(e);
    } finally {
        d.setBusy(false);
        d.scroll();
    }
}

// [✅ 적용] · [↩ 되돌리기] 카드. apply() 는 되돌리는 함수(또는 실패면 null)를 돌려줌(둘 다 늦게 끝나도 됨). auto 면 바로 적용해 둠
export function applyCard({ summary, apply, auto = false }) {
    const state = el('span.small.muted');
    const put = el('button.btn.small.primary', { type: 'button' }, '✅ 적용');
    const back = el('button.btn.small', { type: 'button', hidden: true }, '↩ 되돌리기');
    let undo = null;
    const wait = async (btn, fn) => { btn.disabled = true; try { return await fn(); } finally { btn.disabled = false; } };   // 끝나기 전에 두 번 눌리지 않게
    put.onclick = async () => {
        undo = await wait(put, apply);
        if (!undo) return;
        put.hidden = true;
        back.hidden = false;
        state.textContent = '✅ 넣었어요';
    };
    back.onclick = async () => {
        if (await wait(back, async () => undo?.()) === false) return;
        undo = null;
        back.hidden = true;
        put.hidden = false;
        put.textContent = '✅ 다시 적용';
        state.textContent = '되돌렸어요';
    };
    const box = el('div.dock-apply', summary ? el('div.small', summary) : null, el('div.hwp-row', put, back, state));
    if (auto) put.onclick();
    return box;
}
