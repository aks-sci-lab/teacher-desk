// 오른쪽 AI 채팅창 (0.6.33~0.6.68): 화면·업무 폴더·첨부 파일(엑셀·PDF·한글 등) 참고, 문서 단위 저장·태그 공유, 일 시키기 카드.
import { api } from './api.js';
import { askBrowser } from './browser-ai.js';
import { el, clear } from './ui.js';
import { on, emit, showView, getLayout, setLayout, activeTabInfo } from './shell.js';
import { store } from './store.js';
import { actionCard } from './aidock-actions.js';
import { createDocScope } from './aidock-docs.js';
import { createChatFiles } from './aidock-files.js';
import { createChatForm } from './aidock-form.js';
import { openSettings } from './views/settings.js';
import { hasFileDrag } from './filedrag.js';
import { getDockTask, onDockTask, runTask } from './aidock-task.js';

const $ = id => document.getElementById(id);
const WORK = { local: '이 PC의 LM Studio', claude_cli: 'Claude Code CLI', gemini_cli: 'Gemini CLI', codex_cli: 'Codex CLI',
    openai: 'OpenAI API', anthropic: 'Claude API', gemini: 'Gemini API', compat: 'OpenAI 호환 API' };
const GENERAL = { local: '이 PC의 LM Studio', browser: '브라우저 내장 AI', openai: 'OpenAI (외부)', anthropic: 'Claude API (외부)',
    gemini: 'Gemini API (외부)', compat: 'OpenAI 호환 API (외부)', claude_cli: 'Claude Code CLI (외부)', gemini_cli: 'Gemini CLI (외부)', codex_cli: 'Codex CLI (외부)' };
const EXTERNAL = new Set(['openai', 'anthropic', 'gemini', 'compat', 'claude_cli', 'gemini_cli', 'codex_cli']);
const SCREEN_KEY = 'desk.dock.screen';
const DOC_KEY = 'desk.dock.doc';
const FOLDER_KEY = 'desk.dock.folder';
const SCREEN_LIMIT = 12000;   // 서버가 업무자료 AI 에 맞춰 다시 자름 (LM Studio 6,000자 · CLI 12,000자)
const CONV_KEY = 'desk.dock.conv';

// 0.6.46 한글 편집기가 앞에 있으면 고른 칸을 알려 줌: { label, key, text, empty[], title, context, insert(text), insertByLabel(label, text) }
let helper = null;
let helperRender = null;
let attachDeskFileImpl = null;
let startFormChatImpl = null;
let runTaskImpl = null;
export function setDockHelper(h) { helper = h; helperRender?.(); }

// 편집기 칸 도움 질문 (업무자료 AI 로만 — 문서 글이라서). 답은 [칸에 넣기] 를 눌러야 문서에 들어감
const HELP = {
    polish: ['문장 다듬기', '[고른 칸]의 글을 학교 문서에 맞게 자연스럽게 다듬어 줘. 사실·날짜·숫자·이름은 바꾸지 마. 다듬은 글만 답해 (설명·따옴표 없이). 여러 줄이면 줄을 그대로 살려.'],
    fill: ['빈칸 채우기', '[고른 칸]에 들어갈 글을 문서의 다른 칸과 참고 자료를 보고 써 줘. 자료에 없는 날짜·이름·숫자는 지어내지 말고 (확인 필요)라고 써. 칸에 넣을 글만 답해 (설명 없이).'],
    short: ['짧게', '[고른 칸]의 글을 뜻은 그대로 두고 짧게 줄여 줘. 줄인 글만 답해 (설명 없이).'],
    formal: ['공문체로', '[고른 칸]의 글을 개조식 공문체(~함, ~임, ~예정)로 바꿔 줘. 바꾼 글만 답해 (설명 없이).'],
    all: ['빈칸 전부', '이 문서의 빈칸에 들어갈 글을 문서의 다른 칸과 참고 자료를 보고 써 줘. 자료에 없는 날짜·이름·숫자는 (확인 필요)라고 써. '
        + '한 칸에 한 줄씩 "칸이름: 넣을 글" 모양으로만 답해. 채울 빈칸: '],
};
const cleanAnswer = t => String(t || '').trim().replace(/^```\w*\n?|```$/g, '').replace(/^(다듬은|줄인|바꾼|넣을)\s*글\s*[:：]\s*/, '')
    .replace(/^["'“”‘’「」]+|["'“”‘’「」]+$/g, '').trim();

const turns = [];   // { q, a, screen: true/false } — 화면을 같이 보낸 대화는 화면 질문에만, 일반 질문은 일반 질문에만 붙임
let busy = false;
const newConv = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
let conv = (() => { try { return localStorage.getItem(CONV_KEY) || ''; } catch { return ''; } })();
function setConv(id) { conv = id; try { localStorage.setItem(CONV_KEY, id); } catch { /* 저장 못 해도 됨 */ } }

let docScope = null;

// 대화 한 번을 이 PC 에 저장 (설정에서 끄면 서버가 저장하지 않음). 실패해도 채팅은 그대로
function saveTurn(q, a, opts = {}) {
    if (!conv) setConv(newConv());
    const d = docScope?.currentDoc();
    api.post('/api/ai/chat/log', {
        conv, q, a: String(a || '').slice(0, 20000), screen: !!opts.screen, note: opts.note || '', kind: opts.kind || 'ai',
        doc_key: d?.key || '', doc_title: d?.title || '',
    }).catch(() => {});
}

// 보이는 글만 (단추·고르기 칸 글자는 빼서 AI 가 읽기 쉽게)
function visibleText(root) {
    if (!root) return '';
    const out = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.nodeValue.trim();
        const p = n.parentElement;
        if (!t || !p || p.closest('button, select, script, style, [aria-hidden="true"]')) continue;
        if (!p.getClientRects().length) continue;   // 숨은 칸
        out.push(t);
    }
    return out.join('\n');
}

// 지금 보고 있는 화면: 열린 팝업 > 앞에 있는 떠 있는 문서 창(0.6.136) > 작업 영역의 탭 > 목록 패널
export function screenText() {
    const popup = [...document.querySelectorAll('.popup-pane')].pop();
    const win = !popup ? document.querySelector('#dw-layer .dw.focus:not([hidden])') : null;
    const tab = document.querySelector('#tab-list .tab.on');
    const pane = popup || win?.querySelector('.dw-body > *') || document.querySelector('#editor .pane.on');
    let title = popup ? (popup.closest('.modal')?.querySelector('.modal-head h2')?.textContent || '')
        : win ? (win.querySelector('.dw-title')?.textContent || '') : (tab?.title || '');
    let text = visibleText(pane);
    if (pane) {
        // 입력 칸에 쓴 글(문서 작성 등)도 함께. 비밀번호·숨은 칸은 뺌
        const typed = [...pane.querySelectorAll('textarea, input[type=text], input[type=search]')]
            .filter(f => f.value.trim() && f.offsetParent !== null).map(f => f.value.trim());
        if (typed.length) text += '\n[입력한 글]\n' + typed.join('\n');
    }
    // 목록 패널(수신함 목록·출석부 반 목록 등)이 보이면 그 글도 뒤에 붙임
    const side = $('side');
    const sideText = !popup && side && side.offsetParent !== null ? visibleText($('side-body')).trim() : '';
    if (sideText) text = `${text.trim()}\n[왼쪽 목록: ${$('side-title')?.textContent || ''}]\n${sideText.slice(0, 2500)}`;
    if (!title) title = $('side-title')?.textContent || '';
    text = text.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    return { title: title.trim(), text: text.length > SCREEN_LIMIT ? text.slice(0, SCREEN_LIMIT) : text, full: text.length };
}

function remembered(key = SCREEN_KEY) {
    try { const v = localStorage.getItem(key); return v === null ? null : v === '1'; } catch { return null; }
}
function remember(v, key = SCREEN_KEY) { try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* 저장 못 해도 됨 */ } }

// 업무 폴더 파일 한 줄 + [열기]·[폴더에서 보기] (0.6.37)
async function openFile(path, select, btn) {
    try {
        await api.post('/api/filetags/open', { path, select });
        if (!select) emit('file-opened', path);
    } catch (e) {
        btn.textContent = '⚠';
        btn.title = e.message || String(e);
    }
}
export function fileRow(f, canOpen = true) {
    const meta = [f.year ? `${f.year}학년도` : '', f.dir || ''].filter(Boolean).join(' · ');
    const sum = (f.summary || f.snippet || '').trim();
    const fallback = f.error ? '내용을 읽지 못한 파일' : '아직 요약이 없습니다';
    return el('li.dock-file',
        el('div.dock-file-name', { title: f.path }, f.name || f.path),
        meta && el('div.dock-file-meta', meta),
        sum ? el('div.dock-file-sum', sum) : el('div.dock-file-meta', fallback),
        canOpen && el('div.dock-file-btns',
            el('button.btn.small', { type: 'button', onclick: e => openFile(f.path, false, e.target) }, '열기'),
            el('button.btn.small', { type: 'button', onclick: e => openFile(f.path, true, e.target) }, '폴더에서 보기'),
            /\.hwpx?$/i.test(f.path) && el('button.btn.small', { type: 'button', title: '앱 안 한글 편집기로 열기',
                onclick: async () => (await import('./views/hwpedit.js')).openHwpEditor({ path: f.path, name: f.name }) }, '✎ 편집기로')));
}

function build() {
    const dock = $('dock');
    const log = el('div.dock-log', { role: 'log', 'aria-live': 'polite' });
    const empty = el('div.dock-empty',
        el('p', '무엇이든 물어보세요.'),
        el('p.small.muted', "'지금 화면 같이 보내기' 를 켜 두면 보고 있는 화면(브리핑·수신함 자료·시간표 등)을 함께 읽고 답합니다."),
        el('p.small.muted', '일정·할 일 넣기, 쿨메신저 쪽지·답장, 결석계·조퇴증, 파일 정리, 문서 초안도 시킬 수 있어요. 실행 전에 꼭 확인 단추가 나옵니다.'),
        el('div.dock-examples', ['이 화면 세 줄로 요약해 줘', '이 공문에서 내가 할 일은?', '협의회 회의록 양식 찾아줘', '내일 3시 학년 협의회 일정 넣어 줘',
            '김철수 선생님께 "회의 자료 보냈습니다" 쪽지 보내 줘', '7번 병결 결석계 써 줘 12/1', '업무 폴더 파일 정리해 줘']
            .map(t => el('button.btn.small', { type: 'button', onclick: () => { question.value = t; question.focus(); } }, t))));
    const withScreen = el('input', { type: 'checkbox' });
    const screenLabel = el('label.check.dock-opt', withScreen, el('span', '지금 화면 같이 보내기'));
    const withDoc = el('input', { type: 'checkbox', checked: remembered(DOC_KEY) !== false });
    const docSpan = el('span', '지금 문서 같이 보내기');
    const docLabel = el('label.check.dock-opt', { hidden: true, title: '열려 있는 한글 문서 전체 본문을 AI 에 함께 보내 묻습니다 (학생 이름 가림)' },
        withDoc, docSpan);
    const withFolder = el('input', { type: 'checkbox' });
    const folderLabel = el('label.check.dock-opt', { title: '파일 탐색기에서 읽어 둔 업무 폴더 파일 중 질문과 관계있는 것을 함께 읽고 답합니다' },
        withFolder, el('span', '업무 폴더도 참고'));
    const where = el('p.dock-where');
    const consent = el('input', { type: 'checkbox' });
    const consentLabel = el('label.check.dock-opt', consent, el('span', '공개 질문이며 외부 전송을 확인했습니다 (매번)'));
    const question = el('textarea', { rows: 3, maxLength: 2000, placeholder: '질문 입력 · 파일 Ctrl+V 붙여넣기/끌어다 놓기 · Enter 보내기', 'aria-label': 'AI 에게 질문' });
    const send = el('button.btn.primary.small', { type: 'button' }, '보내기');
    const helperBox = el('div.dock-helper', { hidden: true });
    const status = el('span.dock-status.small.muted', { role: 'status' });
    let chatFiles = null;
    let chatForm = null;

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
            where.textContent = `보낼 곳: ${WORK[g] || GENERAL[g] || g} · ${g === 'local' ? '학생 이름 가림' : '개인정보 가려서 보냄'}` + (s.ai_enabled ? '' : ' · ⚠ 설정 → AI 에서 AI 쓰기가 꺼져 있음');
        } else {
            where.textContent = `보낼 곳: ${GENERAL[g] || WORK[g] || g} · 일반 질문 (화면·업무 폴더·앞 대화 안 보냄)`;
        }
        where.classList.toggle('warn', screen && !s.ai_enabled);
        consentLabel.hidden = screen || !EXTERNAL.has(g);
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
            if (rawFile) await chatForm.setFromOsFile(rawFile);
            else if (deskPath) await chatForm.setFromDeskPath(deskPath);
        },
    });
    attachDeskFileImpl = f => chatFiles.addDeskFile(f);
    withScreen.onchange = () => { remember(withScreen.checked); consent.checked = false; helperRender?.(); };
    withDoc.onchange = () => { remember(withDoc.checked, DOC_KEY); consent.checked = false; refresh(); };
    withFolder.onchange = () => { remember(withFolder.checked, FOLDER_KEY); consent.checked = false; refresh(); };
    question.addEventListener('input', () => { consent.checked = false; });

    const bubble = (who, text, note) => {
        empty.hidden = true;
        const body = el('div.dock-text', text);
        const node = el(`div.dock-msg.${who}`, body, note ? el('div.dock-note', note) : null);
        log.append(node);
        log.scrollTop = log.scrollHeight;
        return { node, body };
    };

    // "○○ 양식 찾아줘": AI 없이 업무 폴더에서 바로 (파일 찾기 말이 아니면 false)
    const tryFind = async text => {
        let r;
        try { r = await api.post('/api/filetags/find', { question: text }); } catch { return false; }
        if (!r.match) return false;
        bubble('me', text);
        question.value = '';
        const what = [r.year ? `${r.year}학년도` : '', r.form ? '양식' : ''].filter(Boolean).join(' · ');
        const head = r.files.length
            ? `업무 폴더에서 찾은 파일 ${r.files.length}개${what ? ` (${what})` : ''}`
            : !r.indexed ? '업무 폴더 파일을 아직 읽지 않았습니다. 📁 파일 탐색기에서 업무 폴더를 고르고 [읽기 시작]을 눌러 주세요.'
                : `업무 폴더에서 맞는 파일을 못 찾았습니다${what ? ` (${what})` : ''}. 다른 낱말로 적어 보거나 🏷 파일 탐색기에서 태그로 찾아 보세요.`;
        const m = bubble('ai', head);
        if (r.files.length) {
            m.node.append(el('ul.dock-files', r.files.map(f => fileRow(f, r.can_open))));
            m.node.append(el('div.dock-note', el('span', 'AI 없이 이 PC 의 색인·태그로 찾았어요 · '),
                el('button.dock-copy', { type: 'button', onclick: () => showView('files') }, '파일 탐색기 열기')));
        }
        turns.push({ q: text, a: head, screen: true });   // 업무 폴더 파일 이름이라 업무자료 AI 질문에만 이어 붙임
        saveTurn(text, head + (r.files.length ? '\n' + r.files.map(f => `- ${f.name || f.path}`).join('\n') : ''), { kind: 'find' });
        log.scrollTop = log.scrollHeight;
        return true;
    };

    // 일 시키기·읽기 명령: AI 없이 규칙으로 (0.6.38). 알아들으면 카드·답을 보여 주고 true
    const tryAction = async text => {
        let r;
        const tab = activeTabInfo();
        try {
            r = await api.post('/api/ai/chat/plan', { question: text, item_id: Number.isInteger(tab?.itemId) ? tab.itemId : undefined });
        } catch { return false; }
        if (!r.match) return false;
        bubble('me', text);
        question.value = '';
        if (r.answer) {
            const m = bubble('ai', r.answer);
            m.node.append(el('div.dock-note', 'AI 없이 이 PC 의 자료로 바로 답했어요'));
            turns.push({ q: text, a: r.answer, screen: true });   // 이 PC 자료라 업무자료 AI 질문에만 이어 붙임
            saveTurn(text, r.answer, { kind: 'answer' });
            return true;
        }
        const plan = { ...r.plan, cool_ready: r.cool_ready };
        if (plan.kind === 'open') {
            showView(plan.view);
            const msg = `📂 ${plan.label} 화면을 열었습니다.`;
            bubble('ai', msg);
            saveTurn(text, msg, { kind: 'act' });
            return true;
        }
        empty.hidden = true;
        let saved = false;
        const node = actionCard(plan, {
            scroll: () => { log.scrollTop = log.scrollHeight; },
            done: msg => { saveTurn(saved ? '' : text, msg, { kind: 'act' }); saved = true; },
        });
        if (!node) return false;
        log.append(el('div.dock-msg.ai.dock-msg-card', node));
        log.scrollTop = log.scrollHeight;
        return true;
    };

    // 편집기 칸 도움: 고른 칸 + 문서 칸 목록을 화면 글로 보내고, 답 아래 [칸에 넣기]
    const askHelper = async kind => {
        const h = helper;
        if (!h || busy) return;
        const [label, prompt] = HELP[kind];
        const q = kind === 'all' ? prompt + (h.empty.join(', ') || '(없음)') : prompt;
        bubble('me', `✎ ${h.label}: ${label}`, `📄 ${h.title} 함께 보냄`);
        const pending = bubble('ai', '답을 만드는 중…');
        pending.node.classList.add('wait');
        busy = true;
        send.disabled = true;
        try {
            const sharedConvs = docScope?.sharedConvIds() || [];
            const attachments = chatFiles?.payload() || [];
            const r = await api.post('/api/ai/chat', { question: q, screen: h.context.slice(0, SCREEN_LIMIT), view: h.title,
                history: [], folder: withFolder.checked, shared_convs: sharedConvs, attachments });
            const answer = cleanAnswer(r.text);
            pending.node.classList.remove('wait');
            saveTurn(`✎ ${h.label}: ${label}`, answer, { screen: true, note: r.model || '' });
            if (kind === 'all') {
                pending.body.textContent = '빈칸에 넣을 글이에요. 하나씩 보고 넣으세요.';
                const lines = answer.split('\n').map(x => x.replace(/^[-*·\s]+/, '').match(/^\[?([^:：\]]{1,20})\]?\s*[:：]\s*(.+)$/)).filter(Boolean);
                for (const [, name, val] of lines) {
                    const want = name.replace(/\s/g, '');
                    const lab = h.empty.find(x => x.replace(/\s/g, '') === want);
                    if (!lab) continue;
                    const put = el('button.btn.small', { type: 'button', onclick: () => {
                        if (h.insertByLabel(lab, val.trim())) { put.disabled = true; put.textContent = '넣었음'; }
                    } }, '넣기');
                    pending.node.append(el('div.dock-fill', el('div', el('b', lab), el('div', val.trim())), put));
                }
                if (!pending.node.querySelector('.dock-fill')) pending.body.textContent = answer;
            } else {
                pending.body.textContent = answer;
                const put = el('button.btn.small.primary', { type: 'button', onclick: () => {
                    if (h.insert(answer, h.key)) { put.disabled = true; put.textContent = '넣었음'; }
                } }, '칸에 넣기');
                pending.node.append(el('div.hwp-row', put));
            }
            pending.node.append(el('div.dock-note', `${r.model ? `${r.model} · ` : ''}AI 답은 틀릴 수 있어요 · 넣은 뒤에도 [되돌리기] 됨`));
        } catch (e) {
            pending.node.classList.remove('wait');
            pending.node.classList.add('err');
            pending.body.textContent = e.message || String(e);
        } finally {
            busy = false;
            send.disabled = false;
            log.scrollTop = log.scrollHeight;
        }
    };
    // 0.6.143 화면의 일(수행평가 작업대 등): 그 화면 단추 + '지금 화면 같이 보내기' 켠 질문은 그 화면이 받음
    const taskDeps = {
        bubble, busy: () => busy, setBusy: v => { busy = v; send.disabled = v; },
        history: () => turns.filter(t => t.screen).slice(-6).map(({ q, a }) => ({ q, a })),
        done: (q, a, model) => { turns.push({ q, a, screen: true }); saveTurn(q, a, { screen: true, note: model }); },
        scroll: () => { log.scrollTop = log.scrollHeight; }, status: msg => { status.textContent = msg; },
    };
    runTaskImpl = spec => runTask(spec, taskDeps);
    helperRender = () => {
        const task = getDockTask();
        const hasSlot = !!(helper && helper.label);
        helperBox.hidden = !hasSlot && !task;
        refresh();
        if (!hasSlot && task) {
            clear(helperBox, el('div', `🧱 ${task.title}`, el('span.small.muted', withScreen.checked ? ` · ${task.hint || '말로 시키면 이 화면을 고쳐요'}` : " · '지금 화면 같이 보내기'를 켜면 이 화면이 받아요")),
                el('div.hwp-row', (task.buttons || []).map(b => el('button.btn.small', { type: 'button', title: b.title || '', onclick: () => b.run() }, b.label))));
            return;
        }
        if (!hasSlot) return;
        clear(helperBox, el('div', '✎ 고른 칸: ', el('b', helper.label)),
            el('div.hwp-row', Object.entries(HELP).filter(([k]) => k !== 'all' || helper.empty.length)
                .map(([k, [label]]) => el('button.btn.small', { type: 'button', onclick: () => askHelper(k) }, label))));
    };

    const ask = async () => {
        const text = question.value.trim();
        if (!text || busy) return;
        if (chatFiles.loading()) { status.textContent = '첨부한 파일을 아직 읽는 중입니다. 잠시만 기다려 주세요.'; return; }
        const attachments = chatFiles.payload();
        const sendDoc = hasActiveDoc() && withDoc.checked;
        const formMode = chatForm.isActive();
        const task = getDockTask();
        if (task && withScreen.checked && !attachments.length && !sendDoc && !formMode && !helper?.label) {
            question.value = '';
            await runTaskImpl({ me: text, note: `🧱 ${task.title} 함께 보냄`, run: history => task.ask(text, history) });
            return;
        }
        if (!attachments.length && !sendDoc && !formMode) {
            busy = true;
            let found = false;
            try { found = await tryAction(text) || await tryFind(text); } finally { busy = false; }
            if (found) return;
        }
        const screen = withScreen.checked || withFolder.checked || attachments.length > 0 || sendDoc || formMode;
        const g = generalProvider();
        if (!screen && EXTERNAL.has(g) && !consent.checked) {
            status.textContent = '외부 AI 로 보내기 전에 확인 칸을 체크하세요.';
            consentLabel.classList.add('flash');
            setTimeout(() => consentLabel.classList.remove('flash'), 1200);
            return;
        }
        const shot = withScreen.checked ? screenText() : null;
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
            withFolder.checked ? '📁 업무 폴더 참고' : '',
            sharedConvs.length ? `🔗 관련 문서 대화 ${sharedConvs.length}개 참고` : ''].filter(Boolean).join(' · ');
        bubble('me', text, notes || null);
        question.value = '';
        const confirmed = consent.checked;
        consent.checked = false;
        const target = screen && helper?.label ? helper : null;   // 보낼 때의 칸 — 답 기다리는 동안 다른 칸으로 옮겨도 이 칸에 넣음 (리뷰 반영)
        const pending = bubble('ai', '답을 만드는 중…');
        pending.node.classList.add('wait');
        busy = true;
        send.disabled = true;
        status.textContent = '';
        try {
            let answer, model = '', sources = [], formFill = null;
            if (screen) {
                const history = turns.filter(t => t.screen).slice(-10).map(({ q, a }) => ({ q, a }));
                const r = await api.post('/api/ai/chat', { question: text, screen: combinedScreen, view: (docBody ? helper.docName : (shot ? shot.title : '')),
                    history, folder: withFolder.checked, shared_convs: sharedConvs, attachments, form_mode: formMode });
                answer = r.text;
                model = r.model;
                sources = r.sources || [];
                formFill = r.form_fill || null;
            } else if (g === 'browser') {
                answer = await askBrowser(text, { progress: m => { pending.body.textContent = m; } });
            } else {
                // 리뷰 반영: 같은 AI 로 나눈 일반 질문만 이어 붙임 (로컬 AI 대화가 외부로 자동으로 가지 않게)
                const history = turns.filter(t => !t.screen && t.provider === g).slice(-4).map(({ q, a }) => ({ q, a }));
                answer = (await api.post('/api/ai/question', { provider: g, question: text, confirmed, history })).text;
            }
            turns.push({ q: text, a: answer, screen, provider: screen ? '' : g });
            saveTurn(text, answer, { screen, note: [model, notes].filter(Boolean).join(' · ') });
            pending.node.classList.remove('wait');
            pending.body.textContent = answer;
            if (formFill && formFill.items?.length) {
                pending.node.append(chatForm.fillCard(formFill, {
                    scroll: () => { log.scrollTop = log.scrollHeight; },
                }));
            }
            const h = target;
            if (h) {
                const put = el('button.btn.small', { type: 'button', onclick: () => {
                    if (h.insert(cleanAnswer(answer), h.key)) { put.disabled = true; put.textContent = '넣었음'; }
                } }, `'${h.label}' 칸에 넣기`);
                pending.node.append(el('div.hwp-row', put));
            }
            if (sources.length) {
                pending.node.append(el('div.dock-note', '📁 함께 읽은 업무 폴더 파일'),
                    el('ul.dock-files', sources.map(f => fileRow(f, true))));
            }
            pending.node.append(el('div.dock-note',
                el('span', model ? `${model} · ` : '', 'AI 답은 틀릴 수 있어요'),
                el('button.dock-copy', { type: 'button', title: '답 복사', onclick: async e => {
                    try { await navigator.clipboard.writeText(answer); e.target.textContent = '복사됨'; } catch { e.target.textContent = '복사 안 됨'; }
                } }, '복사')));
        } catch (e) {
            pending.node.classList.remove('wait');
            pending.node.classList.add('err');
            pending.body.textContent = e.message || String(e);
        } finally {
            busy = false;
            send.disabled = false;
            log.scrollTop = log.scrollHeight;
        }
    };
    send.onclick = ask;
    question.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(); }
    });

    const showTurns = rows => {
        turns.length = 0;
        clear(log, empty);
        empty.hidden = rows.length > 0;
        for (const t of rows) {
            if (t.q) bubble('me', t.q, t.kind === 'ai' && t.screen ? '📄 화면·업무 폴더·첨부 파일을 함께 보냈던 질문 (저장한 기록)' : null);
            if (t.a) bubble('ai', t.a);
            // 일반 질문(외부 AI 일 수 있음)에는 일반 질문끼리만 이어 붙임. 이 PC 자료로 답한 것은 업무자료 AI 쪽으로만
            if (t.q && t.a && t.kind !== 'act') turns.push({ q: t.q, a: t.a, screen: t.kind === 'ai' ? !!t.screen : true });
        }
        log.scrollTop = log.scrollHeight;
    };
    const reset = el('button.icon-btn', { type: 'button', title: '새 대화 (지금 대화는 🕘 기록에 남음)', 'aria-label': '새 대화', onclick: () => {
        setConv(newConv());
        showTurns([]);
        chatFiles.clear();
        status.textContent = '';
    } }, '⟲');
    // 0.6.66 문서 단위 저장 + 겹치는 태그 대화 공유
    docScope = createDocScope({
        onOpenConv(id, rows) { setConv(id); showTurns(rows); },
        onCleared(id, onlyCur) {
            if (!id || id === conv || onlyCur) { setConv(newConv()); showTurns([]); }
        },
        onStatus(msg) { status.textContent = msg; },
    });
    const historyBtn = el('button.icon-btn', { type: 'button', title: '저장한 대화 보기', 'aria-label': '저장한 대화',
        onclick: () => docScope.toggleHistory(conv) }, '🕘');
    const gear = el('button.icon-btn', { type: 'button', title: 'AI 설정 열기 (설정 → AI)', 'aria-label': 'AI 설정', onclick: () => { showView('settings'); openSettings('ai'); } }, '⚙');
    // 📌 고정: 켜면 예전처럼 오른쪽에 늘 붙어 있고, 끄면 오른쪽 끝에서 밀려나오는 창 (0.6.51)
    const pin = el('button.icon-btn.dock-pin', { type: 'button', onclick: () => {
        const pinned = !getLayout().dockPinned;
        setLayout({ dockPinned: pinned });
        if (pinned) { slide.close(); } else { slide.open({ hover: false }); }
    } }, '📌');
    const fold = el('button.icon-btn', { type: 'button', title: 'AI 채팅 닫기 (Esc)', 'aria-label': 'AI 채팅 닫기', onclick: () => {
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

    log.append(empty);
    clear(dock,
        el('div.dock-inner',
            el('header.dock-head', el('h2', 'AI 채팅'), el('div.dock-actions', reset, historyBtn, gear, pin, fold)),
            docScope.docBar,
            docScope.shareBox,
            docScope.historyBox,
            chatFiles.dropBanner,
            log,
            el('div.dock-input', helperBox, chatForm.bar, chatFiles.bar, el('div.dock-opts', docLabel, screenLabel, folderLabel, consentLabel), where, question, chatFiles.input,
                el('div.dock-send', chatFiles.pickBtn, status, send))));

    startFormChatImpl = async ({ file, path, prompt, useScreen } = {}) => {
        if (useScreen) { withScreen.checked = true; remember(true); }
        if (store.settings?.folderdoc_folder) { withFolder.checked = true; remember(true, FOLDER_KEY); }
        refresh();
        if (file) await chatForm.setFromOsFile(file);
        else if (path) await chatForm.setFromDeskPath(path);
        if (prompt) { question.value = prompt; question.focus(); }
    };
    chatForm.loadExisting();

    // 탭이 바뀔 때 그 문서(또는 일반 대화)의 저장한 대화로 자동 전환
    let scopeKey = null;
    let scopeTitle = '';
    let scopeSeq = 0;
    const syncScope = (force = false) => {
        const tabDoc = activeTabInfo()?.doc || null;
        const nextKey = tabDoc?.key || '';
        const nextTitle = tabDoc?.title || '';
        if (!force && nextKey === scopeKey) {
            if (nextTitle !== scopeTitle && tabDoc) { scopeTitle = nextTitle; docScope.setScope(tabDoc); }
            return;
        }
        if (busy) return;   // 답을 만드는 중에는 대화를 덮지 않음
        scopeKey = nextKey;
        scopeTitle = nextTitle;
        const mine = ++scopeSeq;
        docScope.setScope(tabDoc);
        const qs = `?doc_key=${encodeURIComponent(nextKey)}${tabDoc?.path ? `&tag_path=${encodeURIComponent(tabDoc.path)}` : ''}`;
        api.get(`/api/ai/chat/log${qs}`).then(r => {
            if (mine !== scopeSeq) return;
            docScope.setScope(tabDoc, r);
            if (!r.save) return;
            if (r.conv && r.turns?.length) {
                setConv(r.conv);
                showTurns(r.turns);
            } else {
                setConv(newConv());
                showTurns([]);
            }
        }).catch(() => {});
    };
    on('tab', () => syncScope(false));

    on('state', () => {
        if (withScreen.dataset.set !== '1') {
            const saved = remembered();
            withScreen.checked = saved === null ? !!store.settings.ai_enabled : saved;
            withScreen.dataset.set = '1';
            const f = remembered(FOLDER_KEY);
            withFolder.checked = f === null ? !!store.settings.ai_enabled : f;
        }
        refresh();
    });
    on('settings', refresh);
    refresh();
    syncScope(true);
}

build();
helperRender?.();
onDockTask(() => helperRender?.());

// ---------------------------------------------------------------- 밀려나오는 창 (0.6.51)
// 선생님 제안: 마우스가 오른쪽 끝에 가면 옆에서 밀려나오는 창.
// - 오른쪽 끝 얇은 'AI' 띠에 마우스를 1초 올려 두면 밀려나옴 → 5초 동안 누르거나 쓰지 않으면 다시 들어감
//   (창 위에 마우스가 있는 동안은 읽는 중으로 보고 기다렸다가, 창 밖으로 나간 뒤 5초)
// - 창 안을 누르거나 글을 쓰기 시작하면 저절로 닫히지 않음 → 바깥을 누르거나 Esc·» 로 닫기
// - 띠를 누르거나 Ctrl+J (또는 Ctrl+Shift+Space) 로도 바로 열고 입력 칸으로
// - 📌 고정을 켜면 예전처럼 오른쪽에 늘 붙어 있음 (화면 배치에 저장)
const OPEN_DELAY = 1000;
const IDLE_CLOSE = 5000;
const slide = (() => {
    const app = $('app');
    const dock = $('dock');
    const rail = el('div#dock-rail', { title: 'AI 채팅 (마우스를 올려 두거나 누르기 · Ctrl+J)', onclick: () => open({ hover: false, focus: true }) },
        el('button.dock-rail-tab', { type: 'button', 'aria-label': 'AI 채팅 열기 (Ctrl+J)' },
            el('span.dock-rail-ico', '✦'), el('span.dock-rail-lbl', 'AI')));
    app.append(rail);
    let shown = false;
    let engaged = false;   // 누르거나 썼으면 저절로 닫히지 않음
    let over = false;
    let openTimer = 0;
    let closeTimer = 0;
    const floating = () => !getLayout().dockPinned && app.classList.contains('dock-float');
    const textarea = () => dock.querySelector('.dock-input textarea');

    function setShown(v) {
        shown = v;
        dock.classList.toggle('slid', v);
        app.classList.toggle('dock-slid', v);
        rail.querySelector('button').setAttribute('aria-expanded', String(v));
    }
    function armClose() {
        clearTimeout(closeTimer);
        if (!shown || engaged || over || !floating()) return;
        closeTimer = setTimeout(() => {
            if (engaged || over || busy || textarea()?.value.trim()) return;   // 쓰는 중·답 기다리는 중이면 그대로
            close();
        }, IDLE_CLOSE);
    }
    function open({ hover = false, focus = false } = {}) {
        clearTimeout(openTimer);
        if (!floating()) { if (focus) setTimeout(() => textarea()?.focus(), 0); return; }
        if (!shown) setShown(true);
        if (!hover) engaged = true;
        armClose();
        if (focus) setTimeout(() => textarea()?.focus(), 0);
    }
    function close() {
        clearTimeout(openTimer);
        clearTimeout(closeTimer);
        engaged = false;
        if (!shown) return;
        if (dock.contains(document.activeElement)) document.activeElement.blur();
        setShown(false);
    }
    function engage() {
        if (!shown || !floating()) return;
        engaged = true;
        clearTimeout(closeTimer);
    }

    // 오른쪽 끝 띠: 1초 머물면 열림 · 파일을 끌어오면 바로 열림
    rail.addEventListener('pointerenter', e => {
        if (e.pointerType === 'touch' || shown) return;
        clearTimeout(openTimer);
        openTimer = setTimeout(() => open({ hover: true }), OPEN_DELAY);
    });
    rail.addEventListener('pointerleave', () => clearTimeout(openTimer));
    const onRailDrag = e => {
        if (!hasFileDrag(e)) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        open({ hover: true });
    };
    rail.addEventListener('dragenter', onRailDrag);
    rail.addEventListener('dragover', onRailDrag);
    // 창 위에 있는 동안은 기다리고, 나가면 다시 5초
    dock.addEventListener('pointerenter', () => { over = true; clearTimeout(closeTimer); });
    dock.addEventListener('pointerleave', () => { over = false; armClose(); });
    dock.addEventListener('dragenter', e => { if (hasFileDrag(e)) { over = true; clearTimeout(closeTimer); } });
    dock.addEventListener('pointerdown', engage);
    dock.addEventListener('keydown', engage);
    dock.addEventListener('input', engage);
    // 단추·칸으로 들어오면(Tab, 한글 편집기 'AI 도움') 열어 둠
    dock.addEventListener('focusin', () => { if (floating() && !shown) setShown(true); engage(); });

    // 바깥을 누르면 닫힘 (AI 채팅창에서 띄운 확인 창 안을 누를 때, 또는 문서 작성 중 직접 연 채팅은 문서 편집 클릭에도 유지)
    document.addEventListener('pointerdown', e => {
        if (!shown || !floating()) return;
        const t = e.target;
        if (dock.contains(t) || rail.contains(t) || t.closest?.('.modal-back, .sr-pop, #find, #toasts')) return;
        if (engaged && app.dataset?.view === 'documents' && t.closest?.('#main')) return;
        close();
    }, true);
    window.addEventListener('keydown', e => {
        // Ctrl+J: 열고 입력 칸으로 (열려 있고 입력 칸에 있으면 닫기). 한글 편집기 단축키와 겹치지 않음
        const ctrlJ = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyJ';
        const ctrlSpace = e.ctrlKey && e.shiftKey && e.code === 'Space';
        if (ctrlJ || ctrlSpace) {
            e.preventDefault();
            if (ctrlJ && shown && engaged && dock.contains(document.activeElement)) close();
            else open({ focus: true });
            return;
        }
        if (e.key === 'Escape' && shown && floating() && !e.isComposing) {
            const inDock = dock.contains(e.target);
            if (!inDock && document.querySelector('.modal-back')) return;   // 확인 창이 떠 있으면 그 창부터
            if (inDock) e.preventDefault();
            close();
        }
    });
    // 고정을 켜고 끌 때
    on('layout', () => { if (!floating()) { clearTimeout(closeTimer); setShown(false); engaged = false; } });
    return { open, close };
})();

export function openDock(opts = { focus: true }) { slide.open(opts); }
export function attachDeskFile(file) { slide.open({ hover: false, focus: true }); attachDeskFileImpl?.(file); }
export function startFormChat(opts = {}) { slide.open({ hover: false, focus: true }); return startFormChatImpl?.(opts); }
// 0.6.143 화면(수행평가 작업대)이 채팅창에 일을 맡김: 계획서 끌어 놓기 → 초안 카드 등
export function runDockTask(spec) { slide.open({ hover: false }); return runTaskImpl?.(spec); }
