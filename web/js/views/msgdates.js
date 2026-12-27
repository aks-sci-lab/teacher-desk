// 📅 쪽지 글 속 날짜 → 일정 (선생님 2026-12-08 "쪽지에서 날짜를 추출하고 일정에 바로 넣을 수 있게")
// - 12-04 결정대로 [일정] 단추는 두지 않고, 글 속 날짜(12/15, 12월 15일(화), 다음 주 수요일 …)에 살짝 밑줄만.
// - 날짜를 누르면 그 자리에 일정 창 하나(web/js/eventpop.js): 일정 | 마감 | 할 일, 미리 채운 내용 → [넣기] → 바로 되고 [되돌리기].
// - 넣은 날짜만 ✓ (그 날짜 하나만 달력에 들어가고 다른 날짜는 그대로). 날짜가 없는 쪽지는 아무것도 안 보임.
// - 날짜 찾기는 서버 규칙(desk/memodates.py, 공문 일정 뽑기와 같은 규칙), 넣기는 원래 /api/events.
import { api } from '../api.js';
import { el, clear } from '../ui.js';
import { on } from '../shell.js';
import { openEventPop, shortDay } from '../eventpop.js';

const cache = new Map();   // 쪽지마다 한 번만 물어봄

// 자료를 다시 그릴 때(달력에 넣거나 뺀 뒤) 새로 묻게
export const forgetDates = id => cache.delete(id);
on('data-changed', () => cache.clear());   // 달력에서 지운 일정이 '✓ 넣었어요' 로 남아 다시 못 넣던 것 (12-28 점검 M5)

function ask(id) {
    if (!cache.has(id)) cache.set(id, api.post('/api/messenger/dates', { item_id: id }).catch(() => ({ dates: [] }))
        .then(r => {
            // 같은 일이 글에 두 번('12/15 협의회', '협의회는 12월 15일') 나오면 하나를 넣을 때 둘 다 ✓ (한 번 더 넣지 않게).
            // 날짜만 같고 다른 일이면 따로 (서버가 same 번호로 알려 줌, 12-28)
            for (const d of r.dates || []) d.twins = r.dates.filter(x => x.same === d.same);
            return r;
        }));
    return cache.get(id);
}

// 쪽지 본문 칸: 글을 그대로 보여 주고, 날짜를 찾으면 그 글자만 눌러지는 밑줄로 바꿈
export function datedBody(it, text) {
    const box = el('div.md-body', ...withLinks(text));
    if (!it?.id || !['cool', 'cool_sent'].includes(it.source)) return box;
    ask(it.id).then(r => {
        const dates = r?.dates || [];
        if (!dates.length) return;
        // 글에서 날짜 글자 자리를 앞에서부터 찾음 (같은 글자가 여러 번이면 차례대로)
        const marks = [];
        let from = 0;
        for (const d of dates) {
            let at = text.indexOf(d.match, from);
            if (at < 0) at = text.indexOf(d.match);
            if (at < 0 || marks.some(m => at < m.end && at + d.match.length > m.at)) continue;
            marks.push({ at, end: at + d.match.length, d });
            from = at + d.match.length;
        }
        if (!marks.length) return;
        marks.sort((a, b) => a.at - b.at);
        const parts = [];
        let pos = 0;
        for (const m of marks) {
            parts.push(...withLinks(text.slice(pos, m.at)), dateChip(it, m.d, text.slice(m.at, m.end)));
            pos = m.end;
        }
        parts.push(...withLinks(text.slice(pos)));
        clear(box, ...parts);
    });
    return box;
}

// 링크 (12-09 "링크도 깨졌어"): 새 창(바깥 브라우저)으로, 마우스를 올리면 주소 전체, 글자 옆에는 사이트 이름만
export function linkify(a) {
    const href = a.getAttribute('href');
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.title = `${href}\n(누르면 바깥 브라우저 새 창으로 열려요)`;
    a.classList.add('md-link');
    let host = '';
    try { host = href.startsWith('mailto:') ? href.slice(7) : new URL(href).host; } catch { host = ''; }
    if (host && !a.textContent.includes(host)) a.after(el('span.md-link-host', { title: href }, host));
    return a;
}

// 글로만 남은 본문 속 주소(https://…)도 눌러지는 링크로 (끝의 마침표·괄호는 주소에서 뺌)
const URL_RE = /https?:\/\/[^\s<>"'\u3000]+/gi;
export function withLinks(text) {
    const out = [];
    let pos = 0;
    for (const m of String(text).matchAll(URL_RE)) {
        const url = m[0].replace(/[.,;:!?)\]}>'"]+$/, '');
        out.push(text.slice(pos, m.index), linkify(el('a', { href: url }, url)));
        pos = m.index + url.length;
    }
    out.push(String(text).slice(pos));
    return out.filter(x => x !== '');
}

// 원문 모양(HTML) 본문에도 같은 밑줄 (12-09 "원문처럼 보이게"): 글 조각(text node) 안에서 날짜 글자를 찾아 바꿈.
// 날짜 글자가 굵게·밑줄 경계로 쪼개져 있으면 그 날짜는 밑줄 없이 둠(글 보기와 같은 날짜 목록·같은 작은 창)
// 공문 창은 바로 아래 '일정 후보' 칸도 바뀌므로 onChange 로 다시 그림
export function markDatesIn(it, root, { onChange = null } = {}) {
    if (!it?.id) return;
    ask(it.id).then(r => {
        const dates = r?.dates || [];
        if (!dates.length) return;
        const texts = () => {
            const out = [];
            const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement?.closest('a, .md-date') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
            while (w.nextNode()) out.push(w.currentNode);
            return out;
        };
        for (const d of dates) {
            const flat = n => n.data.replace(/\u00a0/g, ' ');   // 원문 빈칸(&nbsp;)도 같은 글자로 (자리 수는 같음)
            // 같은 글자가 여러 곳이면 그 날짜가 적힌 줄 안에서 먼저 (같은 날 다른 일이 서로 바뀌지 않게)
            const words = s => s.replace(/\s+/g, '');
            const inLine = n => words(n.parentElement?.closest('p, li, td, h1, h2, h3, h4')?.textContent || n.data).includes(words(d.line));
            const find = () => { const all = texts().filter(n => flat(n).includes(d.match)); return all.find(inLine) || all[0]; };
            let node = find();
            if (!node) {   // 굵게 칠한 날짜(ui.js markDates)와 경계가 어긋나면 그 줄의 굵게를 풀고 다시
                const line = [...root.querySelectorAll('.dt')].map(x => x.parentElement).find(p => flat({ data: p.textContent }).includes(d.match));
                if (!line) continue;
                for (const b of line.querySelectorAll('.dt')) b.replaceWith(b.textContent);
                line.normalize();
                node = find();
            }
            if (!node) continue;
            const at = flat(node).indexOf(d.match);
            const rest = node.splitText(at);
            rest.splitText(d.match.length);
            rest.replaceWith(dateChip(it, d, d.match, onChange));
        }
    });
}

function dateChip(it, d, label, onChange = null) {
    const chip = el('button.md-date', { type: 'button', dataset: { memo: it.id, day: d.date, aiKeep: '' } }, label);
    const day = d.date;   // 글에 적힌 날짜 (창에서 날짜를 바꿔 넣어도 이 글자는 그대로)
    const mark = r => {
        for (const x of d.twins) x.put = r;
        for (const c of document.querySelectorAll(`.md-date[data-memo="${it.id}"][data-day="${day}"]`)) c.dispatchEvent(new Event('memo-date'));
    };
    const draw = () => {
        const on = d.put ?? (d.added ? d : null);
        chip.classList.toggle('added', !!on);
        chip.title = on ? `✓ 일정에 넣었어요 — ${shortDay(on.date)} ${on.text}` : `누르면 일정·할 일로 넣기 — ${shortDay(day)}${d.time ? ' ' + d.time : ''} ${d.text}`;
    };
    draw();
    chip.addEventListener('memo-date', draw);
    chip.addEventListener('click', e => {
        e.stopPropagation();
        // 어디서나 같은 일정 창 (일정 | 마감 | 할 일). 할 일로 넣으면 달력 ✓ 는 붙지 않음
        const on = d.put ?? (d.added ? d : null);
        openEventPop(chip, { ...d, ...(on || {}), added: !!on, item_id: it.id,
            onDone: r => { if (r.kind !== 'todo') mark(r); onChange?.(); },
            onUndo: () => { mark(undefined); onChange?.(); } });
    });
    return chip;
}
