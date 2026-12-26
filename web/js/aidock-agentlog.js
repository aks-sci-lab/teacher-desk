// AI 채팅창 머리의 '🤖 한 일' 단추 (에이전트 AG3, 2026-12-26, 개발 중 기능): 누르면 오늘 맡은 일과 그 줄마다 [되돌리기].
// 개발자 모드이고 '여러 일 한 번에 맡기기'를 켰을 때만 .dock-actions 에 스스로 붙음 (aidock.js 는 안 고침).
import { api } from './api.js';
import { el, clear } from './ui.js';
import { on, emit } from './bus.js';
import { store } from './store.js';
import { openPopover, replacePopover } from './popover.js';

const RUN = { running: '하는 중', stopped: '멈춤', error: '안 됨' };
const STEP = { running: ['✱', ''], done: ['✓', ''], card: ['○', '안 고름'], added: ['✅', '넣음'], undone: ['↩', '되돌림'], skipped: ['–', '뺌'], error: ['⚠', '안 됨'] };

const button = el('button.icon-btn', { type: 'button', title: '오늘 AI 에게 맡긴 일과 넣은 것 되돌리기', 'aria-label': '한 일', 'data-lbl': '한 일', onclick: open }, '🤖');

export function placeLogButton() {
    const want = !!(store.settings?.dev_mode && store.settings.agent_use);
    const box = document.querySelector('.dock-actions');
    box?.parentElement.classList.toggle('has-log', want);   // 단추가 하나 늘어 좁은 채팅창에서 제목이 세 줄이 되지 않게
    if (!want) return button.remove();
    if (box && button.parentElement !== box) box.insertBefore(button, box.lastChild);
}
on('state', placeLogButton);
on('settings', placeLogButton);

async function open() {
    const body = el('div.agent-log', el('p.muted', '불러오는 중…'));
    openPopover(button, { title: '오늘 맡은 일', width: 340, body });
    await draw(body);
}

export async function draw(body) {
    try {
        const { runs } = await api.get('/api/agent/runs');
        clear(body, runs.length ? runs.map(r => runBox(r, body)) : el('p.muted', '오늘 맡은 일이 없어요.'));
    } catch (e) {
        clear(body, el('p.set-bad', e.message));
    }
    replacePopover();
}

function runBox(run, body) {
    return el('section', el('div.agent-log-ask', el('b', run.ask), el('small', ` ${run.at.slice(11, 16)}${RUN[run.state] ? ` · ${RUN[run.state]}` : ''}`)),
        el('ul', run.steps.filter(s => s.tool !== 'ai').map(s => {
            const [mark, word] = STEP[s.state] || STEP.done;
            const note = el('small', word && ` ${s.args?.kind === s.tool || s.state === 'error' ? word : ''}`);
            const li = el('li', el('span', `${mark} ${s.label}${s.tool === 'inbox_read' && s.result ? `: ${s.result}` : ''}`, note));
            if (s.state === 'added') {
                const undo = el('button.btn.small', { type: 'button', onclick: async () => {
                    undo.disabled = true;
                    try {
                        await api.post('/api/agent/undo', { step: s.id });
                        emit('data-changed');
                        emit('agent-undone', s.id);   // 채팅 카드의 그 줄도 되돌린 모습으로
                        await draw(body);
                    } catch (e) { note.textContent = ` ${e.message}`; undo.remove(); replacePopover(); }
                } }, '되돌리기');
                li.append(undo);
            }
            return li;
        })),
        run.note && el('p.dock-card-hint', run.note));
}
