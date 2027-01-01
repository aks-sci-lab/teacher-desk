// 평가 자료를 어디서 가져오는지 한 곳에 모아 둔다.
// #demo·#demo-blocks 는 가짜 평가(클라우드 없이). 그 밖의 #평가이름 은 평가용 Firebase 에서: 익명 로그인 → 인증코드로 자리 잡기 → 문항 읽기 → 저장·제출·AI 질문 기록(cloud/session.js).
import { DEMO_SHEET, DEMO_BLOCKS, demoReply } from './demo.js';
import { normCode } from './store.js';
import { normalizeSheet } from './sheet.js';
import { createClient, CloudError } from './cloud/fs.js';
import { createSession } from './cloud/session.js';
import { FIREBASE } from './cloud/config.js';

export class OpenError extends Error {
    constructor(message, code) { super(message); this.code = code; }
}

// 시험에서 가짜 fetch·저장소·주소를 넣는 자리(화면 코드는 쓰지 않음)
export function makeCloud(evalId, code, env = {}) {
    const client = createClient({ ...FIREBASE, ...(env.config || {}) }, { fetch: env.fetch, storage: env.storage, now: env.now });
    return { client, session: createSession(client, evalId, code, env.session || {}) };
}

// → {sheet(원본 JSON), meta, closesAt, now()(서버 시각), askAI(itemId, q, rec, onSent), checkAI(n), aiLimit(), loadQuestions(), closeInfo(), submit(payload), cloud:{load, save}|null, demo:boolean}
export async function openEval(evalId, code, env = {}) {
    const c = normCode(code);
    if (c.length < 4) throw new OpenError('인증코드를 모두 써 주세요.', 'short');
    if (evalId === 'demo' || evalId === 'demo-blocks') {
        let n = 0;
        return {
            demo: true,
            now: Date.now,
            cloud: null,
            sheet: evalId === 'demo' ? DEMO_SHEET : DEMO_BLOCKS,
            meta: `인증코드 ${c}`,
            askAI: async () => { await new Promise((r) => setTimeout(r, 600)); return demoReply(n++); },
            submit: async () => { await new Promise((r) => setTimeout(r, 500)); return { at: Date.now() }; },
        };
    }
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(evalId)) throw new OpenError('평가 주소가 올바르지 않아요. 선생님이 알려 준 주소를 다시 확인해 주세요.', 'bad-id');
    const { session } = makeCloud(evalId, c, env);
    const { meta, seat, sheetJson } = await session.enter();
    const sheet = normalizeSheet({ ...sheetJson, aiExtra: (seat && Number(seat.aiExtra)) || 0 });
    return {
        demo: false,
        sheet,
        meta: env.label || `인증코드 ${c}`, // 공통 QR 설문은 '학번 10305'(main.js)
        evalTitle: meta.title || sheet.title,
        closesAt: Number(meta.closesAt) || 0, // 마감 시각(ms) — 마감 5분 전부터 클라우드 저장을 자주(main.js)
        now: session.now, // 마감까지 남은 시간은 기기 시계가 아니라 이 시각으로
        cloud: { load: () => session.load(sheet), save: (answers, trace, o) => session.save(sheet, answers, trace, o) },
        code: env.label ? '' : c, // 위 막대에 늘 보일 인증코드(활동지의 코드 쪽지와 같은지 보게)
        askAI: (itemId, q, rec, onSent) => session.askAI(itemId, q, rec, onSent),
        checkAI: (n) => session.checkAI(n),
        aiLimit: () => session.aiLimit(),
        loadQuestions: () => session.questions(),
        closeInfo: () => session.closeInfo(),
        submit: async (payload) => {
            const r = await session.save(sheet, payload.answers, payload.trace, { submit: true, force: true, drawings: payload.drawings });
            return { at: r.at };
        },
    };
}

export { CloudError };
