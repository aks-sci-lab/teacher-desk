// ✉ 파일을 쪽지로 보내기 (0.6.181, 선생님 2026-12-07 "좀 더 간소화시켜")
// 파일 줄·찾기 결과의 [✉ 쪽지로] 를 누르면 그 자리에서 '누구에게?' 작은 창이 뜨고, 이름을 고르면
// 💬 메신저 새 쪽지에 그 파일이 붙은 채 열립니다. (끌어서 💬 띠에 놓는 방법도 그대로 됩니다.)
import { api } from './api.js';
import { el, clear, guarded } from './ui.js';
import { openPopover, closePopover } from './popover.js';

const nameOf = p => p.name || p.label || '';

export const sendToPopup = guarded(async (anchor, files) => {
    if (!files?.length) return;
    const send = async who => {
        closePopover();
        const { writeWithFiles } = await import('./views/messenger.js');
        await writeWithFiles(files, who ? [who] : []);
    };
    let people = [], recentNames = [];   // 조직도 · 최근 쪽지를 주고받은 분 (열 때마다 새로 — 조직도를 다시 읽으면 바뀜)
    try {
        const r = await api.get('/api/messenger/people');
        people = r.people || [];
        recentNames = r.recent || [];
    } catch { /* 못 받으면 받는 사람은 쪽지 칸에서 */ }
    // 최근 주고받은 분 먼저, 모자라면 조직도 차례대로. 조직도에 없는 이름은 보낼 수 없어 뺌 (12-24 눌러도 안 보내지던 고장)
    const recent = [...recentNames.map(n => people.find(p => p.name === n)).filter(Boolean), ...people.filter(p => !recentNames.includes(p.name))].slice(0, 8);
    // 이름이 같은 다른 분(조직도 글이 다름)이 있으면 바로 고르지 않고 아래 목록에서 부서를 보고 고르게
    const pickRecent = p => {
        if (new Set(people.filter(x => x.name === p.name).map(x => x.label)).size < 2) return send(p);
        search.value = p.name;
        draw();
        search.focus();
    };
    const found = el('div.fp-list');
    const search = el('input.fp-find', { type: 'search', placeholder: '이름·부서로 찾기', 'aria-label': '이름·부서로 찾기' });
    const draw = () => {
        const q = search.value.trim().toLowerCase();
        if (!q) { clear(found); found.hidden = true; return; }
        const hits = people.filter(p => [p.name, p.dept, p.note].some(v => (v || '').toLowerCase().includes(q))).slice(0, 8);
        found.hidden = false;
        clear(found, hits.length
            ? hits.map(p => el('button.fp-row', { type: 'button', onclick: () => send(p) },
                el('span.fp-name', el('b', nameOf(p))), p.dept ? el('span.fp-why.small.muted', p.dept) : null))
            : el('p.small.muted.fp-none', '그런 이름이 조직도에 없어요. 💬 메신저에서 직접 고를 수 있어요.'));
    };
    search.addEventListener('input', draw);
    draw();

    const body = el('div.fp-body',
        el('p.small.muted.st-files', files.length > 1 ? `📄 파일 ${files.length}개` : `📄 ${files[0].name}`),
        recent.length ? el('div.fp-sec.small.muted', '최근 쪽지를 주고받은 분') : null,
        recent.length ? el('div.st-people', recent.map(p => el('button.st-person', { type: 'button', title: p.dept || '', onclick: () => pickRecent(p) }, nameOf(p)))) : null,
        search, found,
        el('div.st-foot', el('button.btn.small', { type: 'button', onclick: () => send(null) }, '받는 사람은 쪽지 칸에서 고르기')));
    openPopover(anchor, { title: '누구에게 보낼까요?', body, width: 340 });
});
