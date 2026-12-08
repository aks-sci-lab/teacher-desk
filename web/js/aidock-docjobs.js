// AI 채팅창이 한글 편집기에 하는 큰 일 두 가지 (aidock.js 에서 나눔, 600줄 넘지 않게).
// - 🪄 빈칸 모두 채우기 (선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것"): 문서 전체 → 미리보기 카드.
//   쪽지 첨부 양식이면(memoctx.js) 그 쪽지 내용으로 채움 (선생님 12-08 "메신저에서 메신저 내용으로 이 기능").
// - 📋 표 내용으로 양식 채우기 (평가계획서 표 → 학교 양식, evalplan-form.js): 이미 글이 든 칸(작년 값)도 바꿔 씀.
// - 📝 자료로 새 문서 쓰기 (docmake.js): 새 빈 문서가 열려 채팅창이 알 때까지 기다렸다가 AI 글을 바로 넣음.
// d: aidock.js 의 jobDeps { helper(), bubble, busy(), setBusy(v), scroll(), status(msg), saveTurn, takeQuestion(), chatExtra() }
import { api } from './api.js';
import { el } from './ui.js';
import { setAnswer } from './aidock-md.js';
import { fillBlanks, writeInto, docPutButton } from './aidock-docput.js';
import { sourceText } from './memoctx.js';

// opt.helper·opt.req: 📝 문서 만들기 한 장의 '양식에 채우기'(fillDocJob)가 그 양식 문서와 '무엇을' 을 넘김
export async function fillJob(d, opt = {}) {
    const h = opt.helper || d.helper();
    if (!h?.cells || d.busy()) return;
    const req = opt.req ?? d.takeQuestion();
    const src = h.source;
    const ask = [src ? `아래 ${src.kind} 내용으로 이 양식의 빈칸을 채워 줘.\n${sourceText(src)}` : '', req].filter(Boolean).join('\n\n').slice(0, 3900);
    const label = `🪄 ${src ? `${src.kind} 내용으로 빈칸 채우기` : '빈칸 모두 채우기'}${req ? `: ${req}` : ''}`;
    d.bubble('me', label, `📝 ${h.docName} 전체를 읽고${src ? ` · ${src.kind} '${src.title}'` : ''}`);
    const pending = d.bubble('ai', '문서 전체를 읽고 비어 있는 칸을 채우는 중이에요…');
    d.setBusy(true);
    try {
        await fillBlanks({ helper: h, question: ask, node: pending.node, scroll: d.scroll });
        pending.body.textContent = '문서 전체를 읽고 빈칸에 넣을 글을 골랐어요. 보고 고친 뒤 넣으세요.';
        d.saveTurn(label, pending.node.querySelector('.dock-put')?.innerText || '', { screen: true, kind: 'act' });
    } finally {
        d.setBusy(false);
        d.scroll();
    }
}

export async function writeDocJob(d, { tabId, name, src, task }) {
    let h = null;
    for (let i = 0; i < 150 && !h; i++) {
        const cur = d.helper();
        if (cur?.tabId === tabId && cur.isEmpty?.()) h = cur;
        else await new Promise(r => setTimeout(r, 200));
    }
    if (!h) { d.status('새 문서를 여는 데 오래 걸려요. 문서가 열리면 다시 눌러 주세요.'); return; }
    if (d.busy()) { d.status('앞의 AI 답을 기다리는 중이에요. 끝나면 다시 눌러 주세요.'); return; }
    const label = `📝 문서 만들기: ${String(name || src.title).replace(/\.hwpx$/i, "")}`;   // D-b 어디서 눌러도 같은 이름
    d.bubble('me', label, `💬 ${src.kind} 내용을 함께 보냄 · ${name}`);
    const pending = d.bubble('ai', '문서를 쓰는 중이에요…');
    pending.node.classList.add('wait');
    d.setBusy(true);
    try {
        const q = `${task || `이 ${src.kind}에 맞는 문서(회신·보고 등)`}를 학교 문서 모양으로 써 줘. 첫 줄은 제목, 그다음 본문. `
            + '자료에 없는 날짜·이름·숫자는 지어내지 말고 (확인 필요)라고 써. 설명 없이 문서에 넣을 글만.';
        const r = await api.post('/api/ai/chat', { question: q, screen: sourceText(src), view: name, history: [], folder: false, ...d.chatExtra() });
        pending.node.classList.remove('wait');
        setAnswer(pending.body, r.text);
        d.saveTurn(label, r.text, { screen: true, note: r.model || '' });
        pending.node.append(writeInto({ helper: h, answer: r.text, scroll: d.scroll }),
            el('div.dock-note', `${r.model ? `${r.model} · ` : ''}AI 답은 틀릴 수 있어요`));
    } catch (e) {
        pending.node.classList.remove('wait');
        pending.node.classList.add('err');
        pending.body.textContent = e.message || String(e);
    } finally {
        d.setBusy(false);
        d.scroll();
    }
}

// 📝 문서 만들기 '양식에 채우기' (D-b): 양식 복사본이 열려 채팅창이 알 때까지 기다렸다가 바로 🪄 빈칸 채우기 미리보기
export async function fillDocJob(d, { tabId, req = '' }) {
    const h = await waitDoc(d, tabId);
    if (!h) { d.status('양식을 여는 데 오래 걸려요. 문서가 열리면 [🪄 빈칸 모두 채우기]를 눌러 주세요.'); return; }
    if (d.busy()) { d.status('앞의 AI 답을 기다리는 중이에요. 끝나면 [🪄 빈칸 모두 채우기]를 눌러 주세요.'); return; }
    return fillJob(d, { helper: h, req });
}

// 문서가 열려 채팅창이 그 문서를 알 때까지 기다림 (글이 있는 문서)
async function waitDoc(d, tabId) {
    for (let i = 0; i < 150; i++) {
        const cur = d.helper();
        if (cur?.tabId === tabId && cur.cells && !cur.isEmpty?.()) return cur;
        await new Promise(r => setTimeout(r, 200));
    }
    return null;
}

// 📋 표 내용으로 양식 채우기: src.body(표 글)를 '앞서 한 답' 으로 [여러 칸에 나눠 넣기]를 바로 눌러 미리보기 카드.
// 빈칸뿐 아니라 작년 값이 든 칸도 올해 값으로 바꿀 곳을 고름. 넣기는 선생님이 카드에서 보고 누름.
export async function putTableJob(d, { tabId, src, task }) {
    const h = await waitDoc(d, tabId);
    if (!h) { d.status('양식을 여는 데 오래 걸려요. 문서가 열리면 다시 눌러 주세요.'); return; }
    if (d.busy()) { d.status('앞의 AI 답을 기다리는 중이에요. 끝나면 다시 눌러 주세요.'); return; }
    const label = `📋 ${src.kind}로 양식 채우기: ${src.title}`;
    d.bubble('me', label, `📝 ${h.docName} · ${src.kind}를 함께 보냄`);
    const pending = d.bubble('ai', '표 내용을 양식의 알맞은 칸에 나눠 넣을 곳을 고르는 중이에요…');
    const box = docPutButton({ helper: h, question: task, answer: src.body, scroll: d.scroll });
    if (!box) { pending.body.textContent = '이 문서에는 칸에 넣을 수 없어요.'; return; }
    pending.node.append(box);
    d.saveTurn(label, src.body, { screen: true, kind: 'act' });
    box.querySelector('button')?.click();
    d.scroll();
}
