// 수강신청 학생 페이지(교육과정 C2-2). 주소: …/course/#p=프로젝트&k=공개키&e=신청&c=코드(선생님이 나눠 준 쪽지·QR)
// 화면에 학생 이름은 없다(클라우드에 이름이 없음). 학년·반·번호와 고른 과목만.
import { h, clear } from '../../eval/js/dom.js';
import { parseHash, hashWithoutCode, normCode, blocksFor, check, toggle, lockReason, sameSel, fmtTime } from './pick.js';
import { openCourse } from './course.js';

const app = document.getElementById('app');
app.classList.add('course');
const hash = parseHash(location.hash);
const course = hash.p && hash.k && hash.e ? openCourse(hash) : null;

function gate(message, prefill) {
    clear(app);
    document.title = '수강신청';
    if (!course) {
        app.append(h('main', { class: 'gate' }, h('h1', null, '수강신청'),
            h('p', { class: 'gate-sub' }, '선생님이 나눠 준 쪽지의 주소나 QR 로 들어와 주세요.')));
        return;
    }
    const input = h('input', { type: 'text', class: 'code-in', id: 'code', maxlength: 8, autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', 'aria-label': '코드', placeholder: '코드 8글자' });
    if (prefill) input.value = prefill;
    const err = h('p', { class: 'gate-err', role: 'alert' }, message || '');
    const btn = h('button', { type: 'submit', class: 'btn primary big' }, '들어가기');
    input.addEventListener('input', () => { input.value = normCode(input.value).slice(0, 8); });
    const form = h('form', { class: 'gate-form', autocomplete: 'off' }, h('label', { for: 'code', class: 'gate-label' }, '코드'), input, err, btn);
    form.addEventListener('submit', (e) => { e.preventDefault(); go(input.value, { err, btn }); });
    app.append(h('main', { class: 'gate' }, h('h1', null, '수강신청'),
        h('p', { class: 'gate-sub' }, '쪽지에 있는 코드 8글자를 써 주세요. 다른 사람에게 코드를 보여 주지 마세요.'), form));
    input.focus();
}

async function go(code, ui) {
    if (ui) { ui.err.textContent = ''; ui.btn.disabled = true; ui.btn.textContent = '확인하는 중…'; }
    try {
        const { meta, seat } = await course.enter(normCode(code));
        history.replaceState(null, '', location.pathname + location.search + hashWithoutCode(hash));   // 주소에서 코드를 지움
        show(meta, seat);
    } catch (e) {
        if (ui) { ui.err.textContent = e.message; ui.btn.disabled = false; ui.btn.textContent = '들어가기'; } else gate(e.message, normCode(code));
    }
}

function show(meta, seat) {
    clear(app);
    document.title = `수강신청 — ${meta.title || ''}`;
    let sel = [...(seat.sel || [])];
    let saved = [...(seat.sel || [])];
    let busy = false;
    const why = lockReason(meta, seat);
    const keep = new Set(seat.keep || []);
    const groupsBox = h('div');
    const msg = h('p', { class: 'c-bar-msg', role: 'status', 'aria-live': 'polite' });
    const send = h('button', { type: 'button', class: 'btn primary big' }, seat.submittedAt ? '바꾼 과목 내기' : '내기');
    const endBtn = h('button', { type: 'button', class: 'btn small ghost' }, '끝내기');
    let endArmed = null;
    endBtn.addEventListener('click', () => {
        if (!endArmed) {
            endBtn.textContent = '한 번 더 누르면 끝내요';
            endArmed = setTimeout(() => { endArmed = null; endBtn.textContent = '끝내기'; }, 4000);
            return;
        }
        course.leave();
        clear(app);
        app.append(h('main', { class: 'gate' }, h('h1', null, '끝냈어요'), h('p', { class: 'gate-sub' }, '이 기기에서 나왔어요. 낸 과목은 그대로 남아 있어요. 다시 보려면 쪽지의 QR 로 들어오세요.')));
    });
    const note = h('p', { class: 'c-note' });

    function setMsg(text, kind) { msg.textContent = text; msg.dataset.k = kind || ''; }
    function render() {
        const st = check(meta, seat.grade, sel);
        clear(groupsBox);
        for (const b of st.blocks) {
            const chips = b.courses.map((c) => {
                const on = sel.includes(c);
                const k = keep.has(c);
                return h('button', { type: 'button', class: `chip${on ? ' on' : ''}${k ? ' keep' : ''}`, 'aria-pressed': on ? 'true' : 'false', disabled: !!why || (k && on), title: k ? '지난 신청에서 정해진 과목' : null,
                    onClick: () => { const r = toggle(meta, seat, sel, c); sel = r.sel; setMsg(r.msg, r.msg ? 'bad' : ''); render(); } }, k ? `🔒 ${c}` : c);
            });
            groupsBox.append(h('section', { class: 'grp' },
                h('div', { class: 'grp-h' }, h('span', { class: 'grp-n' }, b.name), b.sem ? h('span', { class: 'grp-sem' }, b.sem) : null,
                    h('span', { class: `grp-cnt${b.ok && b.need !== null ? ' ok' : ''}` }, b.need === null ? `${b.have}개 고름` : `${b.have} / ${b.need}`)),
                h('div', { class: 'chips' }, chips)));
        }
        const changed = !sameSel(sel, saved);
        send.disabled = !!why || busy || !st.ok || (!changed && !!seat.submittedAt);
        if (!msg.textContent || msg.dataset.k !== 'bad') {
            if (why) setMsg('');
            else if (!st.ok) setMsg('그룹마다 고를 과목 수를 맞추면 낼 수 있어요.');
            else if (changed || !seat.submittedAt) setMsg('다 골랐어요. [내기]를 눌러 주세요.');
            else setMsg(`${fmtTime(seat.submittedAt)}에 냈어요. 마감 전에는 바꿀 수 있어요.`, 'ok');
        }
        note.className = `c-note${why ? ' warn' : seat.submittedAt && !changed ? ' ok' : ''}`;
        note.textContent = why || (seat.submittedAt ? `냈어요(${seat.n}번째). 마감 전까지 바꿀 수 있어요.` : '아직 내지 않았어요. 과목을 골라 [내기]를 눌러 주세요.');
    }
    send.addEventListener('click', async () => {
        busy = true; send.textContent = '내는 중…'; render();
        try {
            seat = await course.submit(sel);
            sel = [...seat.sel]; saved = [...seat.sel];
            setMsg('냈어요! 선생님께 전해졌어요.', 'ok');
        } catch (e) {
            setMsg(e.message, 'bad');
        }
        busy = false; send.textContent = seat.submittedAt ? '바꾼 과목 내기' : '내기'; render();
    });

    app.append(...[
        h('header', { class: 'c-head' }, h('span', { class: 'who' }, `${seat.grade}학년 ${seat.classroom}반 ${seat.number}번`), endBtn),
        h('h1', { class: 'c-title' }, meta.title || '수강신청'),
        h('p', { class: 'c-meta' }, `${meta.round > 1 ? `${meta.round}차 신청 · ` : ''}마감 ${fmtTime(meta.closesAt)}`),
        note, keep.size && !why ? h('p', { class: 'c-note' }, '🔒 표시 과목은 지난 신청에서 정해져 그대로예요. 나머지만 다시 골라 주세요.') : null,
        groupsBox,
        h('div', { class: 'c-bar' }, h('div', { class: 'c-bar-in' }, msg, send))].filter(Boolean));   // DOM append 는 null 을 글자로 넣으므로 뺌
    render();
}

if (!course) gate();
else {
    const first = hash.c || course.savedCode();
    if (first) {
        clear(app).append(h('main', { class: 'gate' }, h('h1', null, '수강신청'), h('p', { class: 'gate-sub' }, '들어가는 중…')));
        go(first);
    } else gate();
}
