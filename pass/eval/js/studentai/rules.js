// 학생 AI 모듈(D5) — 평가마다 다른 값(🤖 학생 AI 설정)과 늘 같은 기본 규칙.
// 어떤 수행평가에서든 학생 AI 는 이 모듈 하나로 똑같이 움직인다. 평가마다 다른 것은 sheet.ai 의 값뿐:
//   n 질문 횟수(평가 전체) · minAsk 최소 질문 수(평가 전체) · qMin·qMax 질문 글자 수 · guard 복사·붙여넣기 막기
// AI 블록에는 goal(과제 목표)·ask(제목)·ph(입력 칸 안내)·off(켬·끔)만 있다.
// 진짜 한도는 클라우드 규칙(desk/evalcloud.rules)이 지키고, 답은 데스크 AI 가 고정 기본 규칙(desk/studentai.py BASE_RULES)으로 단다.
// 이 파일은 화면(document)을 쓰지 않는다 → node 에서 그대로 시험한다.

export const AI_DEFAULTS = { n: 5, minAsk: 0, qMin: 0, qMax: 300, guard: true };
// 학생에게 늘 보이는 한 줄(평가마다 바꾸지 않음) — 데스크의 고정 기본 규칙과 같은 뜻
export const AI_NOTE = '힌트를 주는 AI 예요. 답을 대신 써 주지 않아요. 질문과 대화 기록은 선생님이 함께 봐요.';

const num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
};

// raw: 시트 원본의 ai 칸. legacy: 예전(D1~D3) 블록에 따로 있던 limit·qMin·qMax·minAsk·noPaste(첫 AI 블록)와
// 평가 전체 rules(noPaste·noCopy) — sheet.ai 가 없는 옛 평가에서만 씀.
export function normalizeAiSettings(raw, legacy, rules) {
    const r = raw && typeof raw === 'object' ? raw : null;
    const l = legacy && typeof legacy === 'object' ? legacy : {};
    const rr = rules && typeof rules === 'object' ? rules : {};
    const oldGuard = l.noPaste !== undefined || l.noCopy !== undefined ? l.noPaste !== false || l.noCopy !== false : rr.noPaste !== false || rr.noCopy !== false;
    const src = r || { n: l.limit, minAsk: l.minAsk, qMin: l.qMin, qMax: l.qMax, guard: oldGuard };
    const n = num(src.n, AI_DEFAULTS.n, 1, 50);
    const qMax = num(src.qMax, AI_DEFAULTS.qMax, 20, 2000);
    return {
        n,
        minAsk: num(src.minAsk, AI_DEFAULTS.minAsk, 0, n),
        qMax,
        qMin: Math.min(num(src.qMin, AI_DEFAULTS.qMin, 0, 2000), qMax),
        guard: src.guard !== false,
    };
}

// 시트의 켜진 AI 블록들(normalizeSheet 거친 것)
export function aiItems(sheet) {
    const out = [];
    for (const p of sheet.pages) for (const a of p.acts) for (const i of a.items) if (i.kind === 'ai') out.push(i);
    return out;
}

// 평가 전체에서 쓴 질문 수(모든 AI 블록 합)
export function usedTotal(sheet, answers) {
    let n = 0;
    for (const it of aiItems(sheet)) {
        const a = answers && answers[it.id];
        if (a && Number.isFinite(a.used)) n += a.used;
    }
    return n;
}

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

// 다음 질문 번호(평가 전체에서 차례대로 1, 2, 3 …) — 클라우드 질문 문서 이름 {코드}~{번호}
export function nextNumber(sheet, answers) {
    let max = 0;
    for (const it of aiItems(sheet)) {
        for (const m of logOf(answers, it.id)) if (m.r === 'me' && Number.isInteger(m.n) && m.n > max) max = m.n;
    }
    return Math.max(max, usedTotal(sheet, answers)) + 1;
}
