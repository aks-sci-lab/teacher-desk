// AI 채팅창이 말없이 멈추지 않게: 처리하다 난 오류를 채팅창에 짧은 우리말로 알리고 사용 기록에 남김.
// (2026-12-22 "○○ 양식 찾아줘"가 코드 오류로 아무 반응 없이 멈추던 일에서)
import { logUse } from './uselog.js';

export const STOPPED = '부탁을 처리하다가 멈췄어요. 한 번 더 보내 보고, 또 멈추면 알려 주세요.';

// d = { bubble(who, text), question: 입력 칸 }. 돌려주는 guard(fn) 은 fn 과 같게 움직이되 오류를 삼키지 않고 보여 줌
export function createGuard({ bubble, question }) {
    return fn => async (...args) => {
        const typed = question.value;
        try {
            return await fn(...args);
        } catch (e) {
            const why = String(e?.message || e || '');
            logUse('error', `AI 채팅: ${why}`, { where: (e?.stack || '').split('\n')[1]?.trim().split('/').pop() || '' });
            if (!question.value) question.value = typed;   // 다시 보낼 수 있게 쓴 글을 돌려놓음
            bubble('ai', /[가-힣]/.test(why) ? why : STOPPED).node.classList.add('err');   // 영어 오류 글은 사용 기록에만
            return undefined;
        }
    };
}
