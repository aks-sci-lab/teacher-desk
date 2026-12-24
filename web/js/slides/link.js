// AI 원고 창 맨 위 한 줄 (차시 슬라이드 PR 6, 2026-12-24): 이 차시와 이어지는 수행평가와 성취기준. 읽어 온 것(desk/slideplan.py)을 고르기만 함.
// AI 에는 여기 보이는 영역 이름·방법, 성취기준, 목표만 감. 날짜·비율·점수·채점 기준은 안 감.
import { icon } from '../icons.js';
import { el, clear } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';

// 저장할 것. 손대지 않은 것은 보내지 않아서, 진도표에서 평가 자리를 옮기면 저절로 고른 것도 따라 바뀜
export function linkOf(link) {
    return link?.picked || {};
}

// 보일 것이 없으면 null(줄 자체가 없음)
export function linkRow(link, save) {
    if (!link || !(link.areas.length || link.stds.length || link.goal)) return null;
    const row = el('div.mk-link', { role: 'group', 'aria-label': '이어지는 평가와 성취기준' });
    const set = part => { Object.assign(link, part); link.picked = { ...link.picked, ...part }; draw(); save(); };
    const label = a => `${a.name}${a.ratio ? ` (${a.ratio}%)` : ''}`;
    const chip = (name, text, title, open, drop) => el(text ? 'span.mk-chip.on' : 'span.mk-chip',
        el('button', { type: 'button', title, onclick: e => open(e.currentTarget) }, el('span', name), text ? el('b', text) : null),
        drop ? el('button', { type: 'button', title: '빼기', 'aria-label': `${name} 빼기`, onclick: drop }, icon('x')) : null);

    const areas = anchor => openPopover(anchor, { title: '이어지는 평가', width: 340, body: el('div.mk-picks',
        [...link.areas, null].map(a => el(link.area === (a ? a.id : null) ? 'button.on' : 'button', { type: 'button', 'aria-pressed': String(link.area === (a ? a.id : null)),
            onclick: () => { closePopover(); set({ area: a ? a.id : null }); } }, el('b', a ? label(a) : '잇지 않기'), a?.method ? el('span.muted', a.method) : null))) });
    const stds = anchor => openPopover(anchor, { title: '성취기준', width: 520, body: el('div.mk-picks',
        link.stds.map(s => el('label', el('input', { type: 'checkbox', checked: link.std.includes(s.code),
            onchange: e => set({ std: link.stds.map(x => x.code).filter(c => (c === s.code ? e.target.checked : link.std.includes(c))) }) }),
        el('span', el('b', `[${s.code}]`), ` ${s.text || '문장은 못 찾았어요'}`))),
        link.file ? el('p.muted', `${link.file} 에서 글자 그대로 가져왔어요`) : null) });

    function draw() {
        const a = link.areas.find(x => x.id === link.area) || null, n = link.std.length;
        clear(row,
            link.areas.length ? chip(a ? '이어지는 평가' : '이어지는 평가 고르기', a && label(a), 'AI 에는 영역 이름과 방법만 보내요. 평가 이름은 메모에만 적혀요', areas, a && (() => set({ area: null }))) : null,
            link.stds.length ? chip(n ? '성취기준' : '성취기준 고르기', n > 2 ? `[${link.std[0]}] 외 ${n - 1}개` : link.std.map(c => `[${c}]`).join(' '),
                link.file ? `${link.file} 에서 가져왔어요` : '이 차시의 목표에 적은 것이에요', stds, n > 0 && (() => set({ std: [] }))) : null,
            link.goal ? el('span.mk-goal', { title: link.goal }, `목표: ${link.goal}`) : null);
    }
    draw();
    return row;
}
