// 💬 쪽지 대화 보기 (선생님 2026-12-08 "쪽지를 클릭하면 그 교사와의 대화가 채팅처럼 나오게")
// - 그 선생님과 주고받은 쿨메신저 쪽지를 시간 순 말풍선으로: 받은 것 왼쪽, 보낸 것 오른쪽 (서버 desk/memothread.py).
// - 지금 연 쪽지 말풍선만 테두리 강조 + 날짜 밑줄·첨부·[✓ 끝냄] 같은 단추가 그 안에. 다른 말풍선은 누르면 그 쪽지로 바뀜.
// - 답장 속 겹겹 인용('…님이 보낸글 >>')은 대화에 이미 있으므로 숨기고 '↩ 답장' 표시만.
// - [✉ 쪽지로 보기 | 💬 채팅으로 보기] 고르기 (선생님 12-08 "선택 가능하도록"): 탭 줄 오른쪽 단추, 고른 것 기억, 기본 채팅.
//   쪽지로 보기 = 그 쪽지 하나 + 겹친 예전 글은 '▸ 앞서 주고받은 글 N개' 로 접음.
// - 여러 명에게 보낸 쪽지는 '👥 14명에게', 긴 글은 접고 [더 보기], 오래된 쪽지는 맨 위 [이전 쪽지 더 보기].
import { api } from '../api.js';
import { el, clear, guarded } from '../ui.js';
import { icon } from '../icons.js';
import { datedBody } from './msgdates.js';
import { htmlBody } from './msghtml.js';

// 답장 속 겹겹 인용('…님이 보낸글 >>' 아래)은 대화 말풍선에 이미 있으니 새로 쓴 글만
export const freshText = text => { const i = text.search(/^.*님이\s*보낸\s*글\s*>>/m); return i < 0 ? text : text.slice(0, i); };
const VIEW_KEY = 'desk.mview';
export const viewMode = () => { try { return localStorage.getItem(VIEW_KEY) === 'memo' ? 'memo' : 'chat'; } catch { return 'chat'; } };

// 보기 바꾸기 단추 (지금이 채팅이면 '쪽지로 보기')
export function viewToggle(onChange) {
    const chat = viewMode() === 'chat';
    return el('button.btn.small.md-view', { type: 'button',
        title: chat ? '이 쪽지 하나만 쿨메신저처럼 봅니다 (고른 보기는 기억해요)' : '그 선생님과 주고받은 쪽지를 채팅처럼 봅니다 (고른 보기는 기억해요)',
        onclick: () => { try { localStorage.setItem(VIEW_KEY, chat ? 'memo' : 'chat'); } catch { /* 이번만 */ } onChange(); } },
    icon(chat ? 'mail' : 'messenger'), chat ? '쪽지로 보기' : '채팅으로 보기');
}

// 쪽지 보기: 그 쪽지 하나, 답장 속 예전 글은 접어 둠
export function memoView(it, { title, ai, body, rest }, opts) {
    const fresh = freshText(body);
    // 12-09 "원문처럼 보이게": 원문 모양(표·굵게·밑줄·색·링크)이 있으면 그것, 없으면 지금처럼 글 (msghtml.js)
    const html = () => htmlBody(it, { quoted: fresh.length < body.length });
    if (viewMode() === 'chat') {
        return chatPane(it, [/^(?:RE|FW)\s*:/i.test(title || '') ? null : el('div.md-bub-title', title), ai, html() || datedBody(it, fresh.trim()), rest], opts);
    }
    return el('div.md-scroll.md-one', el('h3.md-title', title), ai, html() || datedBody(it, fresh.trim() || body.trim()), quoteFold(body.slice(fresh.length)), rest);
}

function quoteFold(old) {
    const heads = [...old.matchAll(/^.*님이\s*보낸\s*글\s*>>.*$/gm)];
    if (!heads.length) return null;
    const olds = heads.map((h, i) => ({ head: h[0].trim(), text: old.slice(h.index + h[0].length, heads[i + 1]?.index ?? old.length).trim() }));
    const list = el('div.md-quote-list', { hidden: true }, olds.map(o => el('div.md-quote', el('div.small.muted', o.head), o.text)));
    const btn = el('button.md-quote-head', { type: 'button', title: '누르면 펼치고, 다시 누르면 접어요' });
    const draw = () => clear(btn, list.hidden ? '▸' : '▾', ` 앞서 주고받은 글 ${olds.length}개`);
    btn.addEventListener('click', () => { list.hidden = !list.hidden; draw(); });
    draw();
    return el('div.md-quotes', btn, list);
}

const MAXLINES = 8;
const LONG = 360;   // 이보다 긴 글은 접어 둠 (지금 연 쪽지는 늘 다)
const dayOf = w => (w || '').slice(0, 10);
const timeOf = w => (w || '').slice(11, 16);
function dayLabel(d) {
    const [y, m, dd] = d.split('-').map(Number);
    if (!y) return d;
    const wd = '일월화수목금토'[new Date(y, m - 1, dd).getDay()];
    return `${m}월 ${dd}일 (${wd})`;
}

// 답장을 보낸 쪽지: 다음에 그 대화를 그릴 때 맨 아래(방금 보낸 쪽지)를 보여 줌
let sentFrom = 0;
export const endAfterSend = id => { sentFrom = id; };
// 자료가 바뀌었을 때: 열려 있는 대화에 그사이 오간 쪽지만 더함 (다시 그리지 않음 — 쓰던 답장·읽던 자리 그대로)
export const catchUp = box => box?.querySelector('.md-chat')?.catchUp?.();

// it: 지금 연 쪽지, current: 그 말풍선 안에 넣을 [글(날짜 밑줄), AI 한 줄, 첨부, 단추…], onPick(id): 다른 쪽지로
function chatPane(it, current, { onPick }) {
    const pane = el('div.md-scroll.md-chat', el('p.small.muted.md-chat-wait', '주고받은 쪽지를 불러오는 중…'));
    const list = el('div.md-chat-list');
    let msgs = [], more = false, oldest = null;
    const load = before => api.post('/api/messenger/thread', { item_id: it.id, ...(before ? { before } : {}) });
    const draw = () => {
        const nodes = [];
        let lastDay = null;
        if (more) nodes.push(el('button.btn.small.md-chat-more', { type: 'button',
            onclick: guarded(async () => {
                const r = await load(oldest);
                oldest = r.messages[0]?.id ?? oldest;
                more = r.more;
                msgs = [...r.messages, ...msgs];
                const below = pane.scrollHeight - pane.scrollTop;
                draw();
                pane.scrollTop = pane.scrollHeight - below;   // 보던 말풍선은 그 자리에
            }) }, '▲ 이전 쪽지 더 보기'));
        for (const m of msgs) {
            const d = dayOf(m.when);
            if (d && d !== lastDay) nodes.push(el('div.md-chat-day', dayLabel(d)));
            lastDay = d;
            nodes.push(bubble(m, m.id === it.id ? current : null, onPick));
        }
        clear(list, nodes);
    };
    const toEnd = () => { pane.scrollTop = pane.scrollHeight; };
    // 지금 쪽지의 첫머리부터, 그 뒤에 오간 쪽지(보낸 답장)까지 되도록 보이게.
    // 전에는 지금 쪽지가 칸 맨 아래에 걸려, 그 아래 답장이 늘 화면 밖에 숨었음 (2026-12-29)
    const place = () => {
        if (sentFrom === it.id) { sentFrom = 0; return toEnd(); }
        const cur = pane.querySelector('.md-bub.cur');
        if (cur) pane.scrollTop += cur.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8;
    };
    pane.catchUp = guarded(async () => {
        if (!msgs.length) return;   // 아직 처음 불러오는 중
        const r = await load();
        const have = new Set(msgs.map(m => m.id)), last = msgs[msgs.length - 1].when;
        const fresh = (r?.messages || []).filter(m => !have.has(m.id) && m.when >= (msgs[0].when || ''));
        if (!fresh.length) return;
        const atEnd = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 24, top = pane.scrollTop;
        for (const m of fresh) {
            let i = msgs.length;
            while (i > 0 && msgs[i - 1].when > m.when) i--;
            msgs.splice(i, 0, m);
        }
        draw();
        if (atEnd || fresh.some(m => m.mine && m.when >= last)) { sentFrom = 0; toEnd(); } else pane.scrollTop = top;
    });
    load().then(r => {
        msgs = r?.messages?.length ? r.messages : [{ id: it.id, mine: it.source === 'cool_sent', when: it.received_at, text: '', group: 1 }];
        if (!msgs.some(m => m.id === it.id)) msgs.push({ id: it.id, mine: it.source === 'cool_sent', when: it.received_at, text: '', group: 1 });
        oldest = msgs[0].id;
        more = !!r?.more;
        clear(pane, list);
        draw();
        requestAnimationFrame(place);
    }).catch(() => clear(pane, el('div.md-bub.cur', current)));
    return pane;
}

function bubble(m, current, onPick) {
    const side = m.mine ? 'me' : 'them';
    const meta = el('div.md-bub-meta',
        m.quoted ? el('span', '↩ 답장') : null, el('span', timeOf(m.when)));
    if (current) return el(`div.md-bub-row.${side}`, el(`div.md-bub.cur.${side}`, current), meta);
    const full = m.text || '';
    const lines = full.split('\n');
    const long = full.length > LONG || lines.length > MAXLINES;   // 글자 수나 줄 수가 많으면 접고 [더 보기] (잘린 채 숨기지 않음)
    const cut = lines.slice(0, MAXLINES).join('\n').slice(0, LONG);
    const text = el('div.md-bub-text', long ? `${cut.trimEnd()}…` : (full || '(글 없음)'));
    const title = m.title && !/^(?:RE|FW)\s*:/i.test(m.title) && !(m.text || '').startsWith(m.title) ? el('div.md-bub-title', m.title) : null;
    const box = el(`button.md-bub.${side}`, { type: 'button', title: '누르면 이 쪽지를 열어요 (첨부 받기·답장)', onclick: () => onPick(m) },
        m.group > 1 ? el('div.md-bub-group', `👥 단체 쪽지 · ${m.group}명에게`) : null, title, text,
        long ? el('span.md-bub-moretxt', '더 보기 ›') : null,
        m.attach_names?.length ? el('div.md-bub-files', m.attach_names.map(n => el('span.md-bub-file', `📎 ${n}`))) : null);
    return el(`div.md-bub-row.${side}`, box, meta);
}
