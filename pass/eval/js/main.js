import { h } from './dom.js';
import { normalizeSheet } from './sheet.js';
import { createStore } from './store.js';
import { openEval, makeCloud } from './loader.js';
import { mountSheet } from './render.js';
import { cloudDelay } from './cloud/session.js';

const app = document.getElementById('app');
// 주소 # 뒤가 평가 이름: #demo = 미리보기(가짜 평가), 그 밖은 선생님이 올린 평가(클라우드).
const evalId = decodeURIComponent((location.hash || '').replace(/^#/, '').split('&')[0]).trim();
// 코드 쪽지 QR 은 #평가&c=인증코드 → 입장 칸에 코드를 미리 채움(D4)
const qrCode = (((location.hash || '').split('&').find((x) => x.startsWith('c=')) || '').slice(2)).replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 16);
const SAVE_DELAY = 600;

const REC_AI = '쓰는 동안 AI 에게 한 질문, 붙여넣기를 시도한 횟수, 다른 화면으로 나간 횟수가 선생님께 기록돼요. 선생님이 확인할 때 참고하는 기록이에요.';
const REC_NO_AI = '쓰는 동안 붙여넣기를 시도한 횟수, 다른 화면으로 나간 횟수가 선생님께 기록돼요. 선생님이 확인할 때 참고하는 기록이에요.';

// 입장 화면 제목은 평가 이름으로(선생님 12-16 시뮬레이션: 자기 평가서도 '수행평가'로 보였음).
// 평가 정보(제목·학생 AI 켬)는 로그인한 기기면 읽을 수 있음(규칙 evals/{eid} get). 못 읽으면 그대로 둠. 한 번만 읽음
let gateInfoP = null;
function gateInfo() {
    if (!gateInfoP) {
        gateInfoP = (async () => {
            if (!/^[A-Za-z0-9_-]{8,40}$/.test(evalId) || evalId.startsWith('demo')) return null;
            try {
                const { client } = makeCloud(evalId, '');
                await client.ensureAuth();
                return await client.get(`evals/${evalId}`);
            } catch (e) { return null; }
        })();
    }
    return gateInfoP;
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
    });
}

const CLOUD_RETRY = [8000, 15000, 30000, 60000];

async function enter(code) {
    const res = await openEval(evalId, code);
    const sheet = normalizeSheet(res.sheet);
    const store = createStore(evalId, code);
    const local = store.load();
    let cloud = null; // 클라우드에 저장돼 있던 것(이어 쓰기)
    if (res.cloud) {
        try { cloud = await res.cloud.load(); } catch (e) { throw new Error(e && e.message ? `저장된 답을 불러오지 못했어요. ${e.message}` : '저장된 답을 불러오지 못했어요.'); }
    }
    // 이 기기 임시 저장과 클라우드 저장 중 더 늦게 저장한 쪽으로 이어 씀
    const hasCloud = !!(cloud && (cloud.savedAt || Object.keys(cloud.answers).length));
    const useLocal = !!local && (!hasCloud || local.savedAt >= cloud.savedAt);
    const draft = useLocal ? local : hasCloud ? { answers: cloud.answers, submittedAt: cloud.submittedAt, savedAt: cloud.savedAt, trace: cloud.trace } : null;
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
        const r = store.save(view.getAnswers(), { submittedAt: view.ctx.state.submittedAt, trace: view.getTrace() });
        if (r.ok) { st.local = res.cloud ? '' : `임시 저장됨 ${clock(r.at)}`; st.localWarn = false; if (!res.cloud) st.kind = 'ok'; }
        else if (r.reason === 'full') { st.local = '저장 공간이 모자라요. 사진을 줄이거나 지워 주세요.'; st.localWarn = true; st.kind = 'warn'; }
        else { st.local = '이 브라우저에서는 임시 저장이 안 돼요. 닫지 마세요.'; st.localWarn = true; st.kind = 'warn'; }
        paintStatus();
    };

    // ---- 클라우드 저장(바뀐 것이 있을 때만 2분마다, 마감 5분 전부터 30초마다 — cloud/session.js cloudDelay) ----
    let cTimer = 0, cDirty = false, cBusy = false, cFail = 0;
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
            st.cloud = `☁ 선생님께 전달됨 ${clock(r.at)}`; st.kind = 'ok';
        } catch (e) {
            cDirty = true; cFail++;
            st.kind = 'warn';
            st.cloud = e && e.kind === 'closed' ? '☁ 평가가 마감돼 전달하지 못했어요' : `⚠ 아직 전달되지 않았어요(${e && e.message ? e.message : '인터넷을 확인해 주세요'}) · 이 기기에는 저장됨`;
            if (!(e && (e.kind === 'toobig' || e.kind === 'denied'))) schedule(CLOUD_RETRY[Math.min(cFail - 1, CLOUD_RETRY.length - 1)]);
        } finally {
            cBusy = false;
            if (cDirty && cFail === 0) schedule(cloudDelay(Date.now(), res.closesAt));
        }
        paintStatus();
    }
    const markCloud = () => { cDirty = true; schedule(cloudDelay(Date.now(), res.closesAt)); };

    view = mountSheet(app, sheet, {
        answers: draft && draft.answers,
        trace: draft && draft.trace,
        submittedAt: draft && draft.submittedAt,
        meta: res.meta,
        askAI: res.askAI,
        checkAI: res.checkAI,
        aiLimit: res.aiLimit,
        submit: res.submit,
        onChange: () => {
            dirty = true;
            if (!res.cloud) view.setSaveStatus('저장 중…', '');
            markCloud();
            clearTimeout(timer);
            timer = setTimeout(flush, SAVE_DELAY);
        },
        // [다음]·[이전]을 누르면 기다리지 않고 바로 저장(이 기기 + 선생님께 전달) — 선생님 12-16 "다음으로 넘어갈 때 저장"
        onStep: () => { flush(); if (cDirty) { clearTimeout(cTimer); cTimer = 0; syncCloud(); } },
        onSubmitted: () => { dirty = true; flush(); st.cloud = `☁ 제출 완료 ${clock(Date.now())}`; st.kind = 'ok'; cDirty = false; paintStatus(); },
    });
    if (res.cloud) {
        if (draft) st.cloud = `☁ 이어서 쓰는 중 · ${clock(draft.savedAt || Date.now())}에 저장한 글`;
        else st.cloud = '☁ 쓴 글은 2분마다 선생님께 전달돼요(제출하면 바로)';
        st.kind = 'ok';
        paintStatus();
        if (useLocal && local && (!hasCloud || local.savedAt > cloud.savedAt)) markCloud(); // 이 기기에만 있던 글을 올림
    } else if (draft) {
        view.setSaveStatus(`이어서 쓰는 중 · ${clock(draft.savedAt)}에 저장한 글을 불러왔어요`, 'ok');
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { flush(); if (cDirty) { clearTimeout(cTimer); cTimer = 0; syncCloud(); } }
    });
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
showCode();
