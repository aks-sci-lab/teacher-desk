// 쪽지·공문으로 문서를 만들 때 같이 줄 기한 (화면 없음, tests/memodue.test.mjs).
// AI 요약의 마감이 먼저. 없으면 글에서 찾은 날짜 가운데 '제출·회신' 줄의 날짜, 그것도 없으면 하나뿐인 마감.
// 날짜가 여럿이라 어느 것인지 모르면 붙이지 않음 — 문서를 쓰는 AI 가 쪽지 글을 읽고 정함
// (12-24 2차 점검 D5: 제출은 12. 28. 인데 먼저 나온 12-23 을 기한으로 붙이던 것)
const SEND = /제출|회신|보내|송부/;

export function dueText(it) {
    const m = ((it.ai && it.ai.text) || '').match(/(?:마감\s*기한|날짜·기한)\s*[:：]\s*(.+)/);
    let due = m && !/^(없음|모름|-)\.?$/.test(m[1].trim()) ? m[1].trim() : '';
    if (!due) {
        const left = (it.events || []).filter(e => !e.done && e.date);
        const days = list => [...new Set(list.map(e => e.end_date || e.date))];
        const send = days(left.filter(e => SEND.test(e.text || '')));
        const pick = send.length ? send : days(left.filter(e => e.kind === 'deadline'));
        if (pick.length === 1) due = pick[0];
    }
    return due ? ` (기한: ${due})`.slice(0, 120) : '';
}
