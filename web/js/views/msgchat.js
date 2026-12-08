// 💬 쪽지 대화 보기 (선생님 2026-12-08 "쪽지를 클릭하면 그 교사와의 대화가 채팅처럼 나오게")
// - 그 선생님과 주고받은 쿨메신저 쪽지를 시간 순 말풍선으로: 받은 것 왼쪽, 보낸 것 오른쪽 (서버 desk/memothread.py).
// - 지금 연 쪽지 말풍선만 테두리 강조 + 날짜 밑줄·첨부·[✓ 끝냄] 같은 단추가 그 안에. 다른 말풍선은 누르면 그 쪽지로 바뀜.
// - 답장 속 겹겹 인용('…님이 보낸글 >>')은 대화에 이미 있으므로 숨기고 '↩ 답장' 표시만.
// - 여러 명에게 보낸 쪽지는 '👥 14명에게', 긴 글은 접고 [더 보기], 오래된 쪽지는 맨 위 [이전 쪽지 더 보기].
import { api } from '../api.js';
import { el, clear, guarded } from '../ui.js';
import { datedBody } from './msgdates.js';

// 답장 속 겹겹 인용('…님이 보낸글 >>' 아래)은 대화 말풍선에 이미 있으니 새로 쓴 글만
export const freshText = text => { const i = text.search(/^.*님이\s*보낸\s*글\s*>>/m); return i < 0 ? text : text.slice(0, i); };
const LONG = 360;   // 이보다 긴 글은 접어 둠 (지금 연 쪽지는 늘 다)
const dayOf = w => (w || '').slice(0, 10);
const timeOf = w => (w || '').slice(11, 16);
function dayLabel(d) {
    const [y, m, dd] = d.split('-').map(Number);
    if (!y) return d;
    const wd = '일월화수목금토'[new Date(y, m - 1, dd).getDay()];
    return `${m}월 ${dd}일 (${wd})`;
}

// it: 지금 연 쪽지, current: 그 말풍선 안에 넣을 [글(날짜 밑줄), AI 한 줄, 첨부, 단추…], onPick(id): 다른 쪽지로
export function chatPane(it, current, { onPick }) {
    const pane = el('div.md-scroll.md-chat', el('p.small.muted.md-chat-wait', '주고받은 쪽지를 불러오는 중…'));
    const list = el('div.md-chat-list');
    let oldest = null;
    const draw = (msgs, more, prepend) => {
        const nodes = [];
        let lastDay = prepend ? null : list.dataset.lastDay;
        for (const m of msgs) {
            const d = dayOf(m.when);
            if (d && d !== lastDay) nodes.push(el('div.md-chat-day', dayLabel(d)));
            lastDay = d;
            nodes.push(bubble(m, m.id === it.id ? current : null, onPick));
        }
        if (prepend) list.prepend(...nodes); else { list.append(...nodes); list.dataset.lastDay = lastDay || ''; }
        list.querySelector('.md-chat-more')?.remove();
        if (more) list.prepend(el('button.btn.small.md-chat-more', { type: 'button',
            onclick: guarded(async () => {
                const r = await api.post('/api/messenger/thread', { item_id: it.id, before: oldest });
                oldest = r.messages[0]?.id ?? oldest;
                draw(r.messages, r.more, true);
            }) }, '▲ 이전 쪽지 더 보기'));
    };
    api.post('/api/messenger/thread', { item_id: it.id }).then(r => {
        const msgs = r?.messages?.length ? r.messages : [{ id: it.id, mine: it.source === 'cool_sent', when: it.received_at, text: '', group: 1 }];
        if (!msgs.some(m => m.id === it.id)) msgs.push({ id: it.id, mine: it.source === 'cool_sent', when: it.received_at, text: '', group: 1 });
        oldest = msgs[0].id;
        clear(pane, list);
        draw(msgs, r?.more, false);
        // 지금 쪽지가 보이게 (대개 맨 아래)
        requestAnimationFrame(() => pane.querySelector('.md-bub.cur')?.scrollIntoView({ block: 'nearest' }));
    }).catch(() => clear(pane, el('div.md-bub.cur', current)));
    return pane;
}

function bubble(m, current, onPick) {
    const side = m.mine ? 'me' : 'them';
    const meta = el('div.md-bub-meta',
        m.quoted ? el('span', '↩ 답장') : null, el('span', timeOf(m.when)));
    if (current) return el(`div.md-bub-row.${side}`, el(`div.md-bub.cur.${side}`, current), meta);
    const long = (m.text || '').length > LONG;
    const text = el('div.md-bub-text', long ? `${m.text.slice(0, LONG)}…` : (m.text || '(글 없음)'));
    const title = m.title && !/^(?:RE|FW)\s*:/i.test(m.title) && !(m.text || '').startsWith(m.title) ? el('div.md-bub-title', m.title) : null;
    const box = el(`button.md-bub.${side}`, { type: 'button', title: '누르면 이 쪽지를 열어요 (첨부 받기·답장)', onclick: () => onPick(m) },
        m.group > 1 ? el('div.md-bub-group', `👥 단체 쪽지 · ${m.group}명에게`) : null, title, text,
        long ? el('span.md-bub-moretxt', '더 보기 ›') : null,
        m.attach_names?.length ? el('div.md-bub-files', m.attach_names.map(n => el('span.md-bub-file', `📎 ${n}`))) : null);
    return el(`div.md-bub-row.${side}`, box, meta);
}
