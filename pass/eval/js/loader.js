// 평가 자료를 어디서 가져오는지 한 곳에 모아 둔다.
// D1 은 #demo(가짜 평가)만 열린다. 실제 평가 열기(익명 입장·코드 확인·클라우드 저장)는 D2 에서 openEval 안을 채운다.
import { DEMO_SHEET, DEMO_AI_REPLY } from './demo.js';
import { normCode } from './store.js';

export class OpenError extends Error {
    constructor(message, code) { super(message); this.code = code; }
}

// → {sheet(원본 JSON), meta, askAI(itemId, q), submit(payload), demo:boolean}
export async function openEval(evalId, code) {
    const c = normCode(code);
    if (c.length < 4) throw new OpenError('인증코드를 모두 써 주세요.', 'short');
    if (evalId === 'demo') {
        return {
            demo: true,
            sheet: DEMO_SHEET,
            meta: `인증코드 ${c}`,
            askAI: async () => { await new Promise((r) => setTimeout(r, 600)); return DEMO_AI_REPLY; },
            submit: async () => { await new Promise((r) => setTimeout(r, 500)); return { at: Date.now() }; },
        };
    }
    throw new OpenError('이 평가는 아직 열려 있지 않아요. 선생님께 물어보세요.', 'not-open');
}
