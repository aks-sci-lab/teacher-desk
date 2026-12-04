// 글 속 날짜·시각 자리 찾기 (ui.js markDates 가 굵게 칠함). DOM 없이 시험할 수 있게 따로 둠 (0.6.130)

const P_DATE_MARK = /(20\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*[.일]?\s*(?:\(\s*[월화수목금토일]\s*\))?|\d{1,2}\s*월\s*\d{1,2}\s*일\s*(?:\(\s*[월화수목금토일]\s*\))?|(?<![\d.])\d{1,2}\s*[./]\s*\d{1,2}\s*\.?\s*\(\s*[월화수목금토일]\s*\)|(?<![\d:])\d{1,2}:\d{2}(?![\d:]))(\s*까지)?/g;
// 쿨메신저 답장·전달 머리줄 ('○○님이 보낸글 >> 2026/12/04 16:33:31 (금)', '○○님의 보낸 메시지 전달 >> …'):
// 예전 쪽지를 보낸 때라 일정이 아님 → 강조하지 않음 (서버 desk/extract.py P_COOL_HEAD 와 같은 모양, 선생님 2026-12-04 "답장이 온 날짜는 달력에 넣을 필요 없어")
const P_COOL_HEAD = /님(?:이|의)\s*보낸\s*(?:글|메시지)(?:\s*전달)?\s*>>[^\n]*/g;

// [[시작, 끝], …] — 강조할 날짜·시각 자리
export function dateRanges(text) {
    const skip = [...text.matchAll(P_COOL_HEAD)].map(m => [m.index, m.index + m[0].length]);
    const out = [];
    for (const m of text.matchAll(P_DATE_MARK)) {
        if (skip.some(([a, b]) => m.index >= a && m.index < b)) continue;
        out.push([m.index, m.index + m[0].length]);
    }
    return out;
}
