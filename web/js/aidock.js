// 오른쪽 AI 채팅창 (0.6.33): 모든 화면 옆에 늘 떠 있는 AI 대화창. 접기·펴기·너비 조절은 화면 배치(layout)에 저장.
// - '지금 화면 같이 보내기' 를 켜면 작업 영역의 글을 함께 보냄 → 업무자료 AI(설정, 기본 이 PC 의 LM Studio)로만, 학생 이름 가림.
// - 끄면 일반 질문(AI 질문 화면에서 고른 방식). 외부 AI 면 지금처럼 매번 확인 체크.
// - 대화는 이 창에만 잠깐 두고 저장하지 않음 (새로 고치면 사라짐).
import { api } from './api.js';
import { askBrowser } from './browser-ai.js';
import { el, clear } from './ui.js';
import { on, showView, getLayout, setLayout } from './shell.js';
import { store } from './store.js';

const $ = id => document.getElementById(id);
const WORK = { local: '이 PC의 LM Studio', claude_cli: 'Claude Code CLI', gemini_cli: 'Gemini CLI', codex_cli: 'Codex CLI' };
const GENERAL = { local: '이 PC의 LM Studio', browser: '브라우저 내장 AI', openai: 'OpenAI (외부)', anthropic: 'Claude API (외부)',
    gemini: 'Gemini API (외부)', claude_cli: 'Claude Code CLI (외부)', gemini_cli: 'Gemini CLI (외부)', codex_cli: 'Codex CLI (외부)' };
const EXTERNAL = new Set(['openai', 'anthropic', 'gemini', 'claude_cli', 'gemini_cli', 'codex_cli']);
const SCREEN_KEY = 'desk.dock.screen';
const SCREEN_LIMIT = 6000;

const turns = [];   // { q, a, screen: true/false } — 화면을 같이 보낸 대화만 다음 질문에 붙임
let busy = false;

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

// 지금 보고 있는 화면: 열린 팝업 > 작업 영역의 탭 > 목록 패널
export function screenText() {
    const popup = [...document.querySelectorAll('.popup-pane')].pop();
    const tab = document.querySelector('#tab-list .tab.on');
    const pane = popup || document.querySelector('#editor .pane.on');
    let title = popup ? (popup.closest('.modal')?.querySelector('.modal-head h2')?.textContent || '') : (tab?.title || '');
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

function remembered() {
    try { const v = localStorage.getItem(SCREEN_KEY); return v === null ? null : v === '1'; } catch { return null; }
}
function remember(v) { try { localStorage.setItem(SCREEN_KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 됨 */ } }

function build() {
    const dock = $('dock');
    const log = el('div.dock-log', { role: 'log', 'aria-live': 'polite' });
    const empty = el('div.dock-empty',
        el('p', '무엇이든 물어보세요.'),
        el('p.small.muted', "'지금 화면 같이 보내기' 를 켜 두면 보고 있는 화면(브리핑·수신함 자료·시간표 등)을 함께 읽고 답합니다."),
        el('div.dock-examples', ['이 화면 세 줄로 요약해 줘', '이번 주 마감 일정만 뽑아 줘', '이 공문에서 내가 할 일은?']
            .map(t => el('button.btn.small', { type: 'button', onclick: () => { question.value = t; question.focus(); } }, t))));
    const withScreen = el('input', { type: 'checkbox' });
    const screenLabel = el('label.check.dock-opt', withScreen, el('span', '지금 화면 같이 보내기'));
    const where = el('p.dock-where');
    const consent = el('input', { type: 'checkbox' });
    const consentLabel = el('label.check.dock-opt', consent, el('span', '공개 질문이며 외부 전송을 확인했습니다 (매번)'));
    const question = el('textarea', { rows: 3, maxLength: 2000, placeholder: '질문 입력 · Enter 보내기, Shift+Enter 줄 바꿈', 'aria-label': 'AI 에게 질문' });
    const send = el('button.btn.primary.small', { type: 'button' }, '보내기');
    const status = el('span.dock-status.small.muted', { role: 'status' });

    const generalProvider = () => store.settings.ai_provider || 'local';
    const refresh = () => {
        const s = store.settings || {};
        const screen = withScreen.checked;
        const g = generalProvider();
        if (screen) {
            const w = s.ai_work_provider || 'local';
            where.textContent = `보낼 곳: ${WORK[w] || w} · 학생 이름 가림` + (s.ai_enabled ? '' : ' · ⚠ 설정 → AI 에서 AI 요약이 꺼져 있음');
        } else {
            where.textContent = `보낼 곳: ${GENERAL[g] || g} · 일반 질문 (화면·앞 대화 안 보냄)`;
        }
        where.classList.toggle('warn', screen && !s.ai_enabled);
        consentLabel.hidden = screen || !EXTERNAL.has(g);
    };
    withScreen.onchange = () => { remember(withScreen.checked); consent.checked = false; refresh(); };
    question.addEventListener('input', () => { consent.checked = false; });

    const bubble = (who, text, note) => {
        empty.hidden = true;
        const body = el('div.dock-text', text);
        const node = el(`div.dock-msg.${who}`, body, note ? el('div.dock-note', note) : null);
        log.append(node);
        log.scrollTop = log.scrollHeight;
        return { node, body };
    };

    const ask = async () => {
        const text = question.value.trim();
        if (!text || busy) return;
        const screen = withScreen.checked;
        const g = generalProvider();
        if (!screen && EXTERNAL.has(g) && !consent.checked) {
            status.textContent = '외부 AI 로 보내기 전에 확인 칸을 체크하세요.';
            consentLabel.classList.add('flash');
            setTimeout(() => consentLabel.classList.remove('flash'), 1200);
            return;
        }
        const shot = screen ? screenText() : null;
        bubble('me', text, shot ? `📄 ${shot.title || '지금 화면'} 함께 보냄 (${shot.text.length.toLocaleString()}자${shot.full > shot.text.length ? ', 앞부분만' : ''})` : null);
        question.value = '';
        const confirmed = consent.checked;
        consent.checked = false;
        const pending = bubble('ai', '답을 만드는 중…');
        pending.node.classList.add('wait');
        busy = true;
        send.disabled = true;
        status.textContent = '';
        try {
            let answer, model = '';
            if (screen) {
                const history = turns.filter(t => t.screen).slice(-3).map(({ q, a }) => ({ q, a }));
                const r = await api.post('/api/ai/chat', { question: text, screen: shot.text, view: shot.title, history });
                answer = r.text;
                model = r.model;
            } else if (g === 'browser') {
                answer = await askBrowser(text, { progress: m => { pending.body.textContent = m; } });
            } else {
                answer = (await api.post('/api/ai/question', { provider: g, question: text, confirmed })).text;
            }
            turns.push({ q: text, a: answer, screen });
            pending.node.classList.remove('wait');
            pending.body.textContent = answer;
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

    const reset = el('button.icon-btn', { type: 'button', title: '새 대화 (지금 대화 지우기)', 'aria-label': '새 대화', onclick: () => {
        turns.length = 0;
        clear(log, empty);
        empty.hidden = false;
        status.textContent = '';
    } }, '⟲');
    const gear = el('button.icon-btn', { type: 'button', title: 'AI 사용 방식 바꾸기 (AI 질문 화면)', 'aria-label': 'AI 설정', onclick: () => showView('ai') }, '⚙');
    const fold = el('button.icon-btn', { type: 'button', title: 'AI 채팅 접기', 'aria-label': 'AI 채팅 접기', onclick: () => setLayout({ dockOpen: false }) }, '»');
    const opener = el('button.dock-open', { type: 'button', title: 'AI 채팅 펴기', 'aria-label': 'AI 채팅 펴기',
        onclick: () => { setLayout({ dockOpen: true }); setTimeout(() => question.focus(), 0); } },
        el('span.dock-open-ico', 'AI'), el('span.dock-open-lbl', '채팅 펴기'));

    log.append(empty);
    clear(dock,
        opener,
        el('div.dock-inner',
            el('header.dock-head', el('h2', 'AI 채팅'), el('div.dock-actions', reset, gear, fold)),
            log,
            el('div.dock-input', el('div.dock-opts', screenLabel, consentLabel), where, question,
                el('div.dock-send', status, send))));

    on('state', () => {
        if (withScreen.dataset.set !== '1') {
            const saved = remembered();
            withScreen.checked = saved === null ? !!store.settings.ai_enabled : saved;
            withScreen.dataset.set = '1';
        }
        refresh();
    });
    on('settings', refresh);
    refresh();
}

build();

// 접힌 상태에서도 Ctrl+Shift+Space 로 펴고 입력 칸으로
window.addEventListener('keydown', e => {
    if (e.ctrlKey && e.shiftKey && e.code === 'Space') {
        e.preventDefault();
        if (!getLayout().dockOpen) setLayout({ dockOpen: true });
        setTimeout(() => document.querySelector('#dock textarea')?.focus(), 0);
    }
});
