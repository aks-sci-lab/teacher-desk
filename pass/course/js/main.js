// 수강신청 학생 페이지(교육과정 C2-2). 주소: …/course/#p=프로젝트&k=공개키&e=신청&c=코드(선생님이 나눠 준 쪽지·QR)
// 화면에 학생 이름은 없다(클라우드에 이름이 없음). 학년·반·번호와 고른 과목만.
import { h, clear } from '../../eval/js/dom.js';
import { parseHash, hashWithoutCode, normCode, check, toggle, lockReason, sameSel, fmtTime, courseInfo, totals, twinOf } from './pick.js';
import { applicationState, issueText, semesterText } from './checks.js';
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
    const why = lockReason(meta, seat, course.now());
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
    const checkBox = h('section', { class: 'chk', 'aria-label': '이수 점검' });
    const sumLine = h('p', { class: 'c-sum' });
    const application = { courses: (meta.courses || {})[seat.grade] || [], groups: (meta.groups || []).filter((g) => String(g.grade) === String(seat.grade)), student: { grade: Number(seat.grade) - 1 } };
    function renderChecks() {
        const r = applicationState(application, sel);
        clear(checkBox);
        checkBox.hidden = !r;
        if (!r) return;
        checkBox.append(h('h2', { class: 'chk-h' }, '이수 점검 ', h('small', null, '내기 전에 확인')));
        if (r.semesters.length) {
            checkBox.append(h('ul', { class: 'chk-sem' }, r.semesters.map((row) => h('li', { 'data-state': row.diff === 0 ? 'ok' : row.diff < 0 ? 'short' : 'over' },
                h('b', null, row.label), ' ', semesterText(row).replace(/^\S+\s/, '')))));
        }
        const issues = [...r.violations, ...r.unknowns];
        checkBox.append(issues.length
            ? h('ul', { class: 'chk-issues' }, issues.map((i) => h('li', { class: i.status === 'violation' ? 'bad' : 'unk' }, issueText(i, { student: true }))))
            : h('p', { class: 'chk-ok' }, '위계(선이수) 점검: 이상 없음'));
        if (r.violations.length) checkBox.append(h('p', { class: 'chk-note' }, '위계(선이수) 경고는 확인용이에요. 그대로 낼 수 있으니 담당 선생님과 상의하세요.'));
        if (r.cumulative) {
            checkBox.append(h('p', { class: 'chk-note' }, `3년 누계(앞·뒤 학년은 편제표 기준) ${r.cumulative.earned}/${r.cumulative.target}학점 · 창의적 체험활동 ${r.cumulative.creative}학점 포함 총 ${r.cumulative.earned + r.cumulative.creative}/${r.cumulative.total}`));
        }
        if (r.families.length) {
            const short = r.families.filter((f) => !f.ok).length;
            const det = h('details', { class: 'chk-fam' }, h('summary', null, `교과(군) 필수 이수 학점 ${short ? `· 부족 ${short}개` : '· 모두 충족'}`),
                h('ul', null, r.families.map((f) => h('li', { 'data-state': f.status }, `${f.family} ${f.earned}/${f.required} · ${f.status === 'ok' ? '충족' : f.status === 'pending' ? '다른 학년 선택에 따라 충족 가능' : '부족'}`))));
            if (short) det.open = true;
            checkBox.append(det);
        }
    }
    function render() {
        const st = check(meta, seat.grade, sel);
        clear(groupsBox);
        for (const b of st.blocks) {
            const chips = b.courses.map((c) => {
                const on = sel.includes(c);
                const k = keep.has(c);
                const info = courseInfo(meta, seat.grade, c);
                const twin = twinOf(sel, c);
                const text = `${k ? '🔒 ' : ''}${info.label || c}`;
                return h('button', { type: 'button', class: `chip${on ? ' on' : ''}${k ? ' keep' : ''}`, 'aria-pressed': on ? 'true' : 'false',
                    disabled: !!why || (k && on) || !!twin, title: k ? '지난 신청에서 정해진 과목' : twin ? `같은 과목은 한 학기만 — ${twin}을(를) 골랐어요` : null,
                    onClick: () => { const r = toggle(meta, seat, sel, c); sel = r.sel; setMsg(r.msg, r.msg ? 'bad' : ''); render(); } },
                text, info.credit ? h('small', { class: 'chip-cr' }, `${info.credit}학점`) : null, twin ? h('small', { class: 'chip-note' }, '같은 과목은 한 학기만') : null);
            });
            groupsBox.append(h('section', { class: 'grp' },
                h('div', { class: 'grp-h' }, h('span', { class: 'grp-n' }, b.name), b.sem ? h('span', { class: 'grp-sem' }, b.sem) : null,
                    h('span', { class: `grp-cnt${b.ok && b.need !== null ? ' ok' : ''}` }, b.need === null ? `${b.have}개 고름` : `${b.have} / ${b.need}`)),
                h('div', { class: 'chips' }, chips)));
        }
        const t = totals(meta, seat.grade, sel);
        sumLine.textContent = `선택 ${t.count}개${t.credits ? ` · ${t.credits}학점 · 국·영·수 ${t.corePercent}%` : ''}`;
        renderChecks();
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
        h('header', { class: 'c-head' }, h('span', { class: 'who' }, `${Number(seat.grade) - 1}학년 ${seat.classroom}반 ${seat.number}번 · ${seat.grade}학년 과목 신청`), endBtn),
        h('h1', { class: 'c-title' }, meta.title || '수강신청'),
        h('p', { class: 'c-meta' }, `${meta.round > 1 ? `${meta.round}차 신청 · ` : ''}마감 ${fmtTime(meta.closesAt)}`),
        note, keep.size && !why ? h('p', { class: 'c-note' }, '🔒 표시 과목은 지난 신청에서 정해져 그대로예요. 나머지만 다시 골라 주세요.') : null,
        groupsBox, checkBox,
        h('div', { class: 'c-bar' }, h('div', { class: 'c-bar-in' }, h('div', { class: 'c-bar-t' }, sumLine, msg), send))].filter(Boolean));   // DOM append 는 null 을 글자로 넣으므로 뺌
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
