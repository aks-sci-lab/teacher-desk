// "○○ 문서 써 줘" → 말풍선에 초안을 늘어놓지 않고 문서 창을 띄워 다 쓴 글을 보여 줌 (선생님 2026-12-28 "문서 시안만 채팅창에 보여주지 말고 문서창을 띄워서 입력한걸 보여줘").
// 알아듣기·바로 쓸지(go)·무엇을 보고 쓸지(from)는 서버 규칙(desk/docask.py), 쓰기는 늘 docmake.js 한 길. 여기서는 화면에 있는 것(나눈 대화·열린 문서·지금 화면)만 붙임.
// - 새 문서: 새 파일로 열림(열려 있던 문서는 그대로). 손대지 않은 빈 문서가 열려 있으면 그 자리에
// - '이 문서에 …·이 문서 …고쳐 줘': 열린 문서의 바꿀 곳을 미리 보여 주고 [넣기]는 선생님이
import { findTab } from './shell.js';
import { TABLE_ASK } from './aidock-docput.js';

const TALK_MAX = 19000;
const isBlank = h => !!h?.isEmpty?.();
// 붙인 파일 가운데 양식처럼 보이는 한글 파일(이름에 서식·양식·(00고)) → 새 문서로 바로 쓰지 않고 카드에서 '양식 / 새 문서' 를 고르게
const FORM_NAME = /서식|양식|(?:0{2,}|[○◯〇]{2,})\s*(?:고|중|초|학교)/;
const formOf = d => d?.files?.used().find(x => /\.hwpx?$/i.test(x.name) && FORM_NAME.test(x.name) && (x.file || x.path));

// d: { helper(), turns(), screen(), bubble, question, files: 붙인 파일(used) }
export function docCtx(d, attached = false) {
    const h = d.helper();
    return { talk: d.turns().length > 0, attached, form: !!formOf(d) && d.files.used().length === 1, doc: h?.applyPlan ? (isBlank(h) ? 'blank' : 'text') : '', doc_name: h?.docName || '' };
}

// 이 부탁과 같이 보낼 것 (바로 쓸 때도, 카드에서 누를 때도 같음)
export function docExtra(plan, d) {
    const must = plan.from === 'chat';
    // 가리켜 말한 대화는 모두, 아니면 업무자료 대화만 곁들임 (일반 질문은 저절로 안 섞음)
    const talk = d.turns().filter(t => must || t.screen).slice(must ? -6 : -3).map(t => `선생님: ${t.q}\nAI: ${t.a}`).join('\n\n').slice(-TALK_MAX);
    const h = d.helper();
    let src = plan.src || null;
    if (plan.from === 'screen') { const s = d.screen(); src = { kind: '화면', title: s.title || '지금 화면', body: s.text, once: true }; }
    if (plan.from === 'open' && h?.docText) src = { kind: '열린 문서', title: h.docName, body: String(h.docText() || ''), once: true };
    return { request: plan.request || '', ask: plan.request || '', talk, talkMust: must, src };
}

// 바로 할 수 있는 부탁인가 (아니면 카드나 지금까지의 답). 표에 줄·칸을 넣는 부탁은 원래 길(답 → 표 미리보기 카드)이 맡음
export function goesNow(plan, text, d) {
    if (plan.kind !== 'doc' || !plan.go || (plan.where === 'open' && TABLE_ASK.test(text))) return false;
    const f = plan.where === 'new' && !FORM_NAME.test(plan.task) && formOf(d);
    if (!f) return true;
    // 다른 파일도 같이 붙였으면 그것이 참고 자료 → 업무 폴더 추천은 보이지 않음
    Object.assign(plan, { go: false, nofile: d.files.used().length > 1, own: true, form: { name: f.name, path: f.path || '', file: f.file || null, taken: () => d.files.take(f.id) } });
    return false;
}

export async function runDoc(plan, text, d) {
    const h = d.helper(), extra = docExtra(plan, d);
    d.question.value = '';
    const { writeDoc, fillOpen } = await import('./docmake.js');
    let ok;
    if (plan.where === 'open') {
        ok = await fillOpen(h.tabId, text, null, { say: text, only: !/채워|완성|양식|서식/.test(text) });
    } else {
        const files = d.files.used();
        const note = [extra.src && `📄 ${extra.src.kind} 「${extra.src.title}」`, extra.talkMust && '💬 나눈 대화', files.length && `📎 ${files.map(f => f.name).join(', ')}`].filter(Boolean).join(' · ');
        d.bubble('me', text, note ? `${note} 함께 보냄` : null);
        // 파일을 붙였거나 볼 것을 가리켜 말했으면 그것만, 아니면(쪽지·공문의 붙임 포함) 서버가 관계있는 자료를 찾음
        const own = files.length || ['chat', 'screen', 'open'].includes(plan.from);
        ok = await writeDoc({ task: plan.task, ...extra, ...(own ? { files: [] } : {}), quiet: true, ask: text, refNote: plan.warn?.[0] || '', label: `새 문서: ${plan.task}`,
            blankTab: isBlank(h) ? findTab(h.tabId) : null });
    }
    if (!ok && !d.question.value.trim()) d.question.value = text;   // 못 썼으면 쓴 글을 돌려놓음
}
