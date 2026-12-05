// 오른쪽 AI 채팅창 — 참고 칩과 '같이 보낸 것' 팝업, 접은 앞 대화 요약 보기 (0.6.154, Claude 프로젝트처럼 2단계)
// - 답 아래 '참고: 🧠 기억 2 · 🗂 앞 대화 요약 · 🔗 메신저 대화 1 · 📰 메뉴별 소식 3' 칩. 누르면 이번 질문에 AI 에 같이 보낸 글을
//   채팅창 안 팝업으로 보여 줌(누른 칩 칸이 앞에). 글은 서버(desk/sidechat.py _refs)가 이 PC 화면용으로 돌려준 것.
// - 앞 대화가 길어 접어 둔 요약도 같은 팝업으로 보여 주고 [요약 지우기].
import { el, clear } from './ui.js';

const ICON = { memory: '🧠', summary: '🗂', cross: '🔗', news: '📰', relay: '📥' };

export function createRefs({ headOf }) {
    const title = el('b');
    const sub = el('p.dock-mem-sub');
    const body = el('div.dock-refs-body');
    const foot = el('div.dock-refs-foot', { hidden: true });
    const sheet = el('div.dock-mem.dock-refs', { hidden: true, role: 'dialog', 'aria-label': 'AI 에 같이 보낸 것', tabIndex: -1 },
        el('div.dock-mem-head', title, el('button.icon-btn', { type: 'button', title: '닫기', 'aria-label': '닫기', onclick: () => close() }, '✕')),
        sub, body, foot);
    sheet.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });

    function open(head, note, sections, focus, footer = []) {
        const h = headOf?.();
        sheet.style.top = h ? `${h.offsetTop + h.offsetHeight}px` : '';
        title.textContent = head;
        sub.textContent = note;
        clear(body, ...sections.map(x => el(`section.dock-refs-sec${x.kind === focus ? '.on' : ''}`,
            el('h3', `${x.icon || ICON[x.kind] || '📎'} ${x.label}`, x.note ? el('span', ` · ${x.note}`) : null),
            el('div.dock-refs-text', x.text))));
        clear(foot, ...footer);
        foot.hidden = !footer.length;
        sheet.hidden = false;
        sheet.focus();
        body.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
    }
    function close() { sheet.hidden = true; }

    // 답 아래 칩 한 줄 (같이 보낸 것이 없으면 null)
    function chips(refs) {
        if (!Array.isArray(refs) || !refs.length) return null;
        return el('div.dock-note.dock-refs-chips', { title: '이번 질문에 AI 에 같이 보낸 것 — 누르면 내용을 보여 줘요' },
            el('span', '참고'),
            ...refs.map(r => el('button.dock-ref-chip', { type: 'button', onclick: () => open('AI 에 같이 보낸 것',
                '이번 질문과 함께 보낸 글이에요. 밖으로 보낼 때는 학생 이름·전화번호를 가렸어요.', refs, r.kind) },
            `${ICON[r.kind] || '📎'} ${r.label}`)));
    }

    function openSummary(s, onDelete) {
        if (!s) return;
        open('앞 대화 요약', `앞 대화 ${s.folded}번을 AI 가 줄여 둔 것이에요${s.at ? ` (${s.at.slice(5).replace('-', '/')})` : ''}. `
            + '다음 질문부터 이 요약과 최근 대화를 같이 보내요.',
        [{ kind: 'summary', label: '앞 대화 요약', note: `${s.folded}번을 줄임`, text: s.text }], 'summary',
        onDelete ? [el('span.muted', '틀린 곳이 있으면 지우세요. 다시 길어지면 새로 줄여요.'),
            el('button.btn.small', { type: 'button', onclick: async () => { if (await onDelete()) close(); } }, '요약 지우기')] : []);
    }

    return { sheet, chips, openSummary, close, show: open };
}
