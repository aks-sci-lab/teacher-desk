import { h } from './dom.js';
import { normalizeSheet } from './sheet.js';
import { createStore, pickDraft } from './store.js';
import { readUntil } from './gate.js';
import { openEval, makeCloud } from './loader.js';
import { mountSheet } from './render.js';
import { cloudDelay, sameAnswers } from './cloud/session.js';
import { aiItems } from './studentai/index.js';
import { applyQuestions } from './studentai/questions.js';
import { SID_RE, normName, pickEval, nameHash, whoKey, seatCode, lastWho, rememberWho } from './cloud/selfseat.js';

const app = document.getElementById('app');
// 주소 # 뒤가 평가 이름: #demo = 미리보기(가짜 평가), 그 밖은 선생님이 올린 평가(클라우드).
const evalId = decodeURIComponent((location.hash || '').replace(/^#/, '').split('&')[0]).trim();
// 코드 쪽지 QR 은 #평가&c=인증코드 → 입장 칸에 코드를 미리 채움(D4)
const qrCode = (((location.hash || '').split('&').find((x) => x.startsWith('c=')) || '').slice(2)).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16);
const SAVE_DELAY = 600;

const REC_AI = '쓰는 동안 AI 에게 한 질문, 붙여넣기를 시도한 횟수, 다른 화면으로 나간 횟수가 선생님께 기록돼요. 선생님이 확인할 때 참고하는 기록이에요.';
const REC_NO_AI = '쓰는 동안 붙여넣기를 시도한 횟수, 다른 화면으로 나간 횟수가 선생님께 기록돼요. 선생님이 확인할 때 참고하는 기록이에요.';

// 입장 화면 제목은 평가 이름으로(선생님 12-16 시뮬레이션: 자기 평가서도 '수행평가'로 보였음).
// 평가 정보(제목·학생 AI 켬)는 로그인한 기기면 읽을 수 있음(규칙 evals/{eid} get). 한 번 읽으면 그대로 씀. 못 읽으면 오류(kind)를 던짐
const idOk = /^[A-Za-z0-9_-]{8,40}$/.test(evalId) && !evalId.startsWith('demo');
let gateInfoP = null;
function gateInfo() {
    if (!idOk) return Promise.resolve(null);
    if (!gateInfoP) {
        gateInfoP = (async () => {
            const { client } = makeCloud(evalId, '');
            await client.ensureAuth();
            return client.get(`evals/${evalId}`);
        })();
        gateInfoP.catch(() => { gateInfoP = null; });   // 못 읽은 것은 기억하지 않음(다음에 다시 읽게)
    }
    return gateInfoP;
}

// 공통 QR 설문(평가 정보 open, 2026-12-16): 인증코드 대신 학번·이름을 써서 들어감 — 반은 학번으로 저절로(route)
const store0 = (() => { try { return window.localStorage; } catch (e) { return null; } })();
function showSelf(info, message) {
    document.title = (info.title || '설문').trim();
    app.textContent = '';
    const who = lastWho(store0);
    const sidIn = h('input', { type: 'text', class: 'code-in', id: 'sid', maxlength: 5, inputmode: 'numeric', autocomplete: 'off', 'aria-label': '학번', placeholder: '학번 5자리 (예: 10305)' });
    const nameIn = h('input', { type: 'text', class: 'code-in', id: 'nm', maxlength: 20, autocomplete: 'off', 'aria-label': '이름', placeholder: '이름' });
    if (who) sidIn.value = who.sid;
    const err = h('p', { class: 'gate-err', role: 'alert' }, message || '');
    const btn = h('button', { type: 'submit', class: 'btn primary big' }, '입장하기');
    // 명렬과 다르다고 두 번 나오면(같은 학번·이름) '그대로 들어가기' — 명렬에 아직 없는 전학생 등. 선생님 화면엔 '이름이 명렬과 달라요'
    const force = h('button', { type: 'button', class: 'btn', hidden: true }, '맞게 썼어요, 그대로 들어가기');
    const form = h('form', { class: 'gate-form', autocomplete: 'off' },
        h('label', { for: 'sid', class: 'gate-label' }, '학번'), sidIn,
        h('label', { for: 'nm', class: 'gate-label' }, '이름'), nameIn, err, btn, force);
    let miss = '', forced = false;
    const fresh = () => { sidIn.removeAttribute('aria-invalid'); nameIn.removeAttribute('aria-invalid'); };
    sidIn.addEventListener('input', () => { sidIn.value = sidIn.value.replace(/[^0-9]/g, ''); fresh(); });
    nameIn.addEventListener('input', fresh);
    force.addEventListener('click', () => { forced = true; form.requestSubmit(); });
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const sid = sidIn.value.trim(), name = normName(nameIn.value);
        if (!SID_RE.test(sid)) { err.textContent = '학번 5자리를 써 주세요(학년 1자리·반 2자리·번호 2자리, 예: 10305).'; sidIn.focus(); return; }
        if (!name || name.length > 20) { err.textContent = '이름을 써 주세요.'; nameIn.focus(); return; }
        err.textContent = '';
        btn.disabled = true;
        btn.textContent = '확인하는 중…';
        try {
            const target = pickEval(info, evalId, sid); // 학번의 반 평가로(없으면 이 평가)
            const nh = await nameHash(target, sid, name);
            const who = await whoKey(target, sid, name);
            const selfSeat = { sid, nh, who, force: forced && miss === `${sid}|${name}` };
            await enter(seatCode(store0, target, sid, nh), target, { session: { selfSeat }, label: `학번 ${sid} · ${nameIn.value.trim()}` });
            rememberWho(store0, sid);
            if (target !== evalId) history.replaceState(null, '', `${location.pathname}${location.search}#${target}`);
        } catch (ex) {
            forced = false;
            if (ex.kind === 'who') {   // 학번·이름이 명렬과 다름 → 그 자리에서 다시 쓰게
                const again = miss === `${sid}|${name}`;
                miss = `${sid}|${name}`;
                sidIn.setAttribute('aria-invalid', 'true');
                nameIn.setAttribute('aria-invalid', 'true');
                force.hidden = !again;
                nameIn.focus();
            }
            err.textContent = ex.message || '들어가지 못했어요. 다시 해 보세요.';
            btn.disabled = false;
            btn.textContent = '입장하기';
        }
    });
    app.append(h('main', { class: 'gate' },
        h('h1', null, document.title),
        h('p', { class: 'gate-sub' }, '자기 학번과 이름을 써서 들어가세요. 다른 사람의 학번으로 들어가면 선생님 화면에 함께 보여요.'),
        form,
        h('p', { class: 'gate-rec' }, info.ai ? REC_AI : REC_NO_AI)));
    (who ? nameIn : sidIn).focus();
}

function showCode(message) {
    document.title = evalId && !evalId.startsWith('demo') ? '평가' : '수행평가';
    app.textContent = '';
    if (!evalId) {
        app.append(h('main', { class: 'gate' }, h('h1', null, '수행평가'),
            h('p', { class: 'gate-sub' }, '선생님이 알려 준 주소나 QR 로 들어와 주세요.')));
        return;
    }
    const input = h('input', {
        type: 'text', class: 'code-in', id: 'code', maxlength: 16, autocomplete: 'off', autocapitalize: 'characters',
        autocorrect: 'off', spellcheck: 'false', inputmode: 'text', 'aria-label': '인증코드', placeholder: '인증코드',
    });
    const err = h('p', { class: 'gate-err', role: 'alert' }, message || '');
    const btn = h('button', { type: 'submit', class: 'btn primary big' }, '입장하기');
    const form = h('form', { class: 'gate-form', autocomplete: 'off' }, h('label', { for: 'code', class: 'gate-label' }, '인증코드'), input, err, btn);
    input.addEventListener('input', () => { input.value = input.value.toUpperCase(); });
    if (qrCode && !message) input.value = qrCode;
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        err.textContent = '';
        btn.disabled = true;
        btn.textContent = '확인하는 중…';
        try {
            await enter(input.value);
        } catch (ex) {
            err.textContent = ex.message || '들어가지 못했어요. 다시 해 보세요.';
            btn.disabled = false;
            btn.textContent = '입장하기';
            input.focus();
        }
    });
    const demo = evalId.startsWith('demo');
    const title = h('h1', null, demo ? '수행평가' : '평가');
    const rec = h('p', { class: 'gate-rec' }, REC_AI);
    app.append(h('main', { class: 'gate' },
        demo ? h('span', { class: 'badge' }, '미리보기') : null,
        title,
        h('p', { class: 'gate-sub' }, evalId.startsWith('demo') ? '미리보기예요. 코드는 아무거나(4자 이상) 써도 돼요.' : '선생님이 나눠 준 인증코드를 써서 들어가세요.'),
        form,
        rec));
    input.focus();
    gateInfo().then((info) => {
        if (!info || !title.isConnected) return;
        if (typeof info.title === 'string' && info.title.trim()) { title.textContent = info.title.trim(); document.title = info.title.trim(); }
        if (!info.ai) rec.textContent = REC_NO_AI;   // 학생 AI 가 없는 평가(자기 평가서 등)는 AI 질문 기록 말을 빼고
    }).catch(() => { /* 못 읽으면 제목은 그대로 */ });
}

const CLOUD_RETRY = [8000, 15000, 30000, 60000];

async function enter(code, target = evalId, env = {}) {
    const res = await openEval(target, code, env);
    const sheet = normalizeSheet(res.sheet);
    const store = createStore(target, code);
    const local = store.load();
    let cloud = null; // 클라우드에 저장돼 있던 것(이어 쓰기)
    if (res.cloud) {
        try { cloud = await res.cloud.load(); } catch (e) { throw new Error(e && e.message ? `저장된 답을 불러오지 못했어요. ${e.message}` : '저장된 답을 불러오지 못했어요.'); }
    }
    // 이 기기 임시 저장과 클라우드 저장 중 새 글로 이어 씀(기기 시계에 기대지 않음 — store.js pickDraft)
    const pick = pickDraft(local, cloud, res.now() - Date.now());
    const useLocal = pick === 'local';
    // 제출했는지는 클라우드가 기준(선생님이 제출을 다시 열었을 수 있음)
    const draft = useLocal ? { ...local, submittedAt: cloud ? cloud.submittedAt : local.submittedAt }
        : pick ? { answers: cloud.answers, submittedAt: cloud.submittedAt, savedAt: cloud.savedAt, trace: cloud.trace } : null;
    // AI 질문은 클라우드에 있는 것이 기준: 태블릿을 바꾸거나 저장 전에 꺼졌어도 번호·대화를 이어 감
    const start = cloud && (draft || (cloud.questions || []).length) ? applyQuestions(sheet, (draft && draft.answers) || {}, cloud.questions || []) : draft && draft.answers;
    let cloudAt = cloud ? (useLocal ? local.cloudAt : cloud.savedAt) : 0; // 이 기기 글이 마지막으로 전달된 서버 시각
    document.title = sheet.title;
    let view = null, timer = 0, dirty = false;
    const clock = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    // 저장 표시: 클라우드가 있으면 '선생님께 전달됨' 상태를 먼저, 이 기기 저장은 덧붙임
    const st = { local: '', cloud: '', kind: '', localWarn: false };
    // 클라우드가 되면 그 상태만(짧게), 이 기기 저장은 문제가 있을 때만 덧붙임
    const paintStatus = () => view && view.setSaveStatus((res.cloud ? [st.cloud, st.kind === 'warn' && st.localWarn ? st.local : ''] : [st.local]).filter(Boolean).join(' · '), st.kind);
    const flush = () => {
        if (!dirty || !view) return;
        dirty = false;
        clearTimeout(timer);
        const r = store.save(view.getAnswers(), { submittedAt: view.ctx.state.submittedAt, trace: view.getTrace(), claim: cloud ? cloud.claim : 0, cloudAt });
        if (r.ok) { st.local = res.cloud ? '' : `임시 저장됨 ${clock(r.at)}`; st.localWarn = false; if (!res.cloud) st.kind = 'ok'; }
        else if (r.reason === 'full') { st.local = '저장 공간이 모자라요. 사진을 줄이거나 지워 주세요.'; st.localWarn = true; st.kind = 'warn'; }
        else { st.local = '이 브라우저에서는 임시 저장이 안 돼요. 닫지 마세요.'; st.localWarn = true; st.kind = 'warn'; }
        paintStatus();
    };

    // ---- 마감 1분 전 알림: 그때 평가 정보를 다시 읽어(선생님이 시간을 늘렸을 수 있음) 정말 1분 남았을 때만 ----
    let closesAt = res.closesAt || 0, ended = false, endLooks = 0;
    const hasAi = aiItems(sheet).length > 0;
    async function watchClose() {
        if (!res.closeInfo || !closesAt || !view || !view.setNotice) return;
        const left = closesAt - res.now();
        if (left > 61_000) { setTimeout(watchClose, Math.min(left - 60_000, 600_000)); return; }
        let c = null;
        try { c = await res.closeInfo(); } catch (e) { c = { closed: left <= 0, closesAt }; } // 못 읽으면 알고 있던 시각으로
        closesAt = c.closesAt || closesAt;
        const now = closesAt - res.now();
        if (c.closed) {
            ended = true;
            view.setNotice(hasAi ? '평가가 마감됐어요. 더 질문할 수 없어요.' : '평가가 마감됐어요.');
            if (endLooks++ < 10) setTimeout(watchClose, 30_000); // 5분 동안은 선생님이 시간을 늘렸는지 더 봄
        } else if (now > 61_000) {
            ended = false; endLooks = 0;
            view.setNotice('');
            watchClose();
        } else {
            view.setNotice(hasAi ? '마감 1분 전이에요. 질문은 지금 보내야 답을 받을 수 있어요. 제출도 잊지 마세요.' : '마감 1분 전이에요. 다 썼으면 지금 제출해 주세요.');
            setTimeout(watchClose, Math.max(now, 0) + 1500);
        }
    }

    // ---- 클라우드 저장(바뀐 것이 있을 때만 2분마다, 마감 5분 전부터 30초마다 — cloud/session.js cloudDelay) ----
    let cTimer = 0, cDirty = false, cBusy = false, cFail = 0, cNow = false;
    const schedule = (ms) => { if (res.cloud && !cTimer) cTimer = setTimeout(() => { cTimer = 0; syncCloud(); }, ms); };
    async function syncCloud() {
        if (!res.cloud || !view) return;
        if (cBusy) { cDirty = true; return; }
        if (!cDirty) return;
        cDirty = false; cBusy = true;
        st.cloud = '☁ 전달하는 중…'; st.kind = ''; paintStatus();
        try {
            const r = await res.cloud.save(view.getAnswers(), view.getTrace());
            cFail = 0;
            if (ended) { ended = false; view.setNotice(''); } // 마감 뒤 선생님이 시간을 늘려 줌
            cloudAt = r.at; dirty = true; flush(); // 전달한 때를 이 기기 글에도 적어 둠
            st.cloud = `☁ 선생님께 전달됨 ${clock(r.at)}`; st.kind = 'ok';
        } catch (e) {
            cDirty = true; cFail++;
            st.kind = 'warn';
            st.cloud = e && e.kind === 'closed' ? '☁ 평가가 마감돼 전달하지 못했어요' : `⚠ 아직 전달되지 않았어요(${e && e.message ? e.message : '인터넷을 확인해 주세요'}) · 이 기기에는 저장됨`;
            if (!(e && (e.kind === 'toobig' || e.kind === 'denied'))) schedule(CLOUD_RETRY[Math.min(cFail - 1, CLOUD_RETRY.length - 1)]);
        } finally {
            cBusy = false;
            if (cNow) { clearTimeout(cTimer); cTimer = 0; }
            if (cDirty && cFail === 0) schedule(cNow ? 0 : cloudDelay(res.now(), closesAt));
            cNow = false;
        }
        paintStatus();
    }
    const markCloud = () => { cDirty = true; schedule(cloudDelay(res.now(), closesAt)); };
    // 2분을 기다리지 않고 바로(문항을 넘길 때·AI 질문을 보냈을 때). 보내는 중이면 끝나자마자 한 번 더
    const saveNow = () => { flush(); if (!cDirty) return; if (cBusy) { cNow = true; return; } clearTimeout(cTimer); cTimer = 0; syncCloud(); };

    view = mountSheet(app, sheet, {
        answers: start,
        trace: draft && draft.trace,
        submittedAt: draft && draft.submittedAt,
        meta: res.meta,
        code: res.code,
        askAI: res.askAI,
        checkAI: res.checkAI,
        aiLimit: res.aiLimit,
        loadQuestions: res.loadQuestions,
        saveNow,
        submit: res.submit,
        onChange: () => {
            dirty = true;
            if (!res.cloud) view.setSaveStatus('저장 중…', '');
            markCloud();
            clearTimeout(timer);
            timer = setTimeout(flush, SAVE_DELAY);
        },
        // [다음]·[이전]을 누르면 기다리지 않고 바로 저장(이 기기 + 선생님께 전달) — 선생님 12-16 "다음으로 넘어갈 때 저장"
        onStep: saveNow,
        onSubmitted: () => { cloudAt = view.ctx.state.submittedAt || cloudAt; dirty = true; flush(); st.cloud = `☁ 제출 완료 ${clock(view.ctx.state.submittedAt || Date.now())}`; st.kind = 'ok'; cDirty = false; paintStatus(); },
    });
    if (res.cloud) {
        if (draft) st.cloud = `☁ 이어서 쓰는 중 · ${clock(draft.savedAt || Date.now())}에 저장한 글`;
        else st.cloud = '☁ 쓴 글은 2분마다 선생님께 전달돼요(제출하면 바로)';
        st.kind = 'ok';
        paintStatus();
        // 이 기기에만 있던 글을 올림. 질문만 이어 붙인 것이면 제출한 뒤에는 안 올림('쓰는 중'으로 바뀌지 않게)
        if (start && ((useLocal && !sameAnswers(sheet, local.answers, cloud.answers)) || (!(draft && draft.submittedAt) && !sameAnswers(sheet, start, cloud.answers)))) markCloud();
        watchClose();
    } else if (draft) {
        view.setSaveStatus(`이어서 쓰는 중 · ${clock(draft.savedAt)}에 저장한 글을 불러왔어요`, 'ok');
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });
    addEventListener('pagehide', flush);
    if (res.demo) {
        app.append(h('p', { class: 'demo-foot' }, h('button', {
            type: 'button', class: 'btn ghost',
            onClick: () => { dirty = false; store.clear(); showCode(); },
        }, '미리보기 끝내고 처음부터 다시')));
    }
    window.scrollTo(0, 0);
}

addEventListener('hashchange', () => location.reload());
// 공통 QR 설문이면 학번·이름 칸, 아니면 인증코드 칸. 평가 정보를 못 읽는 동안은 어느 쪽인지 모르므로 기다리는 화면(gate.js)
function openGate() {
    let skip = false, wake = () => {};
    const say = h('p', { class: 'gate-sub', role: 'status' }, '불러오는 중…');
    const again = h('button', { type: 'button', class: 'btn primary big', onClick: () => wake() }, '지금 다시 해 보기');
    const byCode = h('button', { type: 'button', class: 'btn ghost', onClick: () => { skip = true; wake(); showCode(); } }, '선생님께 받은 인증코드가 있어요');
    const box = h('main', { class: 'gate' }, say);
    app.textContent = '';
    app.append(box);
    const onLine = () => wake();
    addEventListener('online', onLine);
    readUntil(gateInfo, {
        onWait: (text) => {
            say.textContent = text;
            if (!again.isConnected) box.append(h('p', { class: 'gate-sub' }, '전에 이 기기에서 쓴 글은 지워지지 않아요. 같은 기기로 들어오면 이어서 쓸 수 있어요.'), h('div', { class: 'gate-form' }, again, byCode));
        },
        pause: (ms) => new Promise((ok) => { const t = setTimeout(ok, ms); wake = () => { clearTimeout(t); say.textContent = '다시 불러오는 중…'; ok(); }; }),
        stopped: () => skip,
    }).then((info) => {
        removeEventListener('online', onLine);
        if (skip) return;
        if (info && info.open) showSelf(info);
        else if (info) showCode();
        else { say.textContent = '이 평가를 찾지 못했어요. 선생님께 새 주소나 QR 을 받아 주세요.'; box.replaceChildren(say); }   // 지운 평가의 옛 QR
    });
}
if (idOk && !qrCode) openGate();
else showCode();
