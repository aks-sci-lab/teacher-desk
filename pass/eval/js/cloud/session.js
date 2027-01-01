// 학생 한 명(= 인증코드 하나)이 클라우드와 주고받는 일: 입장·불러오기·저장·제출·AI 질문 기록.
// 화면(document)을 쓰지 않는다. 자리 모양과 규칙은 desk/evalcloud.rules 의 머리말과 같다.
import { CloudError, makeWrite, SERVER } from './fs.js';
import { allItems, progress, cleanAnswers, cleanTrace, blankAnswer } from '../sheet.js';
import { normCode } from '../store.js';
import { aiItems } from '../studentai/rules.js';
import { replyOf, WAIT_TEXT } from '../studentai/questions.js';

export const AI_WAIT_MS = 60000; // 질문을 보낸 뒤 AI 답을 기다리는 시간
export const AI_POLL_MS = 2500;
export const MAX_DOC = 900_000; // 문서 하나(1MiB) 안에 들어가게 남기는 여유

// 클라우드 저장 간격(선생님 2026-12-09 "2분마다 저장, 변동이 있을 때만"): 바뀐 것이 있을 때만 2분마다.
// 마감 5분 전부터는 30초마다(마감 뒤에는 규칙이 쓰기를 막아, 마지막 몇 분 글이 선생님께 안 갈 수 있어서).
// 제출·다른 화면으로 나갈 때는 이 간격과 상관없이 바로 보낸다(main.js).
export const CLOUD_EVERY_MS = 120_000;
export const CLOUD_LAST_MS = 30_000;
export const CLOUD_LAST_WINDOW_MS = 5 * 60_000;
export function cloudDelay(now, closesAt) {
    const left = Number(closesAt) - Number(now);
    return Number.isFinite(left) && closesAt > 0 && left <= CLOUD_LAST_WINDOW_MS ? CLOUD_LAST_MS : CLOUD_EVERY_MS;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PHOTO_SUFFIX = (i) => `-p${i}`;

// ---- 답 ↔ 문서들 ----
// 문항 하나 = 문서 하나({t: 답을 JSON 글로}). 사진은 한 장씩 따로({item}-p0, -p1 …), 그림은 PNG 를 p 칸에.
// → Map(문서 이름 → {t, p?}) — 문서 이름은 문항 번호와 같다.
export function splitAnswers(sheet, answers, drawings = {}) {
    const out = new Map();
    for (const it of allItems(sheet)) {
        if (blankAnswer(it) === null) continue;
        const v = answers[it.id];
        if (v === undefined) continue;
        if (it.kind === 'photo') {
            const list = Array.isArray(v) ? v : [];
            list.forEach((ph, i) => out.set(it.id + PHOTO_SUFFIX(i), { t: String(ph.data || '') }));
            out.set(it.id, { t: JSON.stringify(list.map((ph) => ({ w: ph.w, h: ph.h }))) });
        } else {
            const d = { t: JSON.stringify(v) };
            if (it.kind === 'draw' && drawings[it.id]) d.p = drawings[it.id];
            out.set(it.id, d);
        }
    }
    for (const [id, d] of out) {
        if (d.t.length + (d.p ? d.p.length : 0) > MAX_DOC) throw new CloudError('사진이나 그림이 너무 커요. 사진을 줄이거나 지워 주세요.', 'toobig', { item: id });
    }
    return out;
}

// 이 평가가 쓰는 답 문서 이름 전부(문항 번호, 사진은 번호-p0 …). 데스크가 올릴 때 규칙에 넣는 목록(ids)과 같아야 한다 — desk/evalcloud.py analyze_sheet.
export function answerDocIds(sheet) {
    const out = [];
    for (const it of allItems(sheet)) {
        if (blankAnswer(it) === null) continue;
        out.push(it.id);
        if (it.kind === 'photo') for (let i = 0; i < it.max; i++) out.push(it.id + PHOTO_SUFFIX(i));
    }
    return out;
}

// docs: [{id, t, p?}] → {문항: 답}. 깨진 것은 건너뜀(그 문항은 빈 채로)
export function joinAnswers(sheet, docs) {
    const byId = new Map(docs.map((d) => [d.id, d]));
    const out = {};
    for (const it of allItems(sheet)) {
        const d = byId.get(it.id);
        if (!d || typeof d.t !== 'string') continue;
        try {
            const v = JSON.parse(d.t);
            if (it.kind === 'photo') {
                const list = Array.isArray(v) ? v : [];
                out[it.id] = list.map((m, i) => {
                    const p = byId.get(it.id + PHOTO_SUFFIX(i));
                    return p && typeof p.t === 'string' ? { w: m.w, h: m.h, data: p.t } : null;
                }).filter(Boolean);
            } else {
                out[it.id] = v;
            }
        } catch (e) { /* 깨진 답은 건너뜀 */ }
    }
    return out;
}

// 두 답이 같은가(이 기기 글을 다시 올릴지). 제출한 뒤 새로 고침만 해도 '쓰는 중'으로 바뀌지 않게, 다를 때만 올림
export function sameAnswers(sheet, a, b) {
    const flat = (x) => JSON.stringify([...splitAnswers(sheet, cleanAnswers(sheet, x || {}))].map(([id, d]) => [id, d.t]));
    try { return flat(a) === flat(b); } catch (e) { return false; }
}

export function createSession(client, evalId, rawCode, opts = {}) {
    const code = normCode(rawCode);
    const wait = opts.aiWaitMs === undefined ? AI_WAIT_MS : opts.aiWaitMs;
    const poll = opts.aiPollMs === undefined ? AI_POLL_MS : opts.aiPollMs;
    const evalRel = `evals/${evalId}`;
    const seatRel = `${evalRel}/seats/${code}`;
    const name = (rel) => client.docName(rel);
    const sent = new Map(); // 문서 이름 → 마지막으로 보낸 내용(바뀐 것만 다시 보내려고)
    let seatSent = ''; // 자리 칸(상태·진행·기록)을 마지막으로 보낸 내용 — 답도 자리도 그대로면 아예 안 보냄
    let lastAt = 0;
    let sheetRef = null;
    let closesAt = 0; // 마지막으로 읽은 마감 시각(선생님이 늘리거나 일찍 닫을 수 있음 → closeInfo)
    let chain = Promise.resolve(); // 저장은 한 번에 하나씩

    // 입장: 평가 확인 → 자리(인증코드) 잡기 → 문항 읽기. 실패는 CloudError(학생에게 그대로 보여 줄 글).
    async function enter() {
        await client.ensureAuth();
        const meta = await client.getTimed(evalRel);
        if (!meta) throw new CloudError('이 평가를 찾지 못했어요. 주소를 다시 확인해 주세요.', 'notfound');
        if (meta.status === 'closed' || (meta.closesAt && client.serverNow() >= meta.closesAt)) throw new CloudError('이 평가는 마감됐어요.', 'closed');
        if (meta.status !== 'open') throw new CloudError('아직 열리지 않은 평가예요. 선생님이 열어 줄 때까지 기다려 주세요.', 'notopen');
        // 공통 QR 설문: 명렬이 있는 반이면 학번·이름이 명렬과 맞는지 먼저 봄(지문 문서가 있는지만, 이름은 클라우드에 없음)
        const who = opts.selfSeat && opts.selfSeat.who;
        if (who && meta.check && !opts.selfSeat.force && !(await client.get(`${evalRel}/who/${who}`))) {
            throw new CloudError('학번과 이름이 명렬과 달라요. 다시 확인해 입력해 주세요.', 'who');
        }
        closesAt = Number(meta.closesAt) || 0;
        let seat = null;
        try { seat = await client.get(seatRel); } catch (e) { if (e.kind !== 'denied') throw e; }
        if (!seat || seat.uid !== client.uid()) { // 규칙상 읽히면 내 자리지만, 주인을 직접 확인해 둔다
            const self = opts.selfSeat; // 공통 QR 설문: 이 기기가 새 자리를 만듦(학번·이름 지문만, cloud/selfseat.js)
            if (self && !meta.open) throw new CloudError('이 평가는 인증코드로 들어가요. 선생님께 받은 코드를 써 주세요.', 'code');
            try {
                await client.commit([
                    self && !seat
                        ? makeWrite(name(seatRel), { uid: client.uid(), status: 'in', claimedAt: SERVER, sid: self.sid, nh: self.nh }, { create: true })
                        : makeWrite(name(seatRel), { uid: client.uid(), status: 'in', claimedAt: SERVER }, { merge: true }),
                    makeWrite(name(`${evalRel}/members/${client.uid()}`), { code, at: SERVER }),
                ]);
            } catch (e) {
                if ((e.kind === 'denied' || e.kind === 'exists') && self) throw new CloudError('들어가지 못했어요. 평가가 열려 있는지 확인하고, 그래도 안 되면 선생님께 말해 주세요.', 'code');
                if (e.kind === 'denied') throw new CloudError('인증코드가 맞지 않거나, 이미 다른 기기에서 쓰고 있는 코드예요. 다시 확인하고, 그래도 안 되면 선생님께 말해 주세요.', 'code');
                throw e;
            }
            seat = await client.get(seatRel);
        }
        let doc = null;
        try { doc = await client.get(`${evalRel}/pub/sheet`); } catch (e) {
            if (e.kind !== 'denied') throw e;
            // 입장 도장이 없을 때(선생님이 지웠거나 예전 기기): 이미 내 자리이면 도장만 다시 찍음
            await client.commit([makeWrite(name(`${evalRel}/members/${client.uid()}`), { code, at: SERVER })]);
            doc = await client.get(`${evalRel}/pub/sheet`);
        }
        if (!doc || typeof doc.json !== 'string') throw new CloudError('평가 문항을 읽지 못했어요. 선생님께 말해 주세요.', 'notfound');
        try { sheetRef = JSON.parse(doc.json); } catch (e) { throw new CloudError('평가 문항이 깨져 있어요. 선생님께 말해 주세요.', 'bad'); }
        return { meta, seat, sheetJson: sheetRef };
    }

    // 저장돼 있던 답·기록 (이어서 쓰기)
    async function load(sheet) {
        const docs = await client.list(`${seatRel}/ans`);
        for (const d of docs) sent.set(d.id, JSON.stringify({ t: d.t, p: d.p }));
        const seat = await client.get(seatRel);
        if (seat && (seat.status === 'writing' || seat.status === 'submitted')) {
            seatSent = seatKey(seat.status, seat.done, seat.total, seat.trace);
            lastAt = seat.savedAt || 0;
        }
        return {
            answers: joinAnswers(sheet, docs),
            trace: seat && seat.trace ? seat.trace : null,
            submittedAt: (seat && seat.submittedAt) || 0,
            savedAt: (seat && seat.savedAt) || 0,
            questions: aiItems(sheet).length ? await questions() : [],
            claim: (seat && seat.claimedAt) || 0, // 이 기기가 자리를 잡은 서버 시각 — 다른 기기로 바꿔 쓴 적이 있는지 봄(store.js pickDraft)
        };
    }

    // 바뀐 답만 올리고 진행 칸을 고침. final 이면 제출. → {at}
    function save(sheet, answers, trace, o = {}) {
        const run = async () => {
            const ans = cleanAnswers(sheet, answers);
            const docs = splitAnswers(sheet, ans, o.drawings || {});
            const writes = [];
            const marks = [];
            for (const [id, d] of docs) {
                const key = JSON.stringify({ t: d.t, p: d.p });
                if (!o.force && sent.get(id) === key) continue;
                marks.push([id, key]);
                writes.push(makeWrite(name(`${seatRel}/ans/${id}`), { t: d.t, ...(d.p ? { p: d.p } : {}), at: SERVER }));
            }
            const pr = progress(sheet, ans);
            const seat = {
                status: o.submit ? 'submitted' : 'writing',
                done: Math.min(500, pr.done), total: Math.min(500, pr.total),
                savedAt: SERVER, updatedAt: SERVER, trace: cleanTrace(trace),
            };
            const key = seatKey(seat.status, seat.done, seat.total, seat.trace);
            // 바뀐 답이 없고 자리 칸도 지난번과 같으면 보내지 않음(쓰기 0번). 제출·force 는 늘 보냄
            if (!o.force && !o.submit && !writes.length && key === seatSent) return { at: lastAt || Date.now(), skipped: true };
            if (o.submit) seat.submittedAt = SERVER;
            writes.push(makeWrite(name(seatRel), seat, { merge: true }));
            const r = await client.commit(writes);
            for (const [id, k] of marks) sent.set(id, k);
            seatSent = key;
            lastAt = r.at;
            return r;
        };
        const p = chain.then(run, run);
        chain = p.catch(() => {});
        return p;
    }

    // 이 자리가 지금까지 보낸 질문을 1번부터 차례로(없는 번호가 나올 때까지) — 새 태블릿도 내 자리면 읽을 수 있음
    async function questions() {
        const out = [];
        for (let n = 1; n <= 200; n++) {
            const d = await client.get(`${evalRel}/qs/${code}~${n}`);
            if (!d) break;
            out.push({ ...d, n });
        }
        return out;
    }

    // 평가 정보를 다시 읽어 마감을 확인 → {closed, closesAt}
    async function closeInfo() {
        const meta = await client.getTimed(evalRel);
        if (meta) closesAt = Number(meta.closesAt) || 0;
        return { closed: !meta || meta.status !== 'open' || (closesAt > 0 && client.serverNow() >= closesAt), closesAt };
    }

    // AI 질문 하나를 기록(번호·글자 수는 규칙이 지킴)하고 데스크 AI 의 답을 기다린다(desk/studentai.py 가 답을 닮).
    // 문서 이름 {코드}~{번호} — 번호는 평가 전체에서 차례대로(질문 횟수가 평가 전체라서), 어느 AI 칸 질문인지는 item 칸.
    // → {a, rej?, back?, failed?}(studentai/questions.js replyOf). onSent: 질문이 전달된 순간(답을 기다리기 전).
    // 그 번호에 다른 질문이 이미 있으면(다른 태블릿에서 보냄) kind 'taken' — 화면이 questions() 로 번호를 맞춰 다시 보냄.
    // 못 보냈으면 error.kept === false(질문 횟수를 쓰지 않음), 보냈는데 답이 없으면 kept === true(kind 'noanswer' 면 나중에 checkAI 로).
    async function askAI(itemId, text, rec, onSent) {
        const qrel = `${evalRel}/qs/${code}~${rec.n}`;
        const q = { n: rec.n, item: itemId, text, at: SERVER, ms: Math.max(0, Math.round(rec.ms || 0)), pa: rec.pa || 0, big: rec.big || 0, st: 'pending' };
        try {
            await client.commit([makeWrite(name(qrel), q, { create: true })]);
        } catch (e) {
            // 이미 있으면: 같은 글이면 앞서 보낸 것이 도착한 것 → 답만 기다림. 다른 글이면 번호가 어긋난 것(옛 답을 새 질문의 답으로 보이면 안 됨)
            let had = null;
            if (e.kind === 'exists' || e.kind === 'denied') { try { had = await client.get(qrel); } catch (x) { had = null; } }
            if (had && had.text !== text) throw Object.assign(new CloudError('앞서 보낸 질문이 있어 번호를 맞추지 못했어요. 다시 보내 보세요.', 'taken'), { kept: false });
            if (!had) {
                let closed = false;
                if (e.kind === 'denied') { try { closed = (await closeInfo()).closed; } catch (x) { closed = false; } }
                throw Object.assign(new CloudError(closed ? '평가가 마감돼서 질문을 보내지 못했어요.' : e.kind === 'denied'
                    ? '질문을 보내지 못했어요. 질문 횟수나 글자 수를 넘었을 수 있어요. 선생님께 말해 주세요.' : `${e.message} 질문은 아직 보내지 않았어요. 다시 보내 보세요.`, e.kind), { kept: false });
            }
        }
        if (onSent) onSent();
        const t0 = Date.now();
        for (;;) {
            const r = await checkAI(rec.n);
            if (r) return r;
            if (Date.now() - t0 >= wait) throw Object.assign(new CloudError(WAIT_TEXT, 'noanswer'), { kept: true });
            await sleep(poll);
        }
    }

    // 질문 n 의 답을 한 번 읽음 → {a, rej?, back?, failed?} | null(아직)
    async function checkAI(n) {
        let d = null;
        try { d = await client.get(`${evalRel}/qs/${code}~${n}`); } catch (e) { d = null; }
        return replyOf(d);
    }

    // 선생님이 자리표에서 질문을 더 줬는지(D4): 평가 전체 ai.n 과 내 자리 aiExtra 를 다시 읽음(읽기 2번) → {n, extra}
    async function aiLimit() {
        const meta = await client.get(evalRel);
        const seat = await client.get(seatRel);
        return { n: meta && meta.ai && Number.isFinite(meta.ai.n) ? meta.ai.n : 0, extra: (seat && Number(seat.aiExtra)) || 0 };
    }

    return { code, enter, load, save, askAI, checkAI, aiLimit, questions, closeInfo, now: () => client.serverNow() };
}

// 자리 칸 비교용 글(같으면 다시 안 보냄)
function seatKey(status, done, total, trace) {
    return JSON.stringify([status, Number(done) || 0, Number(total) || 0, cleanTrace(trace)]);
}
