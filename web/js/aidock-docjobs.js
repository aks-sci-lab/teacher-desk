// AI 채팅창이 한글 편집기에 하는 큰 일 두 가지 (aidock.js 에서 나눔, 600줄 넘지 않게).
// - 🪄 빈칸 모두 채우기 (선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것"): 문서 전체 → 미리보기 카드.
//   쪽지 첨부 양식이면(memoctx.js) 그 쪽지 내용으로 채움 (선생님 12-08 "메신저에서 메신저 내용으로 이 기능").
// - 📝 자료로 새 문서 쓰기 (docmake.js): 새 빈 문서가 열려 채팅창이 알 때까지 기다렸다가 AI 글을 바로 넣음.
// d: aidock.js 의 jobDeps { helper(), bubble, busy(), setBusy(v), scroll(), status(msg), saveTurn, takeQuestion(), chatExtra() }
import { api } from './api.js';
import { el } from './ui.js';
import { setAnswer } from './aidock-md.js';
import { fillBlanks, writeInto } from './aidock-docput.js';
import { sourceText } from './memoctx.js';

export async function fillJob(d) {
    const h = d.helper();
    if (!h?.cells || d.busy()) return;
    const req = d.takeQuestion();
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
    const how = { 파일: '이 파일처럼 새로 만들기', 폴더: '이 폴더 자료로 문서 만들기' }[src.kind] || `${src.kind}로 문서 만들기`;
    const label = `📝 ${how}: ${src.title}`;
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
