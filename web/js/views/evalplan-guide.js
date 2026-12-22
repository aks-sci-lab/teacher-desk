// 평가계획서 처음 쓰는 길 (선생님 2026-12-08 학교 PC "평가계획서를 어떻게 만들어야 할지 전혀 모르겠어"
// → 12-06 '평가 처음'·12-07 '계획서' 시안 모양에 맞추기로 결정).
// - 번호 단계 막대는 두지 않음(평가 하나의 준비·만들기·진행·채점 막대와 헷갈림). 지금 할 일 하나만 크게.
// - 과목 없음: 큰 [＋ 맡은 과목 더하기]. 빈 계획서: 큰 끌어 놓기 칸(누르면 고르기) + [빈 양식으로 시작].
//   표가 있으면 계획서 머리 오른쪽 위 [학교 양식으로 내보내기] 하나(evalplan-edit.js), 빈 곳은 '채울 곳 n' 표시.
// - 'AI 와 함께 쓰기'(시안의 첫 길)는 V1b 에서 이 카드에 붙임.
import { el } from '../ui.js';

export const bigBtn = (label, sub, onclick, primary = true) => el(`button.gd-big${primary ? '.pri' : ''}`, { type: 'button', onclick },
    el('span', label), sub ? el('small', sub) : null);

// 과목이 없을 때 처음 화면 카드
export function firstCard(addSubject) {
    return el('section.eh-card.gd-card',
        el('b.eh-h', '평가계획서 만들기'),
        el('div.gd-main', bigBtn('＋ 맡은 과목 더하기', '과목 이름·학년·반만 적으면 돼요', addSubject)));
}

// 빈 계획서: 끌어 놓기 칸(누르면 파일 고르기, 안에 찾은 비슷한 계획서 found) + 빈 양식으로 시작.
// 쓸 만한 계획서가 없으면(found 가 'found-none' 을 알림) 빈 양식 단추를 옅은 파랑으로 눈에 띄게 (선생님 12-22 "없으면 빈 양식으로 시작해도 되")
export function emptyPlan({ pick, starter, found = null }) {
    const blank = bigBtn('✏️ 빈 양식으로 시작', '지필 2 · 수행 2 줄이 든 표를 만들어요', starter, false);
    found?.addEventListener('found-none', () => blank.classList.add('next'));
    return el('div.gd-start',
        el('div.gd-dropbox',
            el('button.gd-drop', { type: 'button', onclick: pick },
                el('b', '📄 작년 계획서나 학교 양식을 여기에 끌어 놓기'),
                el('small', '누르면 파일을 골라요 · 영역·비율을 읽어 표를 채워 드려요')),
            found),
        blank);
}
