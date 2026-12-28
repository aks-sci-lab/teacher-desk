// AI 채팅 답의 [그만]·[이어서 쓰기] (2026-12-28 선생님 화면: 답이 목록 중간에서 끊김). aidock.js 에서 씀.
// 끊긴 답은 서버가 스스로 이어 받아 한 답으로 줌(desk/aicont.py). 그래도 못 마쳤을 때만(r.cut) 답 아래에 [이어서 쓰기] — 누르면 같은 말풍선에 이어 붙음.
import { api } from './api.js';
import { el } from './ui.js';

// 저장한 대화에만 붙이는 표시(desk/docmeta.py CUT_NOTE 와 같은 글). 전에 저장된 옛 문구("이어서 써 줘"라고 …)도 알아봄
export const CUT_NOTE = '\n\n(※ 답변이 길어 출력 한도에서 멈췄습니다. 여기까지만 쓴 답입니다.)';
const NOTE = /\s*\(※ 답변이 길어 출력 한도에서 멈췄습니다\.[^\n]*\)\s*$/;
export const withCut = (text, cut) => (cut ? text + CUT_NOTE : text);
export const splitCut = text => { const t = String(text || ''); return NOTE.test(t) ? [t.replace(NOTE, ''), true] : [t, false]; };

// 답을 기다리는 동안 [보내기] 자리가 [그만]이 됨
export function createRun(send) {
    let id = '';
    const post = async (path, body) => {
        id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        send.textContent = '그만';
        send.title = '답을 그만 기다리고 멈춤';
        send.classList.remove('primary');
        send.disabled = false;
        try { return await api.post(path, { ...body, run: id }); }
        finally {
            id = '';
            send.textContent = '보내기';
            send.title = '';
            send.classList.add('primary');
        }
    };
    const stop = () => {
        send.disabled = true;
        return api.post('/api/ai/chat/stop', { run: id }).catch(() => { send.disabled = false; });
    };
    return { post, stop, on: () => !!id };
}

// 답 아래 한 줄. d: { run, busy(), setBusy(v) }, ask: () => [주소, 보낼 것], done(받은 답 — text 는 앞 답까지 합친 글)
export function moreRow(d, answer, ask, done) {
    const say = el('span', { role: 'status' }, '답이 길어 여기까지만 썼어요.');
    const btn = el('button.btn.small', { type: 'button', onclick: async () => {
        if (d.busy()) { say.textContent = '앞 질문의 답을 기다리는 중이에요. 끝나면 다시 눌러 주세요.'; return; }
        d.setBusy(true);
        btn.disabled = true;
        say.textContent = '이어서 쓰는 중이에요…';
        try {
            const [path, body] = ask();
            done(await d.run.post(path, { ...body, more: answer }));
        } catch (e) {
            say.textContent = e.data?.kind === 'halted' ? '멈췄어요. 여기까지 쓴 글은 그대로 있어요.' : e.message || String(e);
            btn.disabled = false;
        } finally { d.setBusy(false); }
    } }, '이어서 쓰기');
    return el('div.dock-note.dock-more', say, btn);
}

// 저장한 대화의 끊긴 답에도 [이어서 쓰기]. 그때 보낸 화면·파일은 남아 있지 않아 질문·앞 대화·쓴 글만 보냄.
// d: moreRow 의 것 + { general() 지금 일반 질문 AI(못 보내면 ''), menu(), setAnswer(칸, 글), save(turn, 받은 답) }
export function savedMore(d, { node, body }, turn, before) {
    const g = d.general();
    if (!turn.screen && !g) return;
    const conv = d.conv();
    const history = before.filter(t => t.screen).slice(-12).map(({ q, a }) => ({ q, a }));
    const row = moreRow(d, turn.a, () => (turn.screen ? ['/api/ai/chat', { question: turn.q, screen: '', view: '', history, menu: d.menu(), conv }]
        : ['/api/ai/question', { provider: g, question: turn.q, confirmed: true, history: [], menu: d.menu() || 'general' }]), r => {
        turn.a = r.text;
        d.save(turn, r, conv);
        d.setAnswer(body, r.text);
        row.remove();
        if (r.cut) savedMore(d, { node, body }, turn, before);
    });
    node.append(row);
}
