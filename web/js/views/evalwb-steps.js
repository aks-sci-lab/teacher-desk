// 평가 4단계 막대 (V1): 준비 · 만들기 · 진행 · 채점 — 단계마다 지금 상태 글자(서버 desk/evalplan.py stages)
// - 평가 하나 화면 머리 줄 아래 큰 막대(stepBar)와 평가 홈 카드의 작은 막대(miniBar)가 같은 상태를 씀.
// - 상태: done(✓ 끝) · now(지금) · todo(아직) · none(이 방식엔 없음, 자기 평가서의 준비·채점)
import { el, clear } from '../ui.js';
import { stepsFor } from './evalwb-mode.js';

const MARK = { done: '✓', now: '●', todo: '', none: '' };
const STATE_WORD = { done: '끝', now: '지금', todo: '아직', none: '없음' };

// 4단계 이름·상태를 한 목록으로: [{ id, label, desc, state, text }]
export function stepInfo(stages, mode) {
    const by = Object.fromEntries((stages?.steps || []).map(s => [s.id, s]));
    return stepsFor(mode).map(([id, label, desc]) => ({ id, label, desc, state: by[id]?.state || 'todo', text: by[id]?.text || '' }));
}

// 평가 하나 화면: 누르면 그 단계로. cur = 지금 보는 단계
export function stepBar(bar, { stages, mode, cur, go }) {
    const list = stepInfo(stages, mode);
    bar.dataset.n = String(list.length);
    clear(bar, list.map((s, i) => el('button.stepbar-step', {
        type: 'button', title: `${s.label}: ${s.desc}`, dataset: { state: s.state }, ariaCurrent: s.id === cur ? 'step' : null,
        onclick: () => go(s.id),
    },
    el('span.stepbar-no', { 'aria-hidden': 'true' }, s.state === 'done' ? '✓' : String(i + 1)),
    el('b', s.label),
    s.text ? el('span.stepbar-text', s.text) : null,
    el('span.sr-only', ` (${STATE_WORD[s.state]})`))));
}

// 평가 홈 카드: 가는 막대 4개 + 지금 단계 이름(색만으로 알리지 않게 글자도)
export function miniBar(stages, mode) {
    const list = stepInfo(stages, mode);
    const now = list.find(s => s.state === 'now');
    return el('div.minibar', { title: list.map(s => `${s.label} ${STATE_WORD[s.state]}${s.text ? ` (${s.text})` : ''}`).join(' · ') },
        el('div.minibar-track', list.map(s => el('span.minibar-seg', { dataset: { state: s.state } }))),
        el('span.minibar-now', now ? `${MARK.now} ${now.label}${now.text ? ` · ${now.text}` : ''}` : list.every(s => s.state !== 'todo') ? '✓ 끝' : ''));
}
