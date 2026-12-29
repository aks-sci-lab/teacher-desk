// 연수·회의·학부모 안내 슬라이드 ([문서 작성]에서). 문서 만들기 카드(aidock-doccard.js)가 참고 자료를 고르고, 여기는 쓰는 자리·길이를 묻고 쓰기를 시작함.
// 다 쓰면 수업 슬라이드와 같은 창(window.js). 차시가 없어 차시 자리에 -(슬라이드 번호) 를 씀 (desk/slidetalk.py).
import { api } from '../api.js';
import { el, clear, guarded } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { emit } from '../shell.js';
import { settingsBtn } from '../gosettings.js';

export const WHO = ['연수', '회의', '학부모 안내'];
export const SIZES = [['short', '짧게 5장'], ['mid', '보통 9장'], ['long', '길게 14장']];

// 한 줄에서 하나 고르기
function pickRow(label, list, first) {
    let now = first;
    const btns = list.map(([v, name]) => el('button', { type: 'button', onclick: () => { now = v; paint(); } }, name));
    const paint = () => btns.forEach((b, i) => { b.classList.toggle('on', list[i][0] === now); b.setAttribute('aria-pressed', String(list[i][0] === now)); });
    paint();
    return { node: el('div.dfc-pick', el('span.small.muted', label), el('div.seg', { role: 'group', 'aria-label': label }, btns)), value: () => now };
}

// 할 일에 적힌 말로 쓰는 자리를 짐작
export const guessWho = task => (/학부모|보호자|가정/.test(task) ? '학부모 안내' : /회의|협의|위원회/.test(task) ? '회의' : '연수');

export function talkPicks(task, { who = guessWho(task), size = 'mid' } = {}) {
    const a = pickRow('쓰는 자리', WHO.map(w => [w, w]), who), b = pickRow('길이', SIZES, size);
    const say = el('div.small.muted.dfc-say');
    let asked = false;
    // 카드에서 [슬라이드]를 고르면: 지금 AI 로 못 쓰면 까닭과 [설정 열기], 쓸 수 있으면 걸리는 시간
    const look = async on => {
        if (!on || asked) { asked &&= on; return; }
        asked = true;
        const ai = await api.get('/api/slide-talk').then(r => r.ai, () => null);
        clear(say, !ai ? null : ai.why ? [el('p', ai.why), settingsBtn('ai')]
            : el('p', `쓰는 데 1~2분, [디자인]으로 그림까지 입히면 한 장에 ${ai.slow ? '5~8분' : '1분쯤'} 더 걸려요`));
    };
    return { node: el('div.dfc-part', a.node, b.node, say), look, picked: () => ({ who: a.value(), size: b.value() }) };
}

// deck: { id, title }
export async function openTalk(deck) {
    const { openSlides } = await import('./window.js');
    openSlides({ id: -deck.id, no: 0, title: deck.title }, { onClose: () => emit('outputs-changed') });
}

export async function makeTalk({ task, who, size, files, attachments, src, request, talk, talkMust }) {
    const { id } = await api.post('/api/slide-talk', { task, who, size, attachments, ...(files ? { files } : {}), ...(request ? { request } : {}), ...(talk ? { talk, talk_must: !!talkMust } : {}),
        ...(src ? { src: { kind: src.kind, title: src.title, from: src.from || '', body: src.body, id: src.id || null } } : {}) });
    emit('outputs-changed');
    return { id, open: () => openTalk({ id, title: task }) };
}

// [다시 쓰기]: 같은 자료로 처음부터. 지난 판은 남음. step: 창의 { id: -(슬라이드 번호) }
export async function againPop(step, anchor, then) {
    const info = await api.get(`/api/slide-talk/${-step.id}`), picks = talkPicks(info.task, info);
    const task = el('textarea', { rows: 3, value: info.task, maxLength: 1000, 'aria-label': '어떤 발표인지', 'data-autosave': '' });
    openPopover(anchor, { title: '처음부터 다시 쓰기', width: 360, body: el('div.sl-pick', task, picks.node,
        el('p.muted', info.refs.length ? `같은 자료로 써요: ${info.refs.map(r => r.name).join(', ')}` : '고른 자료가 없어요. 적은 부탁만 보고 써요'),
        el('p.muted', '지금 원고는 [⋯ 더 보기 → 지난 판]에 남아요. 한 곳만 고치려면 [의견]이 빨라요'),
        el('button.btn.primary', { type: 'button', onclick: guarded(async () => {
            await api.post(`/api/slide-talk/${-step.id}/again`, { task: task.value, ...picks.picked() });
            closePopover();
            then();
        }) }, '다시 쓰기')) });
}
