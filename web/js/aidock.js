// 오른쪽 AI 채팅창 (0.6.33~0.6.147): 화면·업무 폴더·첨부 파일(엑셀·PDF·한글 등) 참고, 메뉴·문서 단위 대화, 일 시키기 카드, 🧠 기억(aidock-memo.js).
import { settingsBtn, showFail } from './gosettings.js';
import { api } from './api.js';
import { askBrowser } from './browser-ai.js';
import { el, clear } from './ui.js';
import { on, showView, getLayout, setLayout, activeTabInfo } from './shell.js';
import { store, folderUse, folderOn, tidyOn } from './store.js';
import { actionCard } from './aidock-actions.js';
import { askExternalConsent } from './aidock-consent.js';
import { createRun, moreRow, savedMore, splitCut, withCut } from './aidock-more.js';
import { stamp, settle } from './aidock-time.js';
import { createDocScope } from './aidock-docs.js';
import { EXAMPLES } from './aidock-examples.js';
import { createChatFiles } from './aidock-files.js';
import { createFind } from './aidock-find.js';
import { createGuard } from './aidock-guard.js';
import { createMemory } from './aidock-memo.js';
import { createRefs } from './aidock-refs.js';
import { createChatForm } from './aidock-form.js';
import { createMenuScope } from './aidock-scope.js';
import { openSettings } from './lazyviews.js';   // 설정 화면은 처음 열 때 받음 (12-11)
import { createSlide } from './aidock-slide.js';
import { getDockTask, onDockTask, runTask } from './aidock-task.js';
import { setAnswer, copyAnswer, mdPlain, plainOf } from './aidock-md.js';
import { docPutButton, bodyPutButton, retireCards } from './aidock-docput.js';
import { fillJob, writeDocJob, putTableJob, flashStatus } from './aidock-docjobs.js';
import { docCtx, docExtra, goesNow, runDoc } from './aidock-docask.js';
import { createSources } from './aidock-sources.js';
import { createRefGate } from './refpick.js';
import { screenText, frontItemId, SCREEN_LIMIT } from './aidock-screen.js';
export { screenText };

const $ = id => document.getElementById(id);
const WORK = { local: '이 PC의 LM Studio', claude_cli: 'Claude Code CLI', gemini_cli: 'Gemini CLI', codex_cli: 'Codex CLI', agy_cli: 'Antigravity CLI',
    openai: 'OpenAI API', anthropic: 'Claude API', gemini: 'Gemini API', compat: 'OpenAI 호환 API' };
const GENERAL = { local: '이 PC의 LM Studio', browser: '브라우저 내장 AI', openai: 'OpenAI (외부)', anthropic: 'Claude API (외부)',
    gemini: 'Gemini API (외부)', compat: 'OpenAI 호환 API (외부)', claude_cli: 'Claude Code CLI (외부)', gemini_cli: 'Gemini CLI (외부)', codex_cli: 'Codex CLI (외부)', agy_cli: 'Antigravity CLI (외부)' };
const EXTERNAL = new Set(['openai', 'anthropic', 'gemini', 'compat', 'claude_cli', 'gemini_cli', 'codex_cli', 'agy_cli']);
const SCREEN_KEY = 'desk.dock.screen';
const DOC_KEY = 'desk.dock.doc';
const FOLDER_KEY = 'desk.dock.folder';
const CONV_KEY = 'desk.dock.conv';

// 0.6.46 한글 편집기가 앞에 있으면 고른 칸을 알려 줌: { label, key, text, empty[], title, context, insert(text), insertByLabel(label, text) }
let helper = null;
let helperRender = null;
let attachDeskFileImpl = null;
let startFormChatImpl = null;
let runTaskImpl = null;
let writeDocImpl = null;
let fillDocImpl = null;
let putTableImpl = null;
export function setDockHelper(h) { helper = h; helperRender?.(); }

// 편집기 칸 도움 질문 (업무자료 AI 로만 — 문서 글이라서). 답은 [칸에 넣기] 를 눌러야 문서에 들어감
const KEEP_FACTS = '사실·날짜·숫자·이름은 바꾸거나 빼지 말고, 날짜 모양(12월 29일(화))도 칸에 있던 그대로 둬. 바뀌기 전·후 값이 있으면 둘 다 남겨.', HELP = {
    polish: ['문장 다듬기', `[고른 칸]의 글을 학교 문서에 맞게 자연스럽게 다듬어 줘. ${KEEP_FACTS} 다듬은 글만 답해 (설명·따옴표 없이). 여러 줄이면 줄을 그대로 살려.`],
    fill: ['빈칸 채우기', '[고른 칸]에 들어갈 글을 문서의 다른 칸과 참고 자료를 보고 써 줘. 자료에 없는 날짜·이름·숫자는 지어내지 말고 (확인 필요)라고 써. 날짜는 문서의 다른 칸과 같은 모양으로. 칸에 넣을 글만 답해 (설명 없이).'],
    short: ['짧게', `[고른 칸]의 글을 뜻은 그대로 두고 짧게 줄여 줘. ${KEEP_FACTS} 줄인 글만 답해 (설명 없이).`],
    formal: ['공문체로', `[고른 칸]의 글을 개조식 공문체(~함, ~임, ~예정)로 바꿔 줘. ${KEEP_FACTS} 같은 말을 되풀이하지 마. 바꾼 글만 답해 (설명 없이).`],
};
const cleanAnswer = t => mdPlain(t).trim().replace(/^```\w*\n?|```$/g, '').replace(/^(다듬은|줄인|바꾼|넣을)\s*글\s*[:：]\s*/, '')
    .replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '').trim();

let turns = [];   // 지금 메뉴(문서) 대화만. { q, a, screen } — 화면을 같이 보낸 대화는 화면 질문에만, 일반 질문은 일반 질문에만 붙임
let busy = false;
const newConv = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
let conv = (() => { try { return localStorage.getItem(CONV_KEY) || ''; } catch { return ''; } })();
function setConv(id) { conv = id; try { localStorage.setItem(CONV_KEY, id); } catch { /* 저장 못 해도 됨 */ } }

let docScope = null;
let menuScope = null;

// 대화 한 번을 이 PC 에 저장 (설정에서 끄면 서버가 저장하지 않음). 실패해도 채팅은 그대로
function saveTurn(q, a, opts = {}) {
    if (!conv) setConv(newConv());
    const d = docScope?.currentDoc();
    api.post('/api/ai/chat/log', {
        conv: opts.conv || conv, q, a: String(a || '').slice(0, 20000), screen: !!opts.screen, note: opts.note || '', kind: opts.kind || 'ai',
        doc_key: d?.key || '', doc_title: d?.title || '', menu: menuScope?.current().menu || '', ...(opts.fix ? { fix: true } : {}),
    }).catch(() => {});
}

function remembered(key = SCREEN_KEY) {
    try { const v = localStorage.getItem(key); return v === null ? null : v === '1'; } catch { return null; }
}
function remember(v, key = SCREEN_KEY) { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* 저장 못 해도 됨 */ } }

function build() {
    const dock = $('dock');
    const log = el('div.dock-log', { role: 'log', 'aria-live': 'polite' });
    const empty = el('div.dock-empty',
        el('p', '무엇이든 물어보세요.'),
        el('p.small.muted', '대화는 메뉴마다 따로 남아요. 다른 메뉴에서 나눈 대화는 질문과 관계있을 때만 AI 가 골라 참고해요.'),
        el('p.small.muted', "'지금 화면 같이 보내기' 를 켜 두면 보고 있는 화면(브리핑·받은 자료·시간표 등)을 함께 읽고 답합니다."),
        el('p.small.muted', '일정·할 일 넣기, 쿨메신저 쪽지·답장, 결석계·조퇴증, 파일 정리도 시킬 수 있어요. 문서를 써 달라고 하면 문서 창에 바로 써서 열어요. 날짜와 내용이 분명한 일정·할 일은 바로 넣고 [되돌리기]를 드려요. 쪽지는 쓰기 칸만 채우고, 보내기는 직접 누르세요.'),
        el('div.dock-examples', EXAMPLES.map(({ text: t }) => el('button.btn.small', { type: 'button', 'data-hr': /결석계/.test(t) ? '' : null, onclick: () => { question.value = t; question.focus(); } }, t))));
    const withScreen = el('input', { type: 'checkbox' });
    const screenLabel = el('label.check.dock-opt', withScreen, el('span', '지금 화면 같이 보내기'));
    const withDoc = el('input', { type: 'checkbox', checked: remembered(DOC_KEY) !== false });
    const docSpan = el('span', '지금 문서 같이 보내기');
    const docLabel = el('label.check.dock-opt', { hidden: true, title: '열려 있는 한글 문서 전체 본문을 AI 에 함께 보내 묻습니다 (학생 이름 가림)' },
        withDoc, docSpan);
    const withFolder = el('input', { type: 'checkbox' });
    const folderLabel = el('label.check.dock-opt', { title: '읽어 둔 업무 폴더 파일 중 질문과 관계있는 것을 함께 읽고 답합니다. 참고할 파일을 직접 고르면 그 파일만 봅니다' },
        withFolder, el('span', '업무 폴더도 참고'));
    // F4: ⚙ 설정 › 📂 업무 폴더 '업무 폴더 쓰기'를 끄면 '업무 폴더도 참고'를 숨기고 끔 (다시 켜면 전에 고른 대로)
    const syncFolderOpt = () => {
        const ok = folderOn();
        if (!ok) withFolder.checked = false;
        else if (folderLabel.hidden) { const f = remembered(FOLDER_KEY); withFolder.checked = f === null ? !!store.settings.ai_enabled : f; }
        folderLabel.hidden = !ok;
    };
    const where = el('p.dock-where');
    const question = el('textarea', { rows: 3, maxLength: 2000, placeholder: '질문 입력 · 파일 Ctrl+V 붙여넣기/끌어다 놓기 · Enter 보내기', 'aria-label': 'AI 에게 질문' });
    const send = el('button.btn.primary.small', { type: 'button' }, '보내기');
    const run = createRun(send);
    const helperBox = el('div.dock-helper', { hidden: true });
    const status = el('span.dock-status.small.muted', { role: 'status' });
    let chatFiles = null;
    let chatForm = null;
    const memory = createMemory({ menuOf: () => menuScope?.current().menu || '', onStatus: msg => { status.textContent = msg; },
        headOf: () => dock.querySelector('.dock-head') });
    const refs = createRefs({ headOf: () => dock.querySelector('.dock-head') });   // 0.6.154 참고 칩·같이 보낸 것 팝업
    const srcs = createSources();   // 0.6.176 답에 쓴 업무 폴더 파일·학년도·고른 까닭, 화면·앞 답 파일 목록
    let again = null;   // 참고 파일 카드에서 고른 뒤 다시 보내는 질문 (refpick.js)
    let picked = false;   // 카드에서 고른 파일로 묻는 중: 업무 폴더를 따로 뒤지지 않음
    let widen = null;   // [지난 학년도도 같이]·[학생 자료도 찾기] 로 다시 물을 때 한 번만

    const generalProvider = () => store.settings.ai_work_provider || store.settings.ai_provider || 'claude_cli';
    const hasActiveDoc = () => !!(helper?.docName && helper?.docText);
    const refresh = () => {
        const s = store.settings || {};
        const hasFiles = (chatFiles?.count() || 0) > 0;
        const sendDoc = hasActiveDoc() && withDoc.checked;
        const hasForm = !!chatForm?.isActive();
        docLabel.hidden = !hasActiveDoc();
        if (hasActiveDoc()) docSpan.textContent = `지금 문서 같이 보내기 (${helper.docName})`;
        const screen = withScreen.checked || withFolder.checked || hasFiles || sendDoc || hasForm;   // 학교 자료(화면·문서·업무 폴더·첨부·양식)는 개인정보 가림 경로로
        const g = generalProvider();
        if (screen) {
            where.textContent = `보낼 곳: ${WORK[g] || GENERAL[g] || g} · ${g === 'local' ? '학생 이름 가림' : '개인정보 가려서 보냄'}` + (s.ai_enabled ? '' : ' · ⚠ AI 쓰기가 꺼져 있음 ');
            if (!s.ai_enabled) where.append(settingsBtn('ai'));
        } else {
            where.textContent = `보낼 곳: ${GENERAL[g] || WORK[g] || g} · 일반 질문 (화면·업무 폴더 안 보냄, 🧠 기억은 함께)`;
        }
        where.classList.toggle('warn', screen && !s.ai_enabled);
    };
    const showFormIntro = meta => {
        if (!meta) return;
        empty.hidden = true;
        log.append(el('div.dock-msg.ai.dock-msg-card', chatForm.introCard(meta, {
            onAsk: prompt => { question.value = prompt; ask(); },
        })));
        log.scrollTop = log.scrollHeight;
    };
    chatForm = createChatForm({
        onChange: refresh,
        onStatus: msg => { status.textContent = msg; },
        onReady: showFormIntro,
    });
    chatFiles = createChatFiles({
        dock, question, onChange: refresh,
        onStatus: msg => { status.textContent = msg; },
        onAttach: () => openDock({ hover: false, focus: false }),
        onUseAsForm: async ({ rawFile, deskPath }) => {
            // 고6: 한글 양식은 복사본을 편집기로 열어 바로 채움(적어 둔 글은 부탁으로), 워드만 예전 방식 (docmake.js)
            const request = question.value.trim();
            question.value = '';
            await (await import('./docmake.js')).fillForm({ file: rawFile, path: deskPath, request });
        },
    });
    attachDeskFileImpl = f => chatFiles.addDeskFile(f);
    withScreen.onchange = () => { remember(withScreen.checked); helperRender?.(); };
    withDoc.onchange = () => { remember(withDoc.checked, DOC_KEY); refresh(); };
    withFolder.onchange = () => { remember(withFolder.checked, FOLDER_KEY); refresh(); };

    const bubble = (who, text, note, at) => {   // at: 저장된 때(없으면 지금, null 이면 시각 없이)
        empty.hidden = true;
        const body = el('div.dock-text');
        if (who === 'ai') setAnswer(body, text); else body.textContent = text ?? '';   // 0.6.171 AI 답은 마크다운을 글처럼
        const node = el(`div.dock-msg.${who}`, body, note ? el('div.dock-note', note) : null);
        if (text) memory.grip(node, () => plainOf(body));   // ⠿ 끌어서 🧠 에 놓기 · 누르면 [🧠 기억하기]
        log.append(node);
        stamp(log, node, at);
        log.scrollTop = log.scrollHeight;
        return { node, body };
    };

    const guard = createGuard({ bubble, question });   // 오류가 나도 말없이 멈추지 않게 채팅창에 알림
    // "○○ 양식 찾아줘": AI 없이 업무 폴더에서 바로. 업무 폴더 파일 이름이라 업무자료 AI 질문에만 이어 붙임
    const tryFind = createFind({ bubble, question, remember: srcs.remember, scroll: () => { log.scrollTop = log.scrollHeight; },
        done: (q, a, saved) => { turns.push({ q, a, screen: true }); saveTurn(q, saved, { kind: 'find' }); } });

    // 일 시키기·읽기 명령: AI 없이 규칙으로 (0.6.38). 알아들으면 카드·답을 보여 주고 true
    // 문서를 써 달라는 말이면 카드 대신 [바로 쓰기] 를 돌려줌 → busy 를 푼 뒤 실행. attached: 파일을 붙인 말(문서 부탁만 봄)
    const docDeps = { helper: () => helper, turns: () => turns, bubble, question, files: chatFiles, screen: () => screenText(helper?.docText ? () => helper.docText() : null) };
    const tryAction = async (text, attached = false) => {
        let r;
        const tab = activeTabInfo();
        try {
            r = await api.post('/api/ai/chat/plan', { question: text, item_id: frontItemId() || (Number.isInteger(tab?.itemId) ? tab.itemId : undefined),
                menu: menuScope.current().menu, ctx: docCtx(docDeps, attached) });
        } catch { return false; }
        if (!r.match) return false;
        if (r.plan?.kind === 'doc') {
            if (goesNow(r.plan, text, docDeps)) return () => runDoc(r.plan, text, docDeps);
            if (r.plan.go) return false;
            r.plan.extra = docExtra(r.plan, docDeps);
        }
        bubble('me', text);
        question.value = '';
        if (r.memory) {   // 0.6.147 "기억해 줘: …"·"… 잊어 줘"
            const said = memory.saidText(r.memory);
            bubble('ai', said).node.append(memory.saidNote(r.memory));
            saveTurn(text, said, { kind: 'act' });
            return true;
        }
        if (r.answer) {
            bubble('ai', r.answer).node.append(el('div.dock-note', 'AI 없이 이 PC 의 자료로 바로 답했어요'));
            turns.push({ q: text, a: r.answer, screen: true });   // 이 PC 자료라 업무자료 AI 질문에만 이어 붙임
            saveTurn(text, r.answer, { kind: 'answer' });
            return true;
        }
        const { plan } = r;
        if (plan.kind === 'open') {
            // F4: 업무 폴더 쓰기·자료 정리를 끈 PC 는 그 화면 대신 켜는 설정 창을 엶
            const off = (plan.view === 'files' && !folderUse()) || (plan.view === 'tidy' && !tidyOn());
            const where = plan.view === 'tidy' && folderOn() ? '자료 정리' : '업무 폴더';
            if (off) openSettings(where === '자료 정리' ? 'tidy' : 'folder');
            else if (plan.view === 'files') (await import('./views/files.js')).openFolderWin();   // 업무 폴더 창 메뉴 화면 대신 폴더 창
            else if (plan.view === 'tidy') (await import('./views/files.js')).openFiles({ tidy: true });   // F1 정리 도우미
            else showView(plan.view);
            const msg = off ? `${plan.view === 'tidy' ? '자료 정리' : '업무 폴더 쓰기'}가 꺼져 있어 ⚙ 설정 › ${where} 창을 열었습니다. 켜면 쓸 수 있어요.`
                : `📂 ${plan.label} 화면을 열었습니다.`;
            bubble('ai', msg);
            saveTurn(text, msg, { kind: 'act' });
            return true;
        }
        empty.hidden = true;
        let saved = false;
        const node = actionCard(plan, {
            attachments: () => chatFiles.payload(), openDoc: () => helper,   // 문서가 열려 있으면 '문서 만들기' 카드가 그 문서에 쓸지도 고르게
            scroll: () => { log.scrollTop = log.scrollHeight; },
            done: msg => { saveTurn(saved ? '' : text, msg, { kind: 'act' }); saved = true; },
        });
        if (!node) return false;
        const box = log.appendChild(el('div.dock-msg.ai.dock-msg-card', node));
        log.scrollTop = box.offsetHeight > log.clientHeight - 16 ? log.scrollTop + box.getBoundingClientRect().top - log.getBoundingClientRect().top - 8 : log.scrollHeight;   // 긴 카드는 첫 줄부터
        return true;
    };

    // 편집기 칸 도움: 고른 칸 + 문서 칸 목록을 화면 글로 보내고, 답 아래 [칸에 넣기]
    const askHelper = guard(async kind => {
        const h = helper;
        if (!h || busy) return;
        const [label, prompt] = HELP[kind];
        const q = prompt;
        bubble('me', `✎ ${h.label}: ${label}`, `📄 ${h.title} 함께 보냄`);
        const pending = bubble('ai', '답을 만드는 중…');
        pending.node.classList.add('wait');
        busy = true;
        send.disabled = true;
        try {
            const sharedConvs = docScope?.sharedConvIds() || [];
            const attachments = chatFiles?.payload() || [];
            const r = await run.post('/api/ai/chat', { question: q, screen: h.context.slice(0, SCREEN_LIMIT), view: h.title,
                history: [], folder: withFolder.checked, shared_convs: sharedConvs, attachments, menu: menuScope.current().menu, conv });
            const answer = cleanAnswer(r.text);
            pending.node.classList.remove('wait');
            saveTurn(`✎ ${h.label}: ${label}`, answer, { screen: true, note: r.model || '' });
            setAnswer(pending.body, answer);
            const put = el('button.btn.small.primary', { type: 'button', onclick: () => {
                if (h.insert(answer, h.key)) { put.disabled = true; put.textContent = '넣었음'; }
            } }, '칸에 넣기');
            pending.node.append(el('div.hwp-row', put));
            pending.node.append(...memory.answerNotes(0, r.remembered), r.cut ? el('div.dock-note', '글이 길어 끝까지 쓰지 못했어요. 나눠서 부탁해 주세요.') : '',
                el('div.dock-note', `${r.model ? `${r.model} · ` : ''}AI 답은 틀릴 수 있어요 · 넣은 뒤에도 [되돌리기] 됨`));
        } catch (e) {
            showFail(pending, e);
        } finally {
            busy = send.disabled = false;
            settle(log);
            log.scrollTop = pending.node.offsetHeight > log.clientHeight - 16 ? log.scrollTop + pending.node.getBoundingClientRect().top - log.getBoundingClientRect().top - 8 : log.scrollHeight;   // 긴 답은 첫 줄부터 (12-15 어색 2)
            menuScope.flush();   // 답을 기다리는 동안 메뉴를 바꿨으면 이제 그 메뉴 대화로
        }
    });
    // 0.6.144 화면의 일(수행평가 작업대 등): 그 화면 단추 + '지금 화면 같이 보내기' 켠 질문은 그 화면이 받음
    const taskDeps = {
        bubble, busy: () => busy, setBusy: v => { busy = v; send.disabled = v; if (!v) { settle(log); menuScope.flush(); } },
        history: () => turns.filter(t => t.screen).slice(-6).map(({ q, a }) => ({ q, a })),
        done: (q, a, model) => { turns.push({ q, a, screen: true }); saveTurn(q, a, { screen: true, note: model }); },
        scroll: () => { log.scrollTop = log.scrollHeight; }, status: msg => flashStatus(status, msg),
    };
    const moreDeps = { run, busy: taskDeps.busy, setBusy: v => { busy = v; send.disabled = v; if (!v) menuScope.flush(); }, setAnswer,
        menu: () => menuScope.current().menu, conv: () => conv,
        general: () => { const g = generalProvider(); return g === 'browser' || (EXTERNAL.has(g) && !store.settings.ai_external_ok) ? '' : g; },
        save: (t, r, id) => saveTurn(t.q, withCut(r.text, r.cut), { conv: id, screen: t.screen, fix: true }) };
    runTaskImpl = guard(spec => runTask(spec, taskDeps));
    // 🪄 양식 채우기·📝 새 문서 바로 쓰기 (aidock-docjobs.js)
    const jobDeps = { ...taskDeps, helper: () => helper, saveTurn,
        takeQuestion: () => { const v = question.value.trim(); question.value = ''; return v; },
        attachments: () => chatFiles.payload() };
    const askFill = guard(() => fillJob(jobDeps));
    fillDocImpl = guard(opts => fillJob(jobDeps, opts));
    writeDocImpl = guard(opts => writeDocJob(jobDeps, opts));
    putTableImpl = guard(opts => putTableJob(jobDeps, opts));
    let lastSig = '', lastTask = null;
    helperRender = () => {
        const task = getDockTask();
        const hasSlot = !!(helper && helper.label);
        const canFill = !!(helper?.cells && helper.docName && !helper.isEmpty?.());
        helperBox.hidden = !hasSlot && !task && !canFill;
        refresh();
        // 같은 모습이면 다시 그리지 않음: 단추를 누르는 순간(마우스 누름) 문서 창이 다시 알려 와도 단추가 바뀌어 눌림이 사라지지 않게
        const sig = JSON.stringify([hasSlot && helper.label, canFill && [helper.docName, helper.source?.kind], task && [task.title, task.hint, (task.buttons || []).map(b => b.label)], withScreen.checked]);
        if (sig === lastSig && task === lastTask) return;
        lastSig = sig; lastTask = task;
        if (!hasSlot && task) {
            clear(helperBox, el('div', `🧱 ${task.title}`, el('span.small.muted', withScreen.checked ? ` · ${task.hint || '말로 시키면 이 화면을 고쳐요'}` : " · '지금 화면 같이 보내기'를 켜면 이 화면이 받아요")),
                el('div.hwp-row', (task.buttons || []).map(b => el('button.btn.small', { type: 'button', title: b.title || '', onclick: () => b.run() }, b.label))));
            return;
        }
        const fillBtn = canFill && el('button.btn.small', { type: 'button', title: '문서 전체를 읽고 빈칸·예시 글·○○ 을 우리 내용으로 바꿔 미리 보여 줘요 (입력 칸에 쓴 글은 부탁으로, 붙인 파일은 자료로 같이 보냄)', onclick: askFill }, helper.source ? `🪄 ${helper.source.kind} 내용으로 채우기` : '🪄 양식 채우기');
        if (!hasSlot) { if (canFill) clear(helperBox, el('div', '📝 ', el('b', helper.docName)), el('div.hwp-row', fillBtn)); return; }
        clear(helperBox, el('div', '✎ 고른 칸: ', el('b', helper.label)),
            el('div.hwp-row', Object.entries(HELP).map(([k, [label]]) => el('button.btn.small', { type: 'button', onclick: () => askHelper(k) }, label)), fillBtn));
    };

    // 자료가 필요한 질문이면 참고할 파일을 먼저 고르게 (선생님 12-22 공통 규칙). 고른 파일은 첨부 칩으로 붙음
    const gate = createRefGate({ bubble, question, busy: () => busy, files: chatFiles, menu: () => menuScope.current().menu, scroll: () => { log.scrollTop = log.scrollHeight; },
        resend: text => { again = text; ask(); } });
    const askRefs = async text => !!store.settings.ai_enabled && folderOn() && !/\t[^\n]*\n[^\n]*\t/.test(text) && gate.ask(text);   // 표를 붙인 질문은 그 표가 자료(12-23)
    const ask = guard(async () => {
        const redo = again;
        again = null;
        const text = redo || question.value.trim();
        if (busy) { status.textContent = '앞 질문의 답을 기다리는 중이에요. 답이 오면 다시 보내 주세요.'; return; }
        if (!text) { gate.enter(); return; }
        const wide = widen;
        widen = null;
        if (chatFiles.loading()) { if (redo) question.value = redo; status.textContent = '첨부한 파일을 아직 읽는 중입니다. 잠시만 기다려 주세요.'; return; }
        const attachments = chatFiles.payload();
        const sendDoc = hasActiveDoc() && withDoc.checked;
        const formMode = chatForm.isActive();
        const task = getDockTask();
        if (task && withScreen.checked && !attachments.length && !sendDoc && !formMode && !helper?.label) {
            question.value = '';
            await runTaskImpl({ me: text, note: `🧱 ${task.title} 함께 보냄`, run: history => task.ask(text, history) });
            return;
        }
        if (!formMode && !wide && (!redo || attachments.length)) {   // 12-15 고-1: 문서가 열려 있어도 일정·쪽지 같은 '해 줘'는 카드 먼저
            busy = true;
            let found = false;
            try { found = await tryAction(text, attachments.length > 0) || (!attachments.length && !sendDoc && await tryFind(text)) || (!redo && (!attachments.length || picked) && !(sendDoc && /(?:^|\s)(?:이|지금|열린|열어 둔)\s+\S/.test(text)) && await askRefs(text)); } finally { busy = false; }
            if (typeof found === 'function') { gate.close(); await found(); }
            if (found) return;
        }
        gate.close();
        if (redo) picked = attachments.length > 0; else if (!attachments.length) picked = false;
        const useFolder = withFolder.checked && !redo && !picked;
        const screen = withScreen.checked || useFolder || attachments.length > 0 || sendDoc || formMode;
        const g = generalProvider();
        // 0.6.161 일반 질문을 외부 AI 로 보내는 동의는 처음 한 번만 (설정 → AI 에서 되돌림)
        if (!screen && EXTERNAL.has(g) && !store.settings.ai_external_ok && !(await askExternalConsent())) {
            status.textContent = '동의하지 않아 보내지 않았어요.';
            return;
        }
        const shot = withScreen.checked ? screenText(!sendDoc && helper?.docText ? () => helper.docText() : null) : null;
        const docBody = sendDoc ? String(helper.docText() || '').trim() : '';
        const combinedScreen = [
            docBody ? `[지금 작성 중인 문서: ${helper.docName}]\n${docBody}` : '',
            shot ? shot.text : '',
        ].filter(Boolean).join('\n\n').slice(0, SCREEN_LIMIT);
        const sharedConvs = screen ? (docScope?.sharedConvIds() || []) : [];
        const notes = [formMode ? `📝 양식: ${chatForm.current()?.name || ''}` : '',
            docBody ? `📝 ${helper.docName} 함께 보냄 (${docBody.length.toLocaleString()}자)` : '',
            shot ? `📄 ${shot.title || '지금 화면'} 함께 보냄 (${shot.text.length.toLocaleString()}자${shot.full > shot.text.length ? ', 앞부분만' : ''})` : '',
            attachments.length ? `📎 ${attachments.map(a => a.name).join(', ')}` : '',
            useFolder ? `📁 업무 폴더 참고${wide?.all_years ? ' (다른 학년도 포함)' : ''}${wide?.personal ? ' (학생 자료 포함)' : ''}` : '',
            sharedConvs.length ? `🔗 관련 문서 대화 ${sharedConvs.length}개 참고` : ''].filter(Boolean).join(' · ');
        bubble('me', text, notes || null);
        if (!redo) question.value = '';
        const confirmed = !!store.settings.ai_external_ok;
        const target = !formMode && screen && helper?.label ? helper : null;   // 워드 양식 대화의 답은 양식에만 — 열린 문서에 넣는 단추를 내지 않음 (12-28)
        const docHelper = docBody && !formMode ? helper : null;
        const blankHelper = !docBody && !formMode && helper?.isEmpty?.() ? helper : null;   // 글 없는 새 문서: 답을 통째로 (어-8)   // 0.6.171 [📝 문서에 넣기] 는 보낼 때 문서로   // 보낼 때의 칸 — 답 기다리는 동안 다른 칸으로 옮겨도 이 칸에 넣음 (리뷰 반영)
        if (!conv) setConv(newConv());
        const usedFiles = chatFiles.used(), home = turns, homeConv = conv;   // 기다리는 동안 [새 대화]·옛 대화를 열어도 물은 대화에 저장 (12-28 A29)
        const pending = bubble('ai', '답을 만드는 중…');
        pending.node.classList.add('wait');
        busy = true;
        send.disabled = true;
        status.textContent = '';
        try {
            let r, path = '', req = null;   // r: 받은 답, path·req: [이어서 쓰기]가 다시 보낼 것
            if (screen) {
                // 앞 대화는 지금 메뉴 것만. 서버가 글자 예산에 맞춰 줄이고, 다른 메뉴 대화는 관계있을 때만 골라 붙임 (0.6.142)
                const history = turns.filter(t => t.screen).slice(-12).map(({ q, a }) => ({ q, a }));
                path = '/api/ai/chat';
                req = { question: text, screen: combinedScreen, view: (docBody ? helper.docName : (shot ? shot.title : '')),
                    history, folder: useFolder || !!wide, shared_convs: sharedConvs, attachments, form_mode: formMode, blank_doc: !!blankHelper,
                    menu: menuScope.current().menu, conv, listed: srcs.listed(withScreen.checked), ...(wide || {}) };
                r = await run.post(path, req);
                menuScope.setFold(r.summary || null);
                if (r.folding) menuScope.foldSoon();
            } else if (g === 'browser') {
                r = { text: await askBrowser(text, { progress: m => { pending.body.textContent = m; } }) };
            } else {
                // 리뷰 반영: 같은 AI 로 나눈 일반 질문만 이어 붙임 (로컬 AI 대화가 외부로 자동으로 가지 않게)
                const history = turns.filter(t => !t.screen && t.provider === g).slice(-4).map(({ q, a }) => ({ q, a }));
                path = '/api/ai/question';
                req = { provider: g, question: text, confirmed, history, menu: menuScope?.current().menu || 'general' };
                r = await run.post(path, req);
            }
            if (!String(r.text || '').trim()) throw new Error('AI 가 빈 답을 보냈어요. 한 번 더 물어봐 주세요.');
            const turn = { q: text, a: r.text, screen, provider: screen ? '' : g }, base = [...pending.node.childNodes]; home.push(turn);
            pending.node.classList.remove('wait');
            const show = (r, fix) => {   // 답과 그 아래 단추들. [이어서 쓰기]로 답이 길어지면 통째로 다시 그림
                const answer = turn.a = r.text, model = screen ? r.model : '', scroll = () => { log.scrollTop = log.scrollHeight; };
                saveTurn(text, withCut(answer, r.cut), { conv: homeConv, screen, fix, note: [model, notes].filter(Boolean).join(' · ') });
                pending.node.replaceChildren(...base);
                setAnswer(pending.body, answer);
                if (r.cut) pending.node.append(moreRow(moreDeps, answer, () => [path, req], next => show(next, true)));
                if (r.form_fill?.items?.length) pending.node.append(chatForm.fillCard(r.form_fill, { scroll }));
                const h = target;
                if (h) {
                    const put = el('button.btn.small', { type: 'button', onclick: () => {
                        if (h.insert(cleanAnswer(answer), h.key)) { put.disabled = true; put.textContent = '넣었음'; }
                    } }, `'${h.label}' 칸에 통째로 넣기`);
                    pending.node.append(el('div.hwp-row', put));
                }
                if (blankHelper) pending.node.append(bodyPutButton({ helper: blankHelper, answer: withCut(answer, r.cut), scroll }) || '');
                if (docHelper) pending.node.append(docPutButton({ helper: docHelper, question: text, answer, scroll }) || '');
                pending.node.append(...[refs.chips(r.refs || [])].filter(Boolean), ...memory.answerNotes(0, r.remembered || []),
                    ...(screen ? menuScope.answerExtras(r, text, answer) : []));   // 0.6.156 🔔 다른 메뉴에도 알림 · [↗ ○○ 대화에서 이어 가기]
                if (screen || redo) pending.node.append(gate.used(attachments.length ? usedFiles : [], r.attached, !!redo) || '');
                if (screen) {
                    pending.node.append(...srcs.nodes(r, opts => { widen = opts; question.value = text; ask(); }));
                    srcs.remember(r.sources || []);
                }
                pending.node.append(el('div.dock-note',
                    el('span', model ? `${model} · ` : '', 'AI 답은 틀릴 수 있어요'),
                    el('button.dock-copy', { type: 'button', title: '답 복사', onclick: async e => {
                        try { await copyAnswer(answer); e.target.textContent = '복사됨'; } catch { e.target.textContent = '복사 안 됨'; }
                    } }, '복사')));
            };
            show(r);
        } catch (e) {
            showFail(pending, e); if (!redo && !question.value.trim()) question.value = text;   // 쓴 질문을 돌려줌 (12-28 A26)
        } finally {
            busy = send.disabled = false;
            settle(log);
            log.scrollTop = pending.node.offsetHeight > log.clientHeight - 16 ? log.scrollTop + pending.node.getBoundingClientRect().top - log.getBoundingClientRect().top - 8 : log.scrollHeight;   // 긴 답은 첫 줄부터 (12-15 어색 2)
            menuScope.flush();   // 답을 기다리는 동안 메뉴를 바꿨으면 이제 그 메뉴 대화로
        }
    });
    send.onclick = () => (run.on() ? run.stop() : ask());
    question.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
    });

    const showTurns = rows => {
        srcs.reset();
        turns = [];   // 새 배열로 (앞 배열은 다른 메뉴 대화로 보관 중일 수 있음)
        clear(log, empty);
        empty.hidden = rows.length > 0;
        for (const t of rows) {
            if (t.q) bubble('me', t.q, t.kind === 'ai' && t.screen ? '📄 화면·업무 폴더·첨부 파일을 함께 보냈던 질문 (저장한 기록)' : null, t.a ? `${t.at || ''}`.slice(0, 10) : t.at || '');
            const [a, cut] = splitCut(t.a);
            const b = a && bubble('ai', a, null, t.at || '');
            // 일반 질문(외부 AI 일 수 있음)에는 일반 질문끼리만 이어 붙임. 이 PC 자료로 답한 것은 업무자료 AI 쪽으로만
            if (!t.q || !a || t.kind === 'act') continue;
            const turn = { q: t.q, a, screen: t.kind === 'ai' ? !!t.screen : true }, before = turns.slice();
            turns.push(turn);
            if (cut) savedMore(moreDeps, b, turn, before);
        }
        log.scrollTop = log.scrollHeight;
    };
    const reset = el('button.icon-btn', { type: 'button', title: '새 대화 (지금 대화는 🕘 기록에 남음)', 'aria-label': '새 대화', 'data-lbl': '새 대화', onclick: () => {
        setConv(newConv());
        showTurns([]);
        menuScope?.setFold(null);
        chatFiles.clear();
        gate.reset();
        status.textContent = '';
    } }, '⟲');
    // 0.6.66 문서 단위 저장 + 겹치는 태그 대화 공유
    docScope = createDocScope({
        onOpenConv(id, rows) { setConv(id); showTurns(rows); menuScope?.refreshFold(); },
        onCleared(id, onlyCur) {
            menuScope?.forget(onlyCur ? null : id);
            if (!id || id === conv || onlyCur) { setConv(newConv()); showTurns([]); }
        },
        onStatus(msg) { status.textContent = msg; },
    });
    menuScope = createMenuScope({
        docScope,
        snapshot: () => ({ conv, turns, nodes: [...log.childNodes].filter(n => n !== empty) }),
        restore(snap) {
            setConv(snap.conv);
            turns = snap.turns;
            clear(log, empty, ...snap.nodes); retireCards(log);
            empty.hidden = snap.nodes.length > 0;
            log.scrollTop = log.scrollHeight;
        },
        showSaved(id, rows) { setConv(id); showTurns(rows); },
        fresh() { setConv(newConv()); showTurns([]); },
        isEmpty: () => turns.length === 0 && ![...log.childNodes].some(n => n !== empty),
        isBusy: () => busy,
        convOf: () => conv,
        openSummary: (s, del) => refs.openSummary(s, del),
        onStatus: msg => { status.textContent = msg; },
        show: (...a) => refs.show(...a),
    });
    const historyBtn = el('button.icon-btn', { type: 'button', title: '저장한 대화 보기', 'aria-label': '저장한 대화', 'data-lbl': '기록',
        onclick: () => docScope.toggleHistory(conv) }, '🕘');
    const gear = el('button.icon-btn', { type: 'button', title: 'AI 설정 열기 (설정 → AI)', 'aria-label': 'AI 설정', 'data-lbl': '설정', onclick: () => openSettings('ai') }, '⚙');
    // 📌 고정: 켜면 예전처럼 오른쪽에 늘 붙어 있고, 끄면 오른쪽 끝에서 밀려나오는 창 (0.6.51)
    const pin = el('button.icon-btn.dock-pin', { type: 'button', 'data-lbl': '고정', onclick: () => {
        const pinned = !getLayout().dockPinned;
        setLayout({ dockPinned: pinned });
        if (pinned) { slide.close(); } else { slide.open({ hover: false }); }
    } }, '📌');
    const fold = el('button.icon-btn', { type: 'button', title: 'AI 채팅 닫기 (Esc)', 'aria-label': 'AI 채팅 닫기', 'data-lbl': '닫기', onclick: () => {
        if (getLayout().dockPinned) setLayout({ dockPinned: false });
        slide.close();
    } }, '»');
    const showPin = () => {
        const on = !!getLayout().dockPinned;
        pin.classList.toggle('on', on);
        pin.setAttribute('aria-pressed', String(on));
        pin.title = on ? '고정 풀기: 오른쪽 끝에 마우스를 올리면 밀려나오는 창으로' : '고정: 오른쪽에 늘 붙여 두기';
    };
    on('layout', showPin);
    showPin();

    memory.button.dataset.lbl = '기억';   // 디자인 F4: 머리 단추는 그림 아래 이름
    log.append(empty);
    clear(dock,
        el('div.dock-inner',
            el('header.dock-head', el('h2', 'AI 채팅'), el('div.dock-actions.lbl-btns', reset, memory.button, historyBtn, gear, pin, fold)),
            memory.sheet,
            refs.sheet,
            menuScope.bar,
            docScope.docBar,
            menuScope.extra,
            docScope.shareBox,
            docScope.historyBox,
            chatFiles.dropBanner,
            log,
            el('div.dock-input', helperBox, chatForm.bar, chatFiles.bar, el('div.dock-opts', docLabel, screenLabel, folderLabel), where, question, chatFiles.input,
                el('div.dock-send', chatFiles.pickBtn, status, send))));

    startFormChatImpl = async ({ file, path, prompt, now } = {}) => {   // now: 적은 글을 바로 보냄   // 워드(.docx) 양식만 (한글은 docmake.js fillForm)
        if (now) { question.value = prompt; return ask(); }
        if (folderOn()) { withFolder.checked = true; remember(true, FOLDER_KEY); }
        refresh();
        if (file) await chatForm.setFromOsFile(file);
        else if (path) await chatForm.setFromDeskPath(path);
        if (prompt) { question.value = prompt; question.focus(); }
    };
    chatForm.loadExisting();

    // 0.6.142 메뉴·문서가 바뀌면 그 대화로 (aidock-scope.js)
    on('tab', () => menuScope.sync(false));
    on('view', () => menuScope.onView());

    on('state', () => {
        if (withScreen.dataset.set !== '1') {
            const saved = remembered();
            withScreen.checked = saved === null ? !!store.settings.ai_enabled : saved;
            withScreen.dataset.set = '1';
            const f = remembered(FOLDER_KEY);
            withFolder.checked = f === null ? !!store.settings.ai_enabled : f;
        }
        syncFolderOpt();
        refresh();
    });
    on('settings', () => { syncFolderOpt(); refresh(); });
    on('settings', refresh);
    refresh();
    menuScope.sync(true);
}

build();
helperRender?.();
onDockTask(() => helperRender?.());

const slide = createSlide({ isBusy: () => busy });

export function openDock(opts = { focus: true }) { slide.open(opts); }
export function attachDeskFile(file) { slide.open({ hover: false, focus: true }); attachDeskFileImpl?.(file); }
export function startFormChat(opts = {}) { slide.open({ hover: false, focus: true }); return startFormChatImpl?.(opts); }
// 0.6.144 화면(수행평가 작업대)이 채팅창에 일을 맡김: 계획서 끌어 놓기 → 초안 카드 등
export function writeDocFrom(opts) { slide.open({ hover: false }); return writeDocImpl?.(opts); }
export function fillDocFrom(opts) { slide.open({ hover: false }); return fillDocImpl?.(opts); }
export function putTableInto(opts) { slide.open({ hover: false }); return putTableImpl?.(opts); }   // 평가계획서 표 → 학교 양식 (evalplan-form.js)
export function runDockTask(spec) { slide.open({ hover: false }); return runTaskImpl?.(spec); }
