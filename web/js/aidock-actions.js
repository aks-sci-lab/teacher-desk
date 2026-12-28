// AI 채팅창에서 앱 기능 실행하기 (0.6.38): 서버가 알아듣고 미리 채운 카드(plan)를 고칠 수 있게 보여 주고,
// 원래 화면과 같은 API 로 실행. 실행한 것은 [되돌리기]로 바로 취소할 수 있게.
// - 일정·할 일: 날짜와 내용이 분명하면 바로 넣고 [되돌리기]·[고치기], 하나라도 애매하면 카드로 먼저 (2026-12-25 업무 흐름 규칙 9)
// - 쿨메신저 쪽지·답장: 💬 메신저의 쓰기 칸을 채워 열기만. 받는 분을 보고 [보내기]는 선생님이 거기서 (규칙 8)
// - 파일 정리: [미리보기] → 옮길 목록 → [옮기기] → [되돌리기]
// - 결석계·조퇴·외출증: 공식 기록이라 채운 '증 쓰기' 칸을 열고 선생님이 [저장] (12-09 흐름 검토 공통 규칙 9)
import { api } from './api.js';
import { el, clear, toast } from './ui.js';
import { showView, emit, findTab } from './shell.js';
import { eventUrl, eventFrom, todoUrl } from './rowref.js';
import { openEventForm } from './views/calendar.js';
import { openForm as openPassForm } from './views/passes.js';
import { openAbsenceForm } from './views/absence.js';
import { openFiles } from './lazyviews.js';   // 업무 폴더 화면은 처음 열 때 받음 (12-11)
import { rulesPanel } from './views/tidyrules-ui.js';
import { settingsBtn } from './gosettings.js';
import { folderOn } from './store.js';
import { sync } from './views/msgdraft.js';
import { agentCard } from './aidock-agent.js';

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

// ctx: { done(text) — 실행 결과를 대화 기록에 남김, scroll(), hold — 누르기 전에는 아무것도 열지 않음(여러 장일 때) }
export function actionCard(plan, ctx) {
    const make = { event: eventCard, todo: todoCard, cool: coolCard, absence: absenceCard, pass: passCard,
        fileorg: fileorgCard, doc: docCard, tidyrules: tidyrulesCard, agent: (p, c) => agentCard(p, c, actionCard) }[plan.kind];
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
        clear(status, el('div', '↩ 되돌렸습니다.'));   // '처리 중…' 이 남지 않게
        ctx.done('↩ 되돌렸습니다.');
    });
    return b;
}

// ---------------------------------------------------------------- 📅 일정·마감 · ✔ 할 일
// [되돌리기]: 넣을 때의 날짜·내용과 같은 일정(할 일은 만든 때)만 지움
async function takeBack(path, row) {
    if (!row.ids) return api.del(path === '/api/todos' ? todoUrl(row) : eventUrl(row));
    let kept = 0;   // 되풀이로 넣은 날들: 그 사이 바뀐 날만 두고 나머지는 지움
    for (const [i, id] of row.ids.entries()) {
        await api.del(eventUrl({ id, date: row.dates[i], text: row.text })).catch(e => { if (e.status !== 409) throw e; kept++; });
    }
    if (kept) toast(`그 사이 바뀐 ${kept}개는 그대로 두었어요`, 'info');
}

// clear: 분명한 말이면 묻지 않고 바로 넣고 결과만 보여 줌([고치기]를 누르면 칸이 나옴). 못 넣으면 칸이 그대로 보임
function saveCard(title, plan, ctx, { fields, values, path, said, view, viewLabel, more = null, clear: sure }) {
    const go = el('button.btn.primary.small', { type: 'button' }, '넣기');
    const form = el('div.dock-card-form', warnList(plan), ...fields, el('div.dock-card-btns', go, more));
    const c = card(title, form);
    let row = null, settled = false;
    const showForm = label => { form.hidden = false; go.disabled = false; go.textContent = label; if (more) more.hidden = !!row; };
    const save = runner(c.status, ctx)(go, async () => {
        const body = values();
        const fixed = !!row;
        const got = row ? await (path === '/api/todos' ? api.patch(todoUrl(row), body) : api.patch(`${path}/${row.id}`, { ...body, from: eventFrom(row) })) : await api.post(path, body);
        if (got.already) {   // 같은 일정이 이미 있음: 넣지 않았으니 되돌리기도 없음
            form.hidden = true;
            done(c.status, ctx, `📅 이미 달력에 있어요: ${said(got)}`, el('button.btn.small', { type: 'button', onclick: () => showView(view) }, viewLabel));
            settled = true;
            return;
        }
        row = got;
        emit('data-changed');   // 열린 브리핑·달력도 바로
        form.hidden = true;
        const fix = el('button.btn.small', { type: 'button', onclick: () => { clear(c.status); showForm('고친 대로 저장'); ctx.scroll(); } }, '고치기');
        done(c.status, ctx, `✅ ${said(row)}${fixed ? '을 고쳤습니다.' : '에 넣었습니다.'}`,
            undoButton('되돌리기', async () => { await takeBack(path, row); row = null; emit('data-changed'); showForm('넣기'); }, c.status, ctx), row.ids ? null : fix,
            el('button.btn.small', { type: 'button', onclick: () => showView(view) }, viewLabel));
    });
    go.onclick = save;
    if (sure) {
        form.hidden = true;
        save().then(() => { if (!row && !settled) showForm('넣기'); });
    }
    return c.node;
}
const isSure = plan => !plan.warn?.length && !plan.repeat && !!plan.date && !!plan.text?.trim();

function eventCard(plan, ctx) {
    const date = el('input', { type: 'date', value: plan.date || '' });
    const end = el('input', { type: 'date', value: plan.end_date || '' });   // 리뷰 반영: '12/7~12/9' 같은 기간 일정
    const time = el('input', { type: 'time', value: plan.time || '' });
    const kind = el('select', el('option', { value: 'event', selected: plan.event_kind !== 'deadline' }, '일정'),
        el('option', { value: 'deadline', selected: plan.event_kind === 'deadline' }, '마감'));
    const text = input(plan.text, { maxLength: 300, placeholder: '예: 학년 협의회' });
    const until = plan.repeat ? el('input', { type: 'date', value: plan.repeat.until || '' }) : null;   // '매주 월요일 …'
    return saveCard('📅 일정 넣기', plan, ctx, {
        clear: isSure(plan), path: '/api/events', view: 'calendar', viewLabel: '달력 열기',
        fields: [el('div.dock-card-row', field('날짜', date), field('끝 날짜 (없어도 됨)', end), field('시각', time), field('종류', kind)),
            until && el('div.dock-card-row', field(`${plan.repeat.name} · 언제까지 되풀이`, until)), field('내용', text)],
        more: el('button.btn.small', { type: 'button', onclick: () => openEventForm({ date: date.value, end_date: end.value, time: time.value,
            kind: kind.value, category: plan.category, text: text.value }) }, '일정 양식으로'),
        values() {
            if (!date.value) throw new Error('날짜를 골라 주세요.');
            if (!text.value.trim()) throw new Error('내용을 적어 주세요.');
            if (until?.value && end.value > date.value) throw new Error('되풀이할 때는 끝 날짜를 비워 주세요.');
            return { same_ok: false, ...(until?.value ? { repeat: { days: plan.repeat.days, until: until.value } } : {}), date: date.value, end_date: end.value > date.value ? end.value : null, time: time.value || null, kind: kind.value, text: text.value.trim(),
                category: kind.value === 'deadline' ? '제출·마감' : (plan.category === '제출·마감' ? '참고' : plan.category || '참고') };
        },
        said: ev => `${day(ev.date)}${ev.end_date ? `~${day(ev.end_date)}` : ''}${ev.time ? ' ' + ev.time : ''} ${ev.text} — ${ev.ids ? `${ev.ids.length}번(${day(ev.last)}까지${ev.skipped ? `, 쉬는 날 ${ev.skipped}번 뺌` : ''}) ` : ''}${ev.kind === 'deadline' ? '마감' : '일정'}`,
    });
}

function todoCard(plan, ctx) {
    const text = input(plan.text, { maxLength: 300 });
    const date = el('input', { type: 'date', value: plan.date || '' });
    const time = el('input', { type: 'time', value: plan.time || '' });
    return saveCard('✔ 할 일 넣기', plan, ctx, {
        clear: isSure(plan), path: '/api/todos', view: 'today', viewLabel: '브리핑 열기',
        fields: [field('할 일', text), el('div.dock-card-row', field('날짜 (없어도 됨)', date), field('시각', time))],
        values() {
            if (!text.value.trim()) throw new Error('할 일 내용을 적어 주세요.');
            return { text: text.value.trim(), date: date.value || null, time: time.value || null };
        },
        said: t => `${t.date ? `${day(t.date)}${t.time ? ' ' + t.time : ''} ` : ''}${t.text} — 할 일`,
    });
}

// ---------------------------------------------------------------- ✉ 쿨메신저 쪽지·답장 (쓰기 칸을 채워 열기만)
function coolCard(plan, ctx) {
    const again = el('button.btn.small', { type: 'button' }, ctx.hold ? '쓰기 칸에 채우기' : '쓰기 칸 보기');
    const polish = el('button.btn.small', { type: 'button', hidden: !!ctx.hold, title: '업무자료 AI 로 정중한 쪽지 글로 다듬기 (학생 이름 가림)' }, 'AI로 다듬기');
    const c = card(plan.reply_to ? '↩ 쿨메신저 답장' : '✉ 쿨메신저 쪽지', ctx.hold ? [warnList(plan), el('p', `받는 분: ${plan.to || '(비어 있음)'}${plan.group ? ' 선생님 모두' : ''}`), el('div.dock-card-memo', plan.body)] : null,
        el('div.dock-card-btns', again, polish));
    const run = runner(c.status, ctx);
    let memo = null;
    const fill = async () => {
        memo = await (await import('./views/messenger.js')).fillMemo(plan);
        again.textContent = '쓰기 칸 보기';
        polish.hidden = false;
        c.status.textContent = '쓰기 칸에 채워 두었어요. 받는 분과 내용을 보고 [보내기]를 눌러 주세요.';
        ctx.done(`✉ ${plan.reply_to ? '답장을' : '쪽지를'} 쓰기 칸에 채워 두었습니다. 보내기는 선생님이 누릅니다.`);
        return 'enable';
    };
    again.onclick = run(again, async () => {
        if (!memo) return fill();
        await memo.open();
        c.status.textContent = '';
        return 'enable';
    });
    polish.onclick = run(polish, async () => {
        const before = memo?.draft.body;
        if (!before?.trim()) throw new Error('다듬을 내용이 없어요. 쓰기 칸에 먼저 적어 주세요.');
        const r = await api.post('/api/ai/chat', { question: '아래 내용을 동료 교사에게 보내는 짧고 정중한 쿨메신저 쪽지 본문으로 다듬어 줘. '
            + '인사 한 줄과 본문만, 3~5줄, 사실(날짜·시각·숫자)은 바꾸지 말 것. 다듬은 본문만 답해.\n\n' + before.trim(), screen: '', view: '', history: [] });
        if (r.cut) throw new Error('글이 길어 끝까지 다듬지 못했어요. 나눠서 다듬어 주세요.');
        if (memo.draft.body !== before) throw new Error('다듬는 사이 쓰기 칸이 바뀌어 넣지 않았어요. 다시 눌러 주세요.');
        memo.draft.body = r.text.trim();
        sync(memo.draft);
        c.status.textContent = 'AI 가 쓰기 칸의 글을 다듬었어요. 확인해 주세요.';
        return 'enable';
    });
    if (!ctx.hold) again.click();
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
    const values = () => ({ student_number: number.value === '' ? null : Number(number.value), student_name: name.value.trim(),
        absence_type: type.value, reason: reason.value.trim(), start_date: start.value, end_date: end.value });
    const form = el('button.btn.primary.small', { type: 'button' }, '결석계 양식 열기');
    const c = card('📝 결석계 쓰기', warnList(plan), whichStudent(plan, s => { number.value = s.number ?? ''; name.value = s.name; }),
        el('div.dock-card-row', field('번호', number), field('이름', name), field('종류', type)),
        el('div.dock-card-row', field('시작', start), field('끝', end)), field('사유', reason),
        plan.days != null ? el('p.dock-card-hint', `수업일 ${plan.days}일 (주말·공휴일·휴업일 제외, 날짜를 바꾸면 저장할 때 다시 셈)`) : null,
        el('p.dock-card-hint', '결석계는 공식 기록이라 채워 둔 양식을 엽니다. 양식에서 확인하고 [저장]을 누르세요.'),
        el('div.dock-card-btns', form));
    form.onclick = () => {
        openAbsenceForm(values());
        c.status.textContent = '결석계 양식을 열었습니다.';
        ctx.done('📝 결석계 양식을 열었습니다.');
    };
    return c.node;
}

// 같은 이름의 학생이 여럿이면 누구인지 고르는 단추들 (하나를 누르면 그 학생으로, 다시 바꿀 수 있음)
function whichStudent(plan, pick) {
    if (!plan.choices?.length) return null;
    const btns = plan.choices.map(s => el('button.btn.small', { type: 'button', 'aria-pressed': 'false', onclick: e => {
        for (const b of btns) { b.classList.toggle('primary', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }
        pick(s);
    } }, `${s.number ?? '?'}번 ${s.name}`));
    return el('div.dock-card-btns', { role: 'group', 'aria-label': '누구인지 고르기' }, btns);
}

// ---------------------------------------------------------------- 🎫 조퇴·외출증 (발급 양식을 채워서 엶)
function passCard(plan, ctx) {
    const word = KIND[plan.pass_kind] || '조퇴';
    const open = el('button.btn.primary.small', { type: 'button' }, `${word}증 양식 열기`);
    const line = el('p');
    const draw = () => { line.textContent = `${plan.student_number ?? '?'}번 ${plan.student_name || ''} · ${day(plan.date)} ${plan.time_out || '(시각 미정)'}${plan.time_return ? `~${plan.time_return}` : ''}`; };
    draw();
    const c = card(`🎫 ${word}증 쓰기`, warnList(plan), whichStudent(plan, s => { plan.student_number = s.number; plan.student_name = s.name; draw(); }), line,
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
    if (plan.off) {   // F4: ⚙ 설정에서 자료 정리(또는 업무 폴더 쓰기)를 끈 PC
        const off = card('🗂 업무 폴더 파일 정리', warnList(plan),
            el('div.dock-card-btns', settingsBtn(folderOn() ? 'tidy' : 'folder')));
        return off.node;
    }
    const c = card('🗂 업무 폴더 파일 정리', el('p.dock-card-hint', '🤖 AI 가 분류 폴더 목록 안에서 나눠 봅니다.'),
        el('p.dock-card-hint', '먼저 옮길 목록만 보여 드립니다. [옮기기]를 눌러야 옮기고, 옮긴 뒤에도 [되돌리기]로 되돌릴 수 있습니다. 지우거나 덮어쓰지 않습니다.'),
        el('div.dock-card-btns', look, el('button.btn.small', { type: 'button', onclick: () => openFiles({ tidy: true, tidySection: 'split' }) }, '🧹 정리')), list);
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
// 12-22: 누르면 바로 쓰고 문서 창으로 엶(docmake.js). 문서가 열려 있으면 '그 문서에 쓸지' 도 고름 —
// 말만으로는 새 문서인지 열린 문서인지 알 수 없어 카드에서 정함. 빈 새 문서면 그 자리에.
function docCard(plan, ctx) {
    const task = input(plan.task, { maxLength: 300 });
    const boxes = plan.files.map((f, i) => el('label.check', el('input', { type: 'checkbox', value: f.path, checked: i < 3 && !f.student }),
        el('span', { title: f.path }, f.name, f.student ? el('small.muted', f.student[1] ? ` · 학생 이름 있음: ${f.student[0]}` : ` · 학생 이름일 수 있음: ${f.student[0]}`) : null)));
    const open = ctx.openDoc?.();
    const blank = !!open?.isEmpty?.();
    const go = el('button.btn.primary.small', { type: 'button' }, '새 문서로 만들기');
    const here = open?.applyPlan && !blank ? el('button.btn.small', { type: 'button', title: `지금 열린 '${open.docName}' 의 알맞은 자리에 쓸 글을 골라 미리 보여 줘요` }, '열린 문서에 쓰기') : null;
    const c = card('📄 문서 만들기', boxes.length || plan.nofile ? warnList(plan) : null, field('무엇을 쓸까요', task),
        boxes.length ? el('div.dock-card-files', el('span.small.muted', '참고할 업무 폴더 파일'), boxes)
            : plan.nofile ? null : el('p.small.muted', '참고할 업무 폴더 파일을 찾지 못했어요. 자료가 있으면 이 채팅창에 끌어 놓고 누르세요.'),
        plan.files.some(f => f.student) ? el('p.small.muted', "학생 이름이 나오는 파일은 체크를 꺼 뒀어요. 켜면 이름은 가리지만 내용은 AI 로 가요.") : null,
        plan.files.some(f => f.student && !f.student[1]) ? el('p.small.muted', "'일 수 있음'은 낱말인지 이름인지 헷갈린 것이라, 켜면 이름이 안 가려질 수 있어요.") : null,
        plan.left ? el('p.small.muted', `학생 정보가 있을 수 있는 파일 ${plan.left}개는 뺐어요. 꼭 필요하면 이 채팅창에 끌어 놓으세요.`) : null,
        el('div.dock-card-btns', go, here));
    const ticked = () => plan.files.filter((f, i) => boxes[i].querySelector('input').checked).map(f => ({ path: f.path, name: f.name })).slice(0, 8);
    const said = () => { const t = task.value.trim(); if (!t) throw new Error('무엇을 쓸지 적어 주세요.'); return t; };
    go.onclick = runner(c.status, ctx)(go, async () => {
        const { writeDoc } = await import('./docmake.js');
        const files = ticked().map(f => f.path);
        const made = await writeDoc({ ...plan.extra, task: said(), ...(boxes.length || !plan.nofile ? { files } : {}), quiet: true, label: `새 문서: ${said()}`,
            blankTab: blank ? findTab(open.tabId) : null });
        c.status.textContent = made ? `✅ ${made.file}` : '';
        return 'enable';
    });
    if (here) here.onclick = runner(c.status, ctx)(here, async () => {
        const { fillOpen } = await import('./docmake.js');
        c.status.textContent = '';
        await fillOpen(open.tabId, said(), plan.files.length ? ticked() : null);
        return 'enable';
    });
    return c.node;
}
