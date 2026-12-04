import { h } from './dom.js';
import { normalizeSheet } from './sheet.js';
import { createStore } from './store.js';
import { openEval } from './loader.js';
import { mountSheet } from './render.js';

const app = document.getElementById('app');
// 주소 # 뒤가 평가 이름: #demo = 미리보기(가짜 평가). 실제 평가 주소는 D2 에서 정한다.
const evalId = decodeURIComponent((location.hash || '').replace(/^#/, '').split('&')[0]).trim();
const SAVE_DELAY = 600;

function showCode(message) {
    document.title = '수행평가';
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
    app.append(h('main', { class: 'gate' },
        evalId.startsWith('demo') ? h('span', { class: 'badge' }, '미리보기') : null,
        h('h1', null, '수행평가'),
        h('p', { class: 'gate-sub' }, evalId.startsWith('demo') ? '미리보기예요. 코드는 아무거나(4자 이상) 써도 돼요.' : '선생님이 나눠 준 인증코드를 써서 들어가세요.'),
        form,
        h('p', { class: 'gate-rec' }, '쓰는 동안 AI 에게 한 질문, 붙여넣기를 시도한 횟수, 다른 화면으로 나간 횟수가 선생님께 기록돼요. 선생님이 확인할 때 참고하는 기록이에요.')));
    input.focus();
}

async function enter(code) {
    const res = await openEval(evalId, code);
    const sheet = normalizeSheet(res.sheet);
    const store = createStore(evalId, code);
    const draft = store.load();
    document.title = sheet.title;
    let view = null, timer = 0, dirty = false;
    const clock = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    const flush = () => {
        if (!dirty || !view) return;
        dirty = false;
        clearTimeout(timer);
        const r = store.save(view.getAnswers(), { submittedAt: view.ctx.state.submittedAt, trace: view.getTrace() });
        if (r.ok) view.setSaveStatus(`임시 저장됨 ${clock(r.at)}`, 'ok');
        else if (r.reason === 'full') view.setSaveStatus('저장 공간이 모자라요. 사진을 줄이거나 지워 주세요.', 'warn');
        else view.setSaveStatus('이 브라우저에서는 임시 저장이 안 돼요. 닫지 마세요.', 'warn');
    };
    view = mountSheet(app, sheet, {
        answers: draft && draft.answers,
        trace: draft && draft.trace,
        submittedAt: draft && draft.submittedAt,
        meta: res.meta,
        askAI: res.askAI,
        submit: res.submit,
        onChange: () => {
            dirty = true;
            view.setSaveStatus('저장 중…', '');
            clearTimeout(timer);
            timer = setTimeout(flush, SAVE_DELAY);
        },
        onSubmitted: () => { dirty = true; flush(); },
    });
    if (draft) view.setSaveStatus(`이어서 쓰는 중 · ${clock(draft.savedAt)}에 저장한 글을 불러왔어요`, 'ok');
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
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
