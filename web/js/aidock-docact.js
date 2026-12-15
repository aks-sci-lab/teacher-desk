// AI 채팅창: 문서가 열려 있을 때도 먼저 알아들을 '해 줘' 일 (2026-12-15 전체 점검 고-1)
// 한글 창·문서 작성이 열려 있으면 '지금 문서 같이 보내기'가 켜져, 예전에는 규칙 알아듣기를 통째로 건너뛰었음
// → "내일 3시 협의회 일정 넣어 줘" 가 카드 대신 AI 글 답으로만 가고 일정은 안 들어갔음.
// 문서와 상관없는 일(일정·할 일·쪽지·증·결석계)만 카드로. '정리해 줘'·'써 줘'·'열어 줘' 처럼
// 문서를 두고 하는 말일 수 있는 것(파일 정리·새 문서·화면 열기·정리 규칙)은 지금처럼 문서와 함께 AI 로.
export const DOC_SAFE_ACTS = new Set(['event', 'todo', 'cool', 'pass', 'absence']);

// /api/ai/chat/plan 의 답 r 을 문서가 열린 채로 받아도 되는지. 기억해 줘·바로 답(읽기 명령)은 문서와 상관없어 그대로.
export function fitsOpenDoc(r) {
    if (!r || !r.match) return false;
    if (!r.plan) return true;
    return DOC_SAFE_ACTS.has(r.plan.kind);
}
