// AI 채팅창이 한글 편집기에 하는 큰 일 (aidock.js 에서 나눔, 600줄 넘지 않게).
// - 🪄 양식 채우기 (선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것", 12-22 예시 글·○○ 까지): 문서 전체 → 미리보기 카드.
//   쪽지 첨부 양식이면(memoctx.js) 그 쪽지 내용으로 채움 (선생님 12-08 "메신저에서 메신저 내용으로 이 기능").
//   양식 올리기·끌어 놓기도 같은 길(docmake.js fillForm): 복사본이 열리면 바로 채움.
// - 📋 표 내용으로 양식 채우기 (평가계획서 표 → 학교 양식, evalplan-form.js): 이미 글이 든 칸(작년 값)도 바꿔 씀.
// - 📝 새 문서 바로 쓰기 (docmake.js writeDoc, 12-22): 서버(desk/docdraft.py)가 학교 문서 모양 한글 파일로 쓰면 문서 창으로 엶.
// d: aidock.js 의 jobDeps { helper(), bubble, busy(), setBusy(v), scroll(), status(msg), saveTurn, takeQuestion(), attachments() }
import { api } from './api.js';
import { el } from './ui.js';
import { fillBlanks, docPutButton, refRow } from './aidock-docput.js';
import { sourceText } from './memoctx.js';

// 입력 칸 아래 안내: 잠시 뒤 저절로 지움 — 다른 메뉴로 가도 옛 안내가 남던 것(점검 104)
export function flashStatus(node, msg) {
    node.textContent = msg;
    if (msg) setTimeout(() => { if (node.textContent === msg) node.textContent = ''; }, 15000);
}

const BUSY = '앞의 AI 답을 기다리는 중이에요. 끝나면 다시 눌러 주세요.';

// opt.tabId: 방금 연 문서(열릴 때까지 기다림), opt.request: 적어 둔 부탁(없으면 채팅 입력 칸의 글), opt.files: 카드에서 체크한 참고 파일 [{path, name}](없으면 저절로 고름)
// opt.say: 채팅에 보일 말(시킨 글 그대로), opt.only: 부탁한 곳만 (다른 빈칸·예시는 안 건드림)
export async function fillJob(d, { tabId = '', request = '', files: picked = null, say = '', only = false } = {}) {
    if (d.busy()) { d.status(BUSY); return; }
    const h = tabId ? await waitDoc(d, tabId) : d.helper();
    if (!h?.cells) { if (tabId) d.status('문서를 여는 데 오래 걸려요. 열리면 [🪄 양식 채우기]를 눌러 주세요.'); return; }
    if (d.busy()) { d.status(BUSY); return; }
    const req = request || d.takeQuestion();
    const src = only ? null : h.source;
    const ask = [only && '선생님이 부탁한 곳만 고른다. 부탁하지 않은 빈칸·예시·다른 글은 고르지 않는다.', src ? (src.used ? `${src.kind} 「${src.title}」 자료로 이 양식을 채워 줘.` : `아래 ${src.kind} 내용으로 이 양식을 채워 줘.\n${sourceText(src)}`) : '', req].filter(Boolean).join('\n\n').slice(0, 3900);
    const label = say || `🪄 ${src ? `${src.kind} 내용으로 채우기` : '양식 채우기'}${req ? `: ${req}` : ''}`;
    const files = d.attachments();
    d.bubble('me', label, [`📝 ${h.docName} 전체를 읽고`, src && `${src.kind} '${src.title}'`, files.length && `📎 ${files.map(a => a.name).join(', ')}`].filter(Boolean).join(' · '));
    const pending = d.bubble('ai', only ? '문서를 읽고 고칠 곳을 찾는 중이에요…' : '문서 전체를 읽고 바꿀 곳을 채우는 중이에요…');
    d.setBusy(true);
    try {
        await fillBlanks({ helper: h, question: ask, node: pending.node, scroll: d.scroll, attachments: d.attachments, itemId: src?.id || null, files: src?.used || picked });
        const ok = !!pending.node.querySelector('.dock-put-list, .dock-put-ops');
        pending.body.textContent = ok ? '바꿀 곳에 넣을 글을 골랐어요. 보고 고친 뒤 [넣기]를 누르세요.' : '채우지 못했어요.';
        d.saveTurn(label, ok ? pending.node.querySelector('.dock-put-title')?.innerText || '' : pending.body.textContent, { screen: true, kind: 'act' });
        return ok;   // 못 채웠으면 부른 쪽이 적어 둔 부탁을 그대로 둠 (hwpstart.js)
    } finally { d.setBusy(false); }
}

// refNote: 업무 폴더를 못 본 까닭(꺼 둠) — '맞는 자료를 찾지 못했어요' 대신 보임. task·src·files: docmake.js writeDoc. open(made): 다 쓴 파일을 문서 창으로 여는 함수(편집기 쪽 일이라 밖에서 받음)
export async function writeDocJob(d, { task, src = null, files, label = '', quiet = false, request = '', talk = '', talkMust = false, ask = '', refNote = '', open }) {
    if (d.busy()) { d.status(BUSY); return null; }
    const say = `📝 ${label || `새 문서 쓰기: ${task}`}`;
    const attachments = d.attachments();
    const note = [src && `💬 ${src.kind} 내용을 함께 보냄`, attachments.length && `📎 ${attachments.map(a => a.name).join(', ')}`].filter(Boolean).join(' · ');
    if (!quiet) d.bubble('me', say, note || null);
    const pending = d.bubble('ai', '문서를 쓰는 중이에요… 다 되면 문서 창이 열려요 (1~3분)');
    pending.node.classList.add('wait');
    d.setBusy(true);
    let made;
    try {
        made = await api.post('/api/docmake/write', { task, attachments, ...(files ? { files } : {}), ...(request ? { request } : {}), ...(talk ? { talk, talk_must: talkMust } : {}),
            ...(src ? { src: { kind: src.kind, title: src.title, from: src.from || '', body: src.body, id: src.id || null } } : {}) });
    } catch (e) {
        pending.node.classList.add('err');
        pending.body.textContent = e.message || String(e);
        return null;
    } finally {
        pending.node.classList.remove('wait');
        d.scroll();
        if (!made) d.setBusy(false);
    }
    const check = (made.text.match(/\(확인 필요\)/g) || []).length;
    const text = `✅ 「${made.file}」 문서를 써서 열었어요.${check ? ` '(확인 필요)' ${check}곳은 직접 채워 주세요.` : ''} 날짜·숫자·이름은 꼭 맞춰 보세요.${made.cut ? ' ⚠ AI 답이 중간에 끊겨 뒷부분이 없어요. 문서 끝을 보고 이어 쓰거나, 나눠서 다시 부탁해 주세요.' : ''}`;
    const foot = () => [files && !files.length ? '' : refNote ? el('div.dock-note', refNote) : refRow(made.refs, null, made.left), made.said?.length ? el('div.dock-note', `자료에서 못 찾은 것: ${made.said.join(' / ')}`) : '', el('div.dock-note', `${made.model ? `${made.model} · ` : ''}고칠 때는 '두 번째 표에 줄 하나 더 넣어 줘'처럼 여기에 말해도 돼요`)];
    pending.body.textContent = text;
    pending.node.append(...foot());
    d.saveTurn(ask || (quiet ? '' : say), text, { screen: true, kind: 'act', note: made.model || '' });
    d.setBusy(false);
    await open(made);
    if (!pending.node.isConnected) {   // 문서 창이 열리며 채팅이 그 문서의 대화로 바뀜 → 거기에도 결과를 남김
        d.bubble('me', ask || say, note || null);
        d.bubble('ai', text).node.append(...foot());
        d.saveTurn(ask || say, text, { screen: true, kind: 'act', note: made.model || '' });
    }
    d.scroll();
    return made;
}

// 문서가 열려 채팅창이 그 문서를 알 때까지 기다림
async function waitDoc(d, tabId) {
    for (let i = 0; i < 150; i++) {
        const cur = d.helper();
        if (cur?.tabId === tabId && cur.cells?.().length) return cur;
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
    const label = `📋 ${src.kind}${src.kind === '공문' ? '으로' : '로'} 양식 채우기: ${src.title}`;
    d.bubble('me', label, `📝 ${h.docName} · ${src.kind}를 함께 보냄`);
    const pending = d.bubble('ai', '표 내용을 양식의 알맞은 칸에 나눠 넣을 곳을 고르는 중이에요…');
    const box = docPutButton({ helper: h, question: task, answer: src.body, scroll: d.scroll });
    if (!box) { pending.body.textContent = '이 문서에는 칸에 넣을 수 없어요.'; return; }
    pending.node.append(box);
    d.saveTurn(label, src.body, { screen: true, kind: 'act' });
    box.querySelector('button')?.click();
    d.scroll();
}
