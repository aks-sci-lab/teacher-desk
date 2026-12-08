// AI 채팅창에서 앱 기능 실행하기 (0.6.38): 서버가 알아듣고 미리 채운 카드(plan)를 고칠 수 있게 보여 주고,
// 선생님이 단추를 눌러야 원래 화면과 같은 API 로 실행. 실행한 것은 [되돌리기]로 바로 취소할 수 있게.
// - 쿨메신저 쪽지·답장: 받는 사람(조직도에서 찾음)·제목·내용을 보고 [📨 보내기]를 눌러야 나감 (한 카드로 한 번만)
// - 파일 정리: [미리보기] → 옮길 목록 → [옮기기] → [되돌리기]
// - 결석계: [저장] 또는 양식으로 열기 / 조퇴·외출증: 학부모 확인·사유가 필요해 발급 양식을 채워서 엶
import { api } from './api.js';
import { el, clear, download } from './ui.js';
import { showView, emit } from './shell.js';
import { openEventForm } from './views/calendar.js';
import { openForm as openPassForm } from './views/passes.js';
import { openAbsenceForm, openAbsence } from './views/absence.js';
import { openDocuments } from './views/documents.js';
import { openFiles } from './views/files.js';
import { rulesPanel } from './views/tidyrules-ui.js';

const TYPES = ['질병', '출석인정', '기타', '미인정'];
const REASON = { 질병: '질병(병결)', 출석인정: '출석인정', 기타: '기타', 미인정: '미인정' };
// F2 정할 것 ②(12-08): 종류·연월·주제로 나누기는 숨김 — AI 분류 하나만 (서버 코드는 남김)
const MODES = { ai: '🤖 AI 분류 (정한 폴더 안에서만)' };
const KIND = { early: '조퇴', out: '외출' };

const field = (label, input) => el('label.dock-field', el('span', label), input);
const input = (value, attrs = {}) => el('input', { type: 'text', value: value ?? '', ...attrs });
const day = iso => {
    if (!iso) return '';
    const d = new Date(`${iso}T00:00:00`);
    return `${d.getMonth() + 1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]})`;
};

// ctx: { done(text) — 실행 결과를 대화 기록에 남김, scroll() }
export function actionCard(plan, ctx) {
    const make = { event: eventCard, todo: todoCard, cool: coolCard, absence: absenceCard, pass: passCard,
        fileorg: fileorgCard, doc: docCard, tidyrules: tidyrulesCard }[plan.kind];
    return make ? make(plan, ctx) : null;
}

function card(title, ...body) {
    const status = el('div.dock-card-status', { role: 'status' });
    const node = el('div.dock-card', el('div.dock-card-title', title), ...body, status);
    return { node, status };
}

function warnList(plan) {
    return plan.warn && plan.warn.length ? el('ul.dock-card-warn', plan.warn.map(w => el('li', `⚠ ${w}`))) : null;
}

// 단추 하나를 누르는 동안 막고, 오류는 카드 안에 보여 줌
function runner(status, ctx) {
    return (btn, fn) => async () => {
        btn.disabled = true;
        status.classList.remove('err');
        status.textContent = '처리 중…';
        try {
            const keep = await fn();
            if (keep === 'enable') btn.disabled = false;
        } catch (e) {
            status.classList.add('err');
            status.textContent = e.message || String(e);
            btn.disabled = false;
        }
        ctx.scroll();
    };
}

function done(status, ctx, text, ...extra) {
    status.classList.remove('err');
    clear(status, el('div', text), extra.length ? el('div.dock-card-btns', ...extra) : null);
    ctx.done(text);
}

function undoButton(label, fn, status, ctx) {
    const b = el('button.btn.small', { type: 'button' }, label);
    b.onclick = runner(status, ctx)(b, async () => {
        await fn();
        b.remove();
        status.prepend(el('div', '↩ 되돌렸습니다.'));
        ctx.done('↩ 되돌렸습니다.');
    });
    return b;
}

// ---------------------------------------------------------------- 📅 일정·마감
function eventCard(plan, ctx) {
    const date = el('input', { type: 'date', value: plan.date || '' });
    const end = el('input', { type: 'date', value: plan.end_date || '' });   // 리뷰 반영: '12/7~12/9' 같은 기간 일정
    const time = el('input', { type: 'time', value: plan.time || '' });
    const kind = el('select', el('option', { value: 'event', selected: plan.event_kind !== 'deadline' }, '일정'),
        el('option', { value: 'deadline', selected: plan.event_kind === 'deadline' }, '마감'));
    const text = input(plan.text, { maxLength: 300, placeholder: '예: 학년 협의회' });
    const go = el('button.btn.primary.small', { type: 'button' }, '달력에 등록');
    const more = el('button.btn.small', { type: 'button', onclick: () => openEventForm({ date: date.value, end_date: end.value, time: time.value,
        kind: kind.value, category: plan.category, text: text.value }) }, '일정 양식으로');
    const c = card('📅 달력에 일정 넣기', warnList(plan),
        el('div.dock-card-row', field('날짜', date), field('끝 날짜 (없어도 됨)', end), field('시각', time), field('종류', kind)),
        field('내용', text),
        el('div.dock-card-btns', go, more));
    go.onclick = runner(c.status, ctx)(go, async () => {
        if (!date.value) throw new Error('날짜를 골라 주세요.');
        if (!text.value.trim()) throw new Error('내용을 적어 주세요.');
        const body = { date: date.value, kind: kind.value, text: text.value.trim(),
            category: kind.value === 'deadline' ? '제출·마감' : (plan.category === '제출·마감' ? '참고' : plan.category || '참고') };
        if (time.value) body.time = time.value;
        if (end.value && end.value > date.value) body.end_date = end.value;
        const ev = await api.post('/api/events', body);
        emit('data-changed');
        go.remove();
        done(c.status, ctx, `✅ ${day(ev.date)}${ev.end_date ? `~${day(ev.end_date)}` : ''}${ev.time ? ' ' + ev.time : ''} ${ev.text} — ${ev.kind === 'deadline' ? '마감' : '일정'}으로 등록했습니다.`,
            undoButton('되돌리기', async () => { await api.del(`/api/events/${ev.id}`); emit('data-changed'); }, c.status, ctx),
            el('button.btn.small', { type: 'button', onclick: () => showView('calendar') }, '달력 열기'));
    });
    return c.node;
}

// ---------------------------------------------------------------- ✔ 할 일
function todoCard(plan, ctx) {
    const text = input(plan.text, { maxLength: 300 });
    const date = el('input', { type: 'date', value: plan.date || '' });
    const go = el('button.btn.primary.small', { type: 'button' }, '할 일에 추가');
    const c = card('✔ 할 일 넣기', warnList(plan), field('할 일', text), field('날짜 (없어도 됨)', date), el('div.dock-card-btns', go));
    go.onclick = runner(c.status, ctx)(go, async () => {
        if (!text.value.trim()) throw new Error('할 일 내용을 적어 주세요.');
        const t = await api.post('/api/todos', { text: text.value.trim(), date: date.value || null });
        emit('data-changed');   // 리뷰 반영: 열린 브리핑의 할 일 목록도 바로
        go.remove();
        done(c.status, ctx, `✅ 할 일에 넣었습니다: ${t.text}${t.date ? ` (${day(t.date)})` : ''}`,
            undoButton('되돌리기', async () => { await api.del(`/api/todos/${t.id}`); emit('data-changed'); }, c.status, ctx),
            el('button.btn.small', { type: 'button', onclick: () => showView('today') }, '브리핑 열기'));
    });
    return c.node;
}

// ---------------------------------------------------------------- 📨 쿨메신저 쪽지·답장
function coolCard(plan, ctx) {
    const to = input(plan.to, { maxLength: 30, placeholder: '조직도에 보이는 이름' });
    const title = input(plan.title, { maxLength: 100 });
    const body = el('textarea', { rows: 4, maxLength: 4000 }, plan.body || '');
    const people = el('div.dock-card-people');
    const find = el('button.btn.small', { type: 'button' }, '받는 사람 찾기');
    const polish = el('button.btn.small', { type: 'button', title: '업무자료 AI 로 정중한 쪽지 글로 다듬기 (학생 이름 가림)' }, 'AI로 다듬기');
    const send = el('button.btn.primary.small', { type: 'button', disabled: true }, '📨 보내기');
    const fix = el('div.dock-card-btns');   // 0.6.125 쿨메신저가 접근성 옵션 없이 켜졌을 때 [🔄 쿨메신저 다시 켜기]
    let token = null;
    const warns = warnList(plan);
    const c = card(plan.reply_to ? '↩ 쿨메신저 답장' : '📨 쿨메신저 쪽지', warns,
        el('div.dock-card-row', field('받는 사람', to), find), people, field('제목', title), field('내용', body),
        el('p.dock-card-hint', '[보내기]를 누르면 이 PC 의 쿨메신저 창이 잠깐 앞으로 나오며 보냅니다. 열려 있던 쪽지 창은 닫습니다.'),
        el('div.dock-card-btns', send, polish), fix);
    const run = runner(c.status, ctx);
    const offerRestart = () => {
        const again = el('button.btn.primary.small', { type: 'button', title: '쿨메신저를 끄고 접근성 옵션을 붙여 다시 켭니다 (1~2분, 쪽지 쓰기 창이 열려 있으면 하지 않음)' }, '🔄 쿨메신저 다시 켜기');
        again.onclick = run(again, async () => {
            c.status.textContent = '쿨메신저를 다시 켜는 중… (1~2분, 로그인까지 기다립니다)';
            const r = await api.post('/api/cool/restart', {});
            clear(fix);
            c.status.textContent = `${r.text} [📨 보내기]를 다시 눌러 주세요.`;
            return 'enable';
        });
        clear(fix, again);
    };
    const picked = () => people.querySelector('input:checked');
    const ready = () => { send.disabled = !(token && picked() && body.value.trim()); };
    body.addEventListener('input', ready);
    to.addEventListener('input', () => { token = null; clear(people); ready(); });
    find.onclick = run(find, async () => {
        if (!plan.cool_ready) throw new Error('쿨메신저 쪽지 보내기는 학교 PC(윈도우)에서만 됩니다.');
        if (!to.value.trim()) throw new Error('받는 사람 이름을 적어 주세요.');
        const r = await api.post('/api/cool/people', { name: to.value.trim() });
        token = r.token;
        clear(people, r.people.length
            ? r.people.map((p, i) => el('label.check', el('input', { type: 'radio', name: `cool-${r.token}`, value: i, checked: r.people.length === 1, onchange: ready }),
                el('span', `${p.name} · ${p.dept || '부서 없음'}`)))
            : el('p.small', `조직도에서 '${to.value.trim()}' 을(를) 찾지 못했습니다. 조직도에 보이는 이름 그대로 적어 주세요.`));
        c.status.textContent = r.people.length > 1 ? `같은 이름이 ${r.people.length}명입니다. 부서를 골라 주세요.` : '';
        // 2026-12-09 진짜 PC 점검: 이름을 찾은 뒤에도 '받는 사람을 알아듣지 못했습니다' 가 남아 있었음
        if (r.people.length) for (const li of warns?.querySelectorAll('li') || []) if (/받는 사람|내 이름/.test(li.textContent)) li.remove();
        if (warns && !warns.children.length) warns.remove();
        ready();
        return 'enable';
    });
    polish.onclick = run(polish, async () => {
        if (!body.value.trim()) throw new Error('다듬을 내용을 먼저 적어 주세요.');
        const r = await api.post('/api/ai/chat', { question: '아래 내용을 동료 교사에게 보내는 짧고 정중한 쿨메신저 쪽지 본문으로 다듬어 줘. '
            + '인사 한 줄과 본문만, 3~5줄, 사실(날짜·시각·숫자)은 바꾸지 말 것. 다듬은 본문만 답해.\n\n' + body.value.trim(), screen: '', view: '', history: [] });
        body.value = r.text.trim();
        c.status.textContent = 'AI 가 다듬었습니다. 내용을 확인해 주세요.';
        ready();
        return 'enable';
    });
    send.onclick = run(send, async () => {
        const p = picked();
        if (!token || !p) throw new Error('[받는 사람 찾기]를 눌러 받는 사람을 골라 주세요.');
        const who = p.parentElement.textContent;
        let r;
        try {
            r = await api.post('/api/cool/send', { token, person: Number(p.value), title: title.value, body: body.value });
        } catch (e) {
            if (e.status === 423) offerRestart();   // 보낸 것 없음, 같은 카드로 다시 보낼 수 있음
            throw e;
        }
        clear(fix);
        token = null;
        for (const x of [find, polish]) x.disabled = true;
        for (const x of [to, title, body]) x.disabled = true;
        done(c.status, ctx, `${r.text} (${who})`);
    });
    if (plan.cool_ready && plan.to) setTimeout(() => find.click(), 0);   // 이름을 알아들었으면 바로 찾아 둠 (읽기만)
    else if (!plan.cool_ready) c.status.textContent = '이 PC 에서는 쿨메신저 쪽지를 보낼 수 없습니다 (학교 PC 윈도우에서만).';
    return c.node;
}

// ---------------------------------------------------------------- 📝 결석계
function absenceCard(plan, ctx) {
    const number = el('input', { type: 'number', min: 0, max: 999, value: plan.student_number ?? '', style: 'width: 5em' });
    const name = input(plan.student_name, { maxLength: 20, style: 'width: 7em' });
    const type = el('select', TYPES.map(t => el('option', { value: t, selected: t === plan.absence_type }, t)));
    const reason = input(plan.reason || REASON[plan.absence_type] || '', { maxLength: 500 });
    const start = el('input', { type: 'date', value: plan.start_date });
    const end = el('input', { type: 'date', value: plan.end_date });
    type.addEventListener('change', () => { if (!reason.value.trim() || Object.values(REASON).includes(reason.value)) reason.value = REASON[type.value]; });
    const go = el('button.btn.primary.small', { type: 'button' }, '결석계 저장');
    const values = () => ({ student_number: number.value === '' ? null : Number(number.value), student_name: name.value.trim(),
        absence_type: type.value, reason: reason.value.trim(), start_date: start.value, end_date: end.value });
    const form = el('button.btn.small', { type: 'button', onclick: () => openAbsenceForm(values()) }, '양식으로 열기');
    const c = card('📝 결석계 쓰기', warnList(plan),
        el('div.dock-card-row', field('번호', number), field('이름', name), field('종류', type)),
        el('div.dock-card-row', field('시작', start), field('끝', end)), field('사유', reason),
        plan.days != null ? el('p.dock-card-hint', `수업일 ${plan.days}일 (주말·공휴일·휴업일 제외, 날짜를 바꾸면 저장할 때 다시 셈)`) : null,
        el('div.dock-card-btns', go, form));
    go.onclick = runner(c.status, ctx)(go, async () => {
        const v = values();
        if (!v.student_name) throw new Error('학생 이름을 적어 주세요.');
        if (!v.reason) throw new Error('결석 사유를 적어 주세요.');
        const a = await api.post('/api/absences', v);
        go.remove();
        done(c.status, ctx, `✅ 결석계 ${a.serial} 저장 (${v.student_number ?? ''}번 ${a.student_name}, ${day(a.start_date)}${a.end_date !== a.start_date ? `~${day(a.end_date)}` : ''}, ${a.dates ? a.dates.length : '?'}일)`,
            undoButton('되돌리기', () => api.del(`/api/absences/${a.id}`), c.status, ctx),
            el('button.btn.small', { type: 'button', onclick: () => openAbsence(a) }, '결석계 열기'));
    });
    return c.node;
}

// ---------------------------------------------------------------- 🎫 조퇴·외출증 (발급 양식을 채워서 엶)
function passCard(plan, ctx) {
    const word = KIND[plan.pass_kind] || '조퇴';
    const open = el('button.btn.primary.small', { type: 'button' }, `${word}증 양식 열기`);
    const c = card(`🎫 ${word}증 쓰기`, warnList(plan),
        el('p', `${plan.student_number ?? '?'}번 ${plan.student_name || ''} · ${day(plan.date)} ${plan.time_out || '(시각 미정)'}${plan.time_return ? `~${plan.time_return}` : ''}`),
        el('p.dock-card-hint', '증은 학부모 확인과 사유를 고른 뒤 발급해야 해서, 채워 둔 발급 양식을 엽니다. 양식에서 확인하고 [저장]을 누르세요.'),
        el('div.dock-card-btns', open));
    open.onclick = () => {
        const init = { kind: plan.pass_kind, date: plan.date };
        if (plan.student_name) Object.assign(init, { student_name: plan.student_name, student_number: plan.student_number });
        if (plan.time_out) init.time_out = plan.time_out;
        if (plan.time_return) init.time_return = plan.time_return;
        openPassForm(init);
        c.status.textContent = '발급 양식을 열었습니다.';
        ctx.done(`🎫 ${word}증 발급 양식을 열었습니다.`);
    };
    return c.node;
}

// ---------------------------------------------------------------- 🗂 파일 정리 (미리보기 → 옮기기 → 되돌리기)
function fileorgCard(plan, ctx) {
    const mode = el('select', Object.entries(MODES).map(([k, v]) => el('option', { value: k, selected: k === plan.mode }, v)));
    const look = el('button.btn.primary.small', { type: 'button' }, '미리보기');
    const list = el('div');
    if (plan.off) {   // F4: ⚙ 설정 › 📂 업무 폴더에서 자료 정리(또는 업무 폴더 쓰기)를 끈 PC
        const off = card('🗂 업무 폴더 파일 정리', warnList(plan),
            el('div.dock-card-btns', el('button.btn.primary.small', { type: 'button',
                onclick: async () => (await import('./views/settings.js')).openSettings('folder') }, '⚙ 설정 › 📂 업무 폴더 열기')));
        return off.node;
    }
    const c = card('🗂 업무 폴더 파일 정리', el('p.dock-card-hint', '🤖 AI 가 분류 폴더 목록 안에서 나눠 봅니다.'),
        el('p.dock-card-hint', '먼저 옮길 목록만 보여 드립니다. [옮기기]를 눌러야 옮기고, 옮긴 뒤에도 [되돌리기]로 되돌릴 수 있습니다. 지우거나 덮어쓰지 않습니다.'),
        el('div.dock-card-btns', look, el('button.btn.small', { type: 'button', onclick: () => openFiles({ tidy: true, tidySection: 'split' }) }, '🧹 정리 열기')), list);
    const run = runner(c.status, ctx);
    const show = p => {
        if (!p.count) { clear(list); c.status.textContent = '옮길 파일이 없습니다. 이미 정리되어 있어요.'; return; }
        const move = el('button.btn.primary.small', { type: 'button' }, `${p.count}개 옮기기`);
        clear(list, el('ul.dock-card-moves', p.moves.slice(0, 8).map(m => el('li', `${m.src} → ${m.dst}`))),
            p.count > 8 ? el('p.dock-card-hint', `… 외 ${p.count - 8}개 (전체는 파일 정리 화면에서)`) : null,
            el('div.dock-card-btns', move));
        c.status.textContent = `${p.mode_name}: ${p.count}개를 옮길 예정입니다.` + (p.unsure ? ` (AI 가 확실하지 않아 남겨 둔 것 ${p.unsure}개)` : '');
        move.onclick = run(move, async () => {
            c.status.textContent = '옮기는 중… (끝날 때까지 잠시 기다려 주세요)';
            const r = await api.post('/api/fileorg/apply', { id: p.id });
            look.disabled = true;
            move.remove();
            done(c.status, ctx, `✅ ${r.moved}개 옮겼습니다.` + (r.skipped_count ? ` 건너뜀 ${r.skipped_count}개.` : ''),
                r.record ? undoButton('되돌리기', () => api.post('/api/fileorg/undo', { id: r.record }), c.status, ctx) : null);
        });
    };
    look.onclick = run(look, async () => {
        c.status.textContent = '분류 중… (끝날 때까지 잠시 기다려 주세요)';
        if (mode.value !== 'ai') { show(await api.post('/api/fileorg/preview', { mode: mode.value })); return 'enable'; }
        await api.post('/api/fileorg/preview', { mode: 'ai' });   // 저장해 둔 폴더 목록으로 뒤에서
        for (let i = 0; i < 300; i++) {   // 최대 10분
            await new Promise(r => setTimeout(r, 2000));
            const s = await api.get('/api/fileorg');
            if (s.ai_job.running) { c.status.textContent = `AI 가 분류하는 중… ${s.ai_job.progress ? `${s.ai_job.progress.done}/${s.ai_job.progress.total}` : ''}`; continue; }
            if (s.ai_job.error) throw new Error(s.ai_job.error);
            if (s.plan) { show(s.plan); return 'enable'; }
            throw new Error('미리보기를 만들지 못했습니다. 파일 정리 화면에서 확인해 주세요.');
        }
        throw new Error('시간이 오래 걸려 기다리기를 멈췄습니다. 파일 정리 화면에서 확인해 주세요.');
    });
    return c.node;
}

// ---------------------------------------------------------------- 🧹 정리 규칙 키우기 (0.6.93)
function tidyrulesCard(plan, ctx) {
    const c = card('🧹 파일 정리 규칙 다듬기', el('p.small.muted', '의견을 보내면 AI 가 규칙을 고칠 제안을 하고, [이대로 적용] 을 눌러야 바뀝니다.'),
        rulesPanel({ compact: true, initial: plan.text }));
    return c.node;
}

// ---------------------------------------------------------------- 📄 문서 작성
function docCard(plan, ctx) {
    const task = input(plan.task, { maxLength: 300 });
    const boxes = plan.files.map((f, i) => el('label.check', el('input', { type: 'checkbox', value: f.path, checked: i < 3 }), el('span', { title: f.path }, f.name)));
    const go = el('button.btn.primary.small', { type: 'button', disabled: !plan.files.length }, '문서 만들기');
    const c = card('📄 문서 초안 만들기', warnList(plan), field('할 작업', task),
        boxes.length ? el('div.dock-card-files', el('span.small.muted', '참고할 업무 폴더 파일 (최대 8개)'), boxes) : null,
        el('div.dock-card-btns', go, el('button.btn.small', { type: 'button', onclick: () => openDocuments({ task: task.value }) }, '문서 작성 화면에서')));
    go.onclick = runner(c.status, ctx)(go, async () => {
        const files = boxes.map(b => b.querySelector('input')).filter(x => x.checked).map(x => x.value).slice(0, 8);
        if (!task.value.trim()) throw new Error('할 작업을 적어 주세요.');
        if (!files.length) throw new Error('참고할 파일을 하나 이상 체크해 주세요.');
        const before = (await api.get('/api/folderdoc')).job?.started;   // 예전에 만든 결과와 헷갈리지 않게
        await api.post('/api/folderdoc/draft', { task: task.value.trim(), files });
        for (let i = 0; i < 300; i++) {   // 최대 10분
            await new Promise(r => setTimeout(r, 2000));
            const s = await api.get('/api/folderdoc');
            const j = s.job || {};
            if (j.running || j.started === before) { c.status.textContent = '문서를 만드는 중… (AI 가 쓰는 중, 1~3분)'; continue; }
            if (j.error && j.failed === 'draft') throw new Error(j.error);
            const r = j.result;
            if (r && r.kind === 'draft' && r.file) {
                // 실제 업무 점검(12-09): 받기만 있어 고치려면 내려받아 따로 열어야 했음 → 한글 문서면 편집기로 바로
                const isHwp = /\.hwpx?$/i.test(r.file);
                const edit = isHwp ? el('button.btn.primary.small', { type: 'button',
                    onclick: async () => (await import('./views/hwpedit.js')).openHwpEditor({ output: r.file }) }, '✎ 편집기로 열기') : null;
                const get = el(isHwp ? 'button.btn.small' : 'button.btn.primary.small', { type: 'button', onclick: async () => {
                    const res = await api.get(`/api/folderdoc/output?name=${encodeURIComponent(r.file)}`);
                    download(await res.blob(), r.file);
                } }, '💾 받기');
                done(c.status, ctx, `✅ 문서를 만들었습니다: ${r.file} (날짜·숫자·이름은 원본과 꼭 맞춰 보세요)`, edit, get);
                return;
            }
            throw new Error('문서를 만들지 못했습니다. 문서 작성 화면에서 확인해 주세요.');
        }
        throw new Error('시간이 오래 걸려 기다리기를 멈췄습니다. 문서 작성 화면에서 확인해 주세요.');
    });
    return c.node;
}
