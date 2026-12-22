// 쪽지·공문을 보고 어떤 문서를 만들지 짐작 (고2, 2026-12-22). 예전에는 무엇이 오든 '보고서 작성'으로 고정돼 있었음.
// '…계획서를 제출해 주세요'처럼 낼 문서가 하나로 분명할 때만 sure — 아니면 짐작을 앞에 두고 고르기 팝업(docmake.js). DOM 없음.
export const KINDS = ['결과 보고서', '운영 계획서', '회신 문서', '안내문(가정통신문)', '회의록', '한 장 요약'];
const WORDS = [
    ['회의록', /회의록|협의록/], ['운영 계획서', /계획서|운영\s*계획|계획(?=을?\s*(?:제출|수립|작성))/],
    ['결과 보고서', /보고서|결과\s*보고|결과(?=를?\s*(?:제출|보고|작성))/],
    ['안내문(가정통신문)', /가정\s*통신문|안내문/], ['회신 문서', /회신|답변서|의견서/],
];
const ASK = /제출|작성|보내|회신|수립|주시기|주세요|바랍니다|부탁/;

export function guessKind(title = '', body = '') {
    const lines = `${title}\n${body}`.split(/\n|(?<=[.!?])\s+/);
    const asked = new Set();
    for (const line of lines) if (ASK.test(line)) for (const [name, re] of WORDS) if (re.test(line)) asked.add(name);
    const strong = [...asked].filter(x => x !== '회신 문서');   // '회신 바랍니다'는 문서 종류가 아니라 보내 달라는 말일 때가 많음
    if (strong.length === 1) return { kind: strong[0], sure: true };
    const named = WORDS.find(([, re]) => re.test(title))?.[0];
    return { kind: strong[0] || named || '회신 문서', sure: false };
}
