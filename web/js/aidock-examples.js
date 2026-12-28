// AI 채팅창이 빈 화면에 보여 주는 예시 문장과, 보냈을 때 나와야 하는 것.
// to: 'ai' = AI 답 · 'find' = 업무 폴더 파일 목록 · 나머지 = /api/ai/chat/plan 카드 종류(plan.kind)
// 예시를 더하거나 바꾸면 시험이 실제로 보내 봄: tests/aidock-examples.test.mjs(화면) · tests/test_aidock_examples.py(서버)
export const EXAMPLES = [
    { text: '이 화면 세 줄로 요약해 줘', to: 'ai' },
    { text: '이 공문에서 내가 할 일은?', to: 'ai' },
    { text: '협의회 회의록 양식 찾아줘', to: 'find' },
    { text: '내일 3시 학년 협의회 일정 넣어 줘', to: 'event' },
    { text: '김철수 선생님께 "회의 자료 보냈습니다" 쪽지 보내 줘', to: 'cool' },
    { text: '7번 병결 결석계 써 줘 12/1', to: 'absence' },
    { text: '현장체험학습 가정통신문 써 줘', to: 'doc' },
    { text: '업무 폴더 파일 정리해 줘', to: 'open' },
];
