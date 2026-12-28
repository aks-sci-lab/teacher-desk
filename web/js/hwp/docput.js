// 0.6.171 AI 답을 문서 칸에 바로 넣기 (선생님 "이 내용을 바로 입력하는 기능"): 한글 편집기의 칸 목록 → AI 에게 줄 칸 지도.
// 칸마다 번호(id)·줄 머리(그 줄 맨 왼쪽 칸 글)·칸 머리(그 열 맨 위 칸 글)·지금 글을 붙여, AI 가 "물리(안지훈) 줄의 연수주제 칸"을 번호로 고르게 함.
// 넣는 일은 편집기(hwpedit.js putMany)가 writeSlot 으로 — 앞뒤 같은 글자는 두고 가운데만 바꿔 글자 모양·문단 모양이 그대로.

const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };

// 표 칸의 줄 머리(그 줄 맨 왼쪽 글)·열 머리(그 열 맨 위 글). 본문이면 빈 글
export function headsOf(slots, s) {
    if (s.table == null || s.row == null) return { head: '', top: '' };
    const same = slots.filter(o => o.table === s.table && o.kind === 'cell' && o !== s && String(o.text || '').trim());
    const first = same.filter(o => o.row === s.row && o.col < s.col).sort((a, b) => a.col - b.col)[0];
    const above = same.filter(o => o.row < s.row && o.col <= s.col && s.col < o.col + (o.colSpan || 1)).sort((a, b) => a.row - b.row)[0];
    return { head: first ? short(first.text, 30) : '', top: above ? short(above.text, 30) : '' };
}

// slots: 편집기 칸 목록, labelOf: slotLabel → [{ id, key, row, col, head, top, label, text }]
export function cellMap(slots, labelOf) {
    const out = [];
    for (const s of slots) {
        if (s.kind === 'frame') continue;
        const { head, top } = headsOf(slots, s);
        const text = String(s.text || '');
        if (s.kind === 'para' && !text.trim()) continue;   // 본문 빈 줄은 빼서 지도를 짧게
        out.push({ key: s.key, row: s.row ?? null, col: s.col ?? null, head, top, label: s.label ? labelOf(s) : '', text });
    }
    return out.map((c, i) => ({ id: i + 1, ...c }));
}

// AI 에게 보낼 글 (한 칸 한 줄, 너무 길면 앞쪽만)
export function cellMapText(map, limit = 14000) {
    const lines = [];
    let n = 0;
    for (const c of map) {
        const where = [c.head && `줄: ${c.head}`, c.top && `열: ${c.top}`, c.label && !c.head && `이름: ${c.label}`].filter(Boolean).join(' · ');
        const t = c.text.trim();   // '학년 반:'처럼 이름 뒤 값이 빈 칸도 빈칸 (12-10 점검 담임 어)
        const value = !t ? '(빈칸)' : /^[^:：\n]{1,20}[:：]$/.test(t) ? `${t} (빈칸: 이름 뒤 값 없음)` : short(c.text.replace(/\n/g, ' ⏎ '), 220);
        const line = `#${c.id}${where ? ` (${where})` : ''} = ${value}`;
        n += line.length + 1;
        if (n > limit) break;
        lines.push(line);
    }
    return lines.join('\n');
}
