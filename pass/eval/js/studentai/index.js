// 학생 AI 모듈(D5) — 어떤 수행평가에서든 학생 AI 는 이 한 곳.
//   rules.js 평가마다 다른 설정값(sheet.ai)·질문 수 세기, chat.js 화면(AI 블록), 클라우드 주고받기는 ../cloud/session.js 의 askAI·checkAI.
// 데스크 쪽 짝: desk/studentai.py(고정 기본 규칙으로 답 달기), 교사 화면 web/js/views/evalwb-studentai.js([🤖 학생 AI 설정] 팝업).
export { mount } from './chat.js';
export { AI_DEFAULTS, AI_NOTE, normalizeAiSettings, aiItems, usedTotal, nextNumber, applyQuestions, qLabels } from './rules.js';
