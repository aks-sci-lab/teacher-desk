// 한국어 조사 고르기: 앞 낱말 끝 글자에 받침이 있으면 '을·이·은·과·으로', 없으면 '를·가·는·와·로' (12-15 전체 점검 어색 10 "을(를)")
// 한글이 아니면(영어·숫자 끝) 알 수 없어 두 모양을 함께 씀: 을(를)
const PAIRS = { '을': ['을', '를'], '를': ['을', '를'], '이': ['이', '가'], '가': ['이', '가'], '은': ['은', '는'], '는': ['은', '는'],
    '과': ['과', '와'], '와': ['과', '와'], '으로': ['으로', '로'], '로': ['으로', '로'] };

export function josa(word, p) {
    const pair = PAIRS[p];
    if (!pair) return `${word}${p}`;
    const s = String(word ?? '').trim();
    const tail = s.replace(/[\s'"’”)\]』」]+$/, '');   // 따옴표·괄호 뒤는 그 앞 글자로
    const digit = { 0: '영', 1: '일', 2: '이', 3: '삼', 4: '사', 5: '오', 6: '육', 7: '칠', 8: '팔', 9: '구' }[tail.at(-1)];   // 숫자는 읽는 소리로('통합과학1'을)
    const code = (digit || tail.at(-1) || '').charCodeAt(0) - 0xac00;
    if (!(code >= 0 && code <= 11171)) return `${s}${pair[0]}(${pair[1]})`;
    const jong = code % 28;
    if (pair[0] === '으로') return s + (jong === 0 || jong === 8 ? '로' : '으로');   // ㄹ 받침도 '로'
    return s + (jong ? pair[0] : pair[1]);
}
