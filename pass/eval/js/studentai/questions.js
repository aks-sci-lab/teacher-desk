// 학생 AI 모듈 — 질문 하나하나의 표시(거절·돌려줌)와 클라우드 질문으로 대화 맞추기.
// rules.js 와 따로 둔 까닭: 새 판이 나간 직후 브라우저에 옛 rules.js 가 잠깐(10분쯤) 남아 있을 수 있다. 옛 파일에 없는 이름을
// 가져오면 화면이 통째로 비므로, 새로 생긴 이름은 새 파일에서만 가져온다(시험 tests/eval-cloud.test.mjs "옛 파일이 남아도").
// 이 파일도 화면(document)을 쓰지 않는다.
import { aiItems } from './rules.js';

// 질문 표시(데스크 desk/studentai.py 가 질문 문서에 적음):
//   rej 거절한 질문(까닭 이름, 보일 글은 답 칸 a 에 정해 둔 문장) · back 횟수를 돌려줌(거절이거나 AI 가 답하지 못함 — 그 자리 aiExtra 가 1 늘어 있음)
// 한도는 늘어난 aiExtra 로만 셈: 쓴 횟수에서 또 빼면 두 번 늘어난다. 아래 backTotal 은 화면 글('1/3번 사용')에만 쓴다.
export const isCounted = (m) => !!m && m.r === 'me' && !m.rej && !m.back;
export function backTotal(sheet, answers) {
    let n = 0;
    for (const it of aiItems(sheet)) for (const m of logOf(answers, it.id)) if (m.r === 'me' && m.back) n++;
    return n;
}
const logOf = (answers, id) => (answers && answers[id] && Array.isArray(answers[id].log) ? answers[id].log : []);

// 활동지에 옮겨 적을 번호 Q1·Q2·Q3: 받아 준 질문만 차례대로 → Map(질문 번호 n → Q 번호). desk/evalseats.py q_labels 와 같은 셈
export function qLabels(sheet, answers) {
    const ns = aiItems(sheet).flatMap((it) => logOf(answers, it.id)).filter((m) => isCounted(m) && Number.isInteger(m.n)).map((m) => m.n).sort((a, b) => a - b);
    return new Map(ns.map((n, i) => [n, i + 1]));
}

export const WAIT_TEXT = '선생님 PC 의 AI 가 아직 답하지 않았어요. 질문은 전달됐어요. 조금 뒤 [답 다시 확인]을 눌러 보세요.';
// 클라우드에 있는 질문들(docs, 번호 차례)로 AI 칸 대화를 맞춘다 — 태블릿을 바꾸거나 저장 전에 꺼져도 번호·대화가 이어지게.
// 클라우드에 없는 질문(보내다 끊긴 것)은 전달되지 않은 것이라 뺀다. → 새 answers(원래 것은 안 바꿈)
export function applyQuestions(sheet, answers, docs) {
    const items = aiItems(sheet);
    if (!items.length) return answers;
    const ids = new Set(items.map((i) => i.id));
    const out = { ...answers };
    items.forEach((it, k) => {
        const a = (answers && answers[it.id]) || {};
        const old = logOf(answers, it.id);
        const log = old.filter((m) => !Number.isInteger(m.n)); // 번호가 없던 아주 예전 기록은 그대로
        for (const d of docs) {
            if (d.item !== it.id && !(k === 0 && !ids.has(d.item))) continue; // 지금은 없는 칸의 질문도 번호를 잇도록 첫 칸에
            const text = String(d.text || '');
            const had = old.find((m) => m.r === 'me' && m.n === d.n && m.t === text);
            const me = had ? { ...had } : { r: 'me', t: text, n: d.n, at: d.at || 0, ms: d.ms || 0, pa: d.pa || 0, big: d.big || 0 };
            delete me.rej; delete me.back;
            const r = replyOf(d);
            log.push(r ? { ...me, ...marksOf(r) } : me, r ? { r: 'ai', t: r.a, n: d.n } : { r: 'ai', t: WAIT_TEXT, n: d.n, wait: true });
        }
        out[it.id] = { log, used: log.filter((m) => m.r === 'me').length, ack: a.ack === true || log.length > 0 };
    });
    return out;
}

// 질문 문서 → 답 {a, rej?, back?, failed?} 또는 null(아직)
export function replyOf(d) {
    if (!d || (d.st !== 'answered' && d.st !== 'failed')) return null;
    if (d.st === 'answered' && typeof d.a !== 'string') return null;
    return { a: d.a || 'AI 가 이 질문에는 답하지 못했어요.', ...marksOf(d), ...(d.st === 'failed' ? { failed: true } : {}) };
}
export const marksOf = (d) => ({ ...(typeof d.rej === 'string' && d.rej ? { rej: d.rej } : {}), ...(d.back === true ? { back: true } : {}) });
