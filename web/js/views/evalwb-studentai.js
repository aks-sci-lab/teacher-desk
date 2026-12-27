// 수행평가 작업대: [🤖 학생 AI 설정] 팝업 (D5, 0.6.155)
// 학생 AI 는 어떤 평가에서든 모듈 하나(pass/eval/js/studentai/)로 똑같이 움직이고, 평가마다 다른 것은 여기 값뿐:
//   질문 횟수(평가 전체) · 최소 질문 수 · 질문 글자 수 · 복사·붙여넣기 막기 · AI 칸마다 켬·끔.
// 답하는 규칙은 고정(desk/studentai.py BASE_RULES), AI 는 ⚙ 설정 → AI 하나. 기록은 '확인할 것' 표시일 뿐 감점 근거가 아니다.
import { el, modal } from '../ui.js';

export const AI_DEFAULTS = { n: 5, minAsk: 0, qMin: 0, qMax: 300, guard: true };   // pass/eval/js/studentai/rules.js 와 같음
const RULES_TEXT = [
    '질문이 묻는 만큼만 힌트를 줘요. 과제의 답이나 제출할 글은 대신 써 주지 않아요.',
    '모르면 모른다고 하고, 지어내지 않아요.',
    '쉬운 말로 짧게(5문장 안팎) 답해요.',
    '과제와 관계없거나 부적절한 질문에는 과제로 돌아오게 한 문장만 안내해요.',
    '학생 이름·연락처는 묻지도 쓰지도 않아요.',
];

export function aiBlocks(sheet) {
    const out = [];
    (sheet.pages || []).forEach(p => (p.acts || []).forEach(a => (a.items || []).forEach(it => { if (it.kind === 'ai') out.push({ it, act: a }); })));
    return out;
}

export function aiSettings(sheet) {
    const s = { ...AI_DEFAULTS, ...(sheet.ai || {}) };
    s.n = clamp(s.n, 1, 50, 5);
    s.minAsk = clamp(s.minAsk, 0, s.n, 0);
    s.qMax = clamp(s.qMax, 20, 2000, 300);
    s.qMin = Math.min(clamp(s.qMin, 0, 2000, 0), s.qMax);
    s.guard = s.guard !== false;
    return s;
}

function clamp(v, lo, hi, d) {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : d;
}

// 카드 목록 아래 한 줄 단추: '🤖 학생 AI 설정 · 질문 5번 · 300자'
export function aiChip(ctx) {
    const sheet = ctx.sheet();
    const blocks = aiBlocks(sheet);
    if (!blocks.length || sheet.mode === 'paper') return null;
    const s = aiSettings(sheet);
    const on = blocks.filter(b => !b.it.off).length;
    return el('button.btn.small.wb-aichip', { type: 'button', title: '모든 AI 칸에 똑같이 쓰는 값(질문 횟수·글자 수·복사 막기)과 칸 켬·끔',
        onclick: () => openStudentAi(ctx) },
    `🤖 학생 AI 설정 · 질문 ${s.n}번 · ${s.qMin ? `${s.qMin}~` : ''}${s.qMax}자${s.guard ? ' · 복사 막음' : ''}${on < blocks.length ? ` · 켠 칸 ${on}/${blocks.length}` : ''}`);
}

// 숫자 하나: [−] 값 [+] (태블릿·터치에서도 누르기 쉽게)
function stepper(value, lo, hi, step = 1) {
    const input = el('input', { type: 'number', value, min: lo, max: hi, step, className: 'wb-step-n' });
    const bump = d => { input.value = String(clamp(Number(input.value) + d, lo, hi, lo)); input.dispatchEvent(new Event('input', { bubbles: true })); };
    const node = el('span.wb-step',
        el('button.btn.small', { type: 'button', ariaLabel: '줄이기', onclick: () => bump(-step) }, '−'), input,
        el('button.btn.small', { type: 'button', ariaLabel: '늘리기', onclick: () => bump(step) }, '+'));
    return { node, get: () => clamp(input.value, lo, hi, lo) };
}

export function openStudentAi(ctx) {
    const sheet = ctx.sheet();
    const s = aiSettings(sheet);
    const n = stepper(s.n, 1, 50);
    const minAsk = stepper(s.minAsk, 0, 50);
    const qMin = stepper(s.qMin, 0, 2000, 10);
    const qMax = stepper(s.qMax, 20, 2000, 50);
    const guard = el('input', { type: 'checkbox', checked: s.guard });
    const blocks = aiBlocks(sheet);
    const toggles = blocks.map(({ it, act }) => {
        const box = el('input', { type: 'checkbox', checked: !it.off });
        return { id: it.id, box, node: el('label.check.wb-aiblock', box,
            el('span', el('b', act.t || it.ask || 'AI 칸'), it.goal ? el('span.hint', ` 목표: ${it.goal}`) : null)) };
    });
    const save = async () => {
        const v = { n: n.get(), minAsk: Math.min(minAsk.get(), n.get()), qMax: qMax.get(), guard: guard.checked };
        v.qMin = Math.min(qMin.get(), v.qMax);
        const off = new Set(toggles.filter(t => !t.box.checked).map(t => t.id));
        const ok = await ctx.mutate(sh => {
            sh.ai = v;
            aiBlocks(sh).forEach(({ it }) => { if (off.has(it.id)) it.off = true; else delete it.off; });
        }, '학생 AI 설정');
        if (ok) m.close();
    };
    const m = modal({
        title: '🤖 학생 AI 설정', backdropClose: false,
        actions: [el('button.btn.small.primary', { type: 'button', onclick: save }, '저장')],
        body: el('div.wb-form.wb-aiset',
            el('p.small', '이 평가의 모든 AI 칸에 똑같이 써요. 학생 AI 는 어느 평가에서든 같은 규칙으로 답해요.'),
            el('div.wb-aigrid',
                el('label', el('span', '질문 횟수(평가 전체)'), n.node, el('span.hint', 'AI 칸이 여럿이면 합쳐서 셈')),
                el('label', el('span', '최소 질문 수'), minAsk.node, el('span.hint', '이만큼 물어야 "완료"')),
                el('label', el('span', '질문 최소 글자'), qMin.node),
                el('label', el('span', '질문 최대 글자'), qMax.node)),
            el('label.check', guard, el('span', '복사·붙여넣기 막기(AI 답 복사, 질문 칸 붙여넣기)')),
            blocks.length > 1 || blocks.some(b => b.it.off)
                ? el('fieldset.wb-item', el('legend', 'AI 칸 켬·끔'), toggles.map(t => t.node), el('p.hint', '끈 칸은 학생 화면에 나오지 않아요.'))
                : toggles.length ? el('div', toggles[0].node) : null,
            el('details.wb-airules', el('summary', '늘 같은 기본 규칙 보기'), el('ul', RULES_TEXT.map(t => el('li', t)))),
            el('p.hint', '답은 이 PC 의 업무 데스크가 ⚙ 설정 → AI 로 달아요(평가가 열려 있는 동안 데스크를 켜 두세요). ',
                '질문 횟수·글자 수는 클라우드가 한 번 더 지켜요. 질문 시각·붙여넣기 시도 같은 기록은 "확인할 것" 표시일 뿐 감점 근거가 아니에요.'),
            el('div.wb-foot', el('span.grow'), el('button.btn.small.primary', { type: 'button', onclick: save }, '저장'))),
    });
}

// ③ 열기·④ 응시의 한 줄: 데스크가 학생 AI 질문에 답하고 있는지
export function aiStatusLine(sheet, evalStatus, get) {
    if (!aiBlocks(sheet).some(b => !b.it.off) || sheet.mode === 'paper') return null;
    const line = el('p.wb-aistat', '🤖 학생 AI: 확인 중…');
    // 데스크 AI 가 꺼져 있으면 학생 질문마다 '답하지 못했어요'만 가고 질문 횟수가 줄어듦 → 열기 전부터 알림 (12-16 시뮬레이션)
    const aiOff = () => { line.className = 'wb-aistat warn'; line.textContent = `🤖 학생 AI: 데스크 AI 가 꺼져 있어 학생 질문에 답하지 못해요. ${evalStatus === 'open' ? '' : '열기 전에 '}⚙ 설정 → AI 에서 켜 주세요.`; };
    if (evalStatus !== 'open') {
        line.textContent = '🤖 학생 AI: 평가를 열면 이 PC 의 데스크 AI 가 학생 질문에 답해요(평가 중엔 데스크를 켜 두세요).';
        get().then(st => { if (st.ai_on === false) aiOff(); }).catch(() => {});
        return line;
    }
    const load = () => get().then(st => {
        line.className = 'wb-aistat';
        if (st.ai_on === false) { aiOff(); return; }
        if (!st.connected) { line.textContent = '🤖 학생 AI: 평가 클라우드 연결이 끊겨 답하지 못해요. ⚙ 설정 → 학생 태블릿 평가에서 다시 연결해 주세요.'; line.classList.add('warn'); return; }
        const parts = [`답 ${st.answered}개`];
        if (st.failed) parts.push(`못 한 것 ${st.failed}개`);
        if (st.checked_at) parts.push(`마지막 확인 ${st.checked_at}`);
        line.textContent = `🤖 학생 AI: 데스크가 답하는 중 · ${parts.join(' · ')}`;
        line.classList.add('on');
        if (st.last_error && st.failed) { line.append(el('span.hint', ` (최근 문제: ${st.last_error.slice(0, 80)} — ⚙ 설정 → AI 확인)`)); line.classList.add('warn'); }
    }).catch(() => { line.textContent = '🤖 학생 AI: 상태를 읽지 못했어요.'; })
        // 12-10 점검 고-4: 열려 있는 동안 30초마다 다시 (화면을 떠나면 멈춤)
        .finally(() => setTimeout(() => { if (line.isConnected && document.visibilityState === 'visible') load(); else if (line.isConnected) setTimeout(load, 30000); }, 30000));
    load();
    return line;
}
