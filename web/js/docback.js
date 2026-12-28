// 문서 창 머리 아래 줄: 만든 곳으로 돌아가기 · 답장에 첨부 (D-a, 12-09 업무 흐름 검토 공통 규칙 3)
// 선생님 12-09 "문서 작성은 … 업무흐름에 맞는것도 중요해": 쪽지·공문을 보고 문서를 만든 뒤 그 쪽지로 돌아가거나
// 만든 문서를 붙여 답장하는 길이 끊겨 있었음 → 문서 창 위 한 줄에
//   [↩ 쪽지로] / [↩ 공문으로] (만든 곳으로) · 쪽지에서 만든 문서면 [↩ 답장에 첨부] (그 쪽지 답장 칸이 이 문서를 붙인 채 열림)
// 선생님 12-09 "답장은 쪽지에서 열었을때만 그냥 보내기는 항상": 다른 분께 보내기는 이 줄이 아니라 모든 문서 창 머리의
// [✉ 보내기](docwin.js → sendTab) — 새 쪽지 칸에 붙여 열림, 받는 사람·다른 첨부 더하기·[보내기]는 쓰기 칸에서 선생님이.
// 쪽지 첨부를 연 창(msgattach.js)도, 쪽지로 만든 새 문서(docmake.js)도 같은 줄을 씀.
// src: memoctx.js 모양 { kind: '쪽지'|'공문', id, title, from, source, status }
import { el, guarded } from './ui.js';
import { itemSource, setTabSource, tabSource } from './memoctx.js';

const short = t => { const s = String(t || '').trim(); return s.length > 24 ? `${s.slice(0, 23)}…` : s; };
export const canReply = src => src?.kind === '쪽지' && src.source === 'cool' && !!src.from && !!src.id;

// 탭(떠 있는 문서 창)에 줄을 붙임. 탭으로 옮겼다 다시 띄워도 남게 tab.winAction (docwin.js)
export function offerBack(tab, src, { note = '' } = {}) {
    if (!tab || !src?.id || !['쪽지', '공문'].includes(src.kind)) return;
    tab.winAction = () => backBar(tab, src, note);
    tab.win?.setAction(tab.winAction());
}

// 다시 연 문서: 판 기록에 적힌 원래 쪽지·공문을 붙임 (12-28 업무 잇기 가11, desk/hwpown.py source_of). 방금 만든 창이면 이미 붙어 있음
export function restoreFrom(tab, it) {
    if (!it || !tab?.id || tabSource(tab.id)) return;
    const src = itemSource(it);
    setTabSource(tab.id, src);
    offerBack(tab, src);
}

export function backBar(tab, src, note = '') {
    const memo = src.kind === '쪽지';
    const text = note || (memo ? `💬 ${src.from ? `${src.from} 선생님 ` : ''}쪽지 「${short(src.title)}」에서` : `📄 공문 「${short(src.title)}」에서`);
    return el('div.dw-act-in', { style: 'display: contents' },
        el('span.dw-act-text', { title: src.title || '' }, text),
        el('button.btn.small', {
            type: 'button', title: memo ? '이 문서를 만든 쪽지 창을 다시 엽니다' : '이 문서를 만든 공문을 다시 엽니다',
            onclick: guarded(() => goBack(src)),
        }, memo ? '↩ 쪽지로' : '↩ 공문으로'),
        canReply(src) ? el('button.btn.small.primary', {
            type: 'button',
            title: `이 문서를 붙여 ${src.from} 선생님께 답장합니다. 고친 내용이 있으면 먼저 저장한 뒤 붙고, 쪽지 창 아래 답장 칸에서 내용을 쓰고 [보내기]`,
            onclick: guarded(() => toReply(tab, src)),
        }, '↩ 답장에 첨부') : null);
}

async function goBack(src) {
    if (src.kind === '쪽지') {
        const { openMemoNote } = await import('./views/messenger.js');
        return openMemoNote({ id: src.id, source: src.source || 'cool', status: src.status });
    }
    (await import('./views/inbox.js')).openItem(src.id);
}

// [✉ 보내기]: 이 문서를 '✉ 새 쪽지' 칸에 붙여 엶 (보내기는 선생님이)
export async function sendTab(tab) {
    const { writeWithFiles } = await import('./views/messenger.js');
    const { attachToNew } = await import('./views/msgattach.js');
    if (await attachToNew(tab)) await writeWithFiles([]);   // 붙여 둔 새 쪽지 칸을 엶
}

async function toReply(tab, src) {
    await import('./views/messenger.js');   // 답장 칸(draftFor·openReply)을 msgattach 에 이어 줌
    const { attachOpenDoc } = await import('./views/msgattach.js');
    return attachOpenDoc(tab, { id: src.id, sender: src.from, status: src.status });
}
