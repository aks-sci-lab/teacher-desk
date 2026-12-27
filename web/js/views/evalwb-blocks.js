// 수행평가 작업대 ② 만들기: 블록 목록(끌어서 순서 바꾸기, 누르면 고치기 팝업)과 블록 고치기·더하기 팝업 (0.6.144, D3)
// 블록 모양은 학생 페이지(pass/eval/js/sheet.js)와 같음: pages → acts(활동 카드) → items(블록). 카드 하나 = 활동 하나.
import { el, modal, toast } from '../ui.js';
import { circled, keepNumbers, moveAct } from './evalwb-sheet.js';
import { TABLET_ONLY } from './evalwb-mode.js';
import { aiChip, openStudentAi } from './evalwb-studentai.js';

export const KIND_INFO = {
    ai: ['🤖', 'AI 대화 과제', '학생이 AI 에게 질문하고, 질문 자체를 평가해요(기본 형식)'],
    lines: ['✍', '서술 칸', '자기 말로 쓰기 · 글자 수 · 붙여넣기 막힘'],
    choice: ['☑', '선택형', '보기 고르기 · 넣은 정답은 AI 채점에 모범답안으로'],
    scale: ['📊', '척도', '문장마다 아주 그렇다~전혀 아니다 고르기(자기 평가)'],
    table: ['▦', '표 채우기', '칸을 눌러 쓰는 표'],
    sort: ['🗂', '분류 끌어 놓기', '카드를 끌어 알맞은 칸에'],
    draw: ['✏', '그리기', '손가락·펜으로 그리기'],
    photo: ['📷', '사진 올리기', '결과물 사진 찍어 올리기'],
    info: ['📄', '안내 글', '읽을거리·안내(답 없음)'],
    submit: ['📨', '제출', '맨 끝 제출 단추'],
};
const newId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// 블록 한 줄 요약 (카드에 보이는 글)
export function blockSummary(it) {
    switch (it.kind) {
    case 'ai': return `${it.off ? '⏸ 꺼 둠 · ' : ''}${it.goal ? `목표: ${it.goal}` : '목표 없음'}`;
    case 'lines': return `${it.min ? `${it.min}~` : ''}${it.max ?? 1000}자${it.noPaste === false ? ' · 붙여넣기 허용' : ''}`;
    case 'choice': return `${(it.opts || []).join(' / ')}${it.ans?.length ? ` · 정답 ${it.ans.map(a => a + 1).join(',')}번` : ''}`;
    case 'scale': return `${(it.rows || []).length}줄 × ${(it.lv || []).length || 4}단계 (${(it.lv || ['아주 그렇다', '전혀 아니다']).join(' · ')})`;
    case 'table': return `${(it.cols || []).join(' · ')} × ${(it.rows || []).length}줄`;
    case 'sort': return `카드 ${(it.cards || []).length}장 → ${(it.bins || []).join(' · ')}`;
    case 'photo': return `${it.max || 1}장까지`;
    case 'info': return (it.text || '').slice(0, 80);
    default: return '';
    }
}

// ---------------------------------------------------------------- 목록 (끌어서 순서 바꾸기)
// ctx: { sheet(), mutate(fn, label), select(id), selected }
// mutate 는 늦게 적용됨(진행 중인 평가면 먼저 물음): 이어서 할 일이 있으면 await 하고 true 일 때만
export function blockList(ctx) {
    const sheet = ctx.sheet();
    const rub = sheet.rubric || [];
    const rows = [];
    sheet.pages.forEach((p, pi) => {
        rows.push(el('div.wb-page', { dataset: { pi } },
            el('span', `${pi + 1}쪽${p.per ? ` · ${p.per}` : ''}`),
            el('button.wb-mini', { type: 'button', title: '쪽 이름(차시) 바꾸기', onclick: () => editPage(ctx, pi) }, '✎'),
            sheet.pages.length > 1 && !p.acts.length && el('button.wb-mini', { type: 'button', title: '빈 쪽 지우기',
                onclick: () => ctx.mutate(s => { s.pages.splice(pi, 1); }, '쪽 지움') }, '✕')));
        p.acts.forEach((a, ai) => rows.push(actCard(ctx, a, pi, ai, rub)));
    });
    const list = el('div.wb-blocks', rows);
    if (!sheet.pages.some(p => p.acts.length)) {
        list.append(el('div.wb-empty', el('b', '아직 블록이 없어요'),
            el('p.small', '준비 단계에서 평가계획서를 끌어 놓으면 AI 가 첫 초안을 만들어요. 직접 만들려면 아래 [+ 블록].')));
    }
    sortable(list, ctx);
    return el('div.wb-blocks-wrap', list,
        el('div.wb-add-row',
            el('button.btn.small.primary', { type: 'button', onclick: () => addBlock(ctx) }, '+ 블록'),
            el('button.btn.small', { type: 'button', title: '다음 차시를 새 쪽으로', onclick: () => ctx.mutate(s => { s.pages.push({ per: `${s.pages.length + 1}차시`, acts: [] }); }, '쪽 더함') }, '+ 쪽 나누기'),
            aiChip(ctx)));
}

function actCard(ctx, a, pi, ai, rub) {
    const kinds = a.items.map(it => KIND_INFO[it.kind] || KIND_INFO.info);
    const els = [...new Set(a.items.flatMap(it => it.el || []))].sort((x, y) => x - y);
    const sel = a.items.some(it => it.id === ctx.selected);
    // 종이 활동지에서 못 쓰는 블록(AI 대화·사진)은 지우지 않고 흐리게 + 까닭 (D3b)
    const off = ctx.mode?.() === 'paper' && a.items.some(it => TABLET_ONLY.has(it.kind));
    const self = ctx.mode?.() === 'self';   // 자기 평가서는 채점 요소가 없음
    return el(`div.wb-card${sel ? '.on' : ''}${off ? '.paperoff' : ''}`, { dataset: { pi, ai }, tabIndex: 0,
        title: off ? '종이 활동지에서는 못 쓰는 블록이에요(태블릿에서만) · 누르면 고치기 · ⠿ 끌어서 순서' : '누르면 고치기 · ⠿ 를 끌면 순서 바꾸기',
        onkeydown: e => {
            if (e.key === 'Enter') editAct(ctx, pi, ai);
            else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); copyAct(ctx, pi, ai); }
        } },
        el('span.wb-grip', { 'aria-hidden': 'true' }, '⠿'),
        el('button.wb-mini.wb-copy', { type: 'button', title: '이 카드를 바로 아래에 복사(Ctrl+D)', ariaLabel: '카드 복사', onclick: () => copyAct(ctx, pi, ai) }, '⧉ 복사'),
        el('div.wb-card-body',
            el('div.wb-kind', kinds.map(k => `${k[0]} ${k[1]}`).join(' + ') || '빈 활동', off ? el('span.wb-el.warn.wbm-only', '📱 태블릿에서만') : null),
            el('div.wb-card-t', a.t || a.items[0]?.ask || '(제목 없음)'),
            a.items.map(it => blockSummary(it) && el('div.wb-card-s', `${a.items.length > 1 ? `${it.ask || KIND_INFO[it.kind]?.[1]}: ` : ''}${blockSummary(it)}`)),
            els.length ? el('div.wb-els', els.map(n => el('span.wb-el', { title: rub[n - 1]?.name || '' }, `${circled(n)} ${rub[n - 1]?.name || ''}`)))
                : !self && a.items.some(it => ['lines', 'choice', 'scale', 'table', 'sort', 'draw', 'photo', 'ai'].includes(it.kind)) && el('div.wb-els', el('span.wb-el.warn', '채점 요소 없음'))));
}

// 카드 복사(선생님 2026-12-16 "카드 복사 기능 넣어줘"): 같은 활동 카드를 바로 아래에, 블록 번호(id)만 새로 — 답·채점 요소 연결이 섞이지 않게
export async function copyAct(ctx, pi, ai) {
    let first = null;
    const ok = await ctx.mutate(sh => {
        const a = JSON.parse(JSON.stringify(sh.pages[pi].acts[ai]));
        a.items.forEach(it => { it.id = newId(); });
        first = a.items[0]?.id || null;
        keepNumbers(sh, () => sh.pages[pi].acts.splice(ai + 1, 0, a));
    }, '카드 복사');
    if (!ok) return;
    if (first) ctx.select(first);
    toast('카드를 바로 아래에 복사했어요.', 'info', 6000, { action: { label: '되돌리기', onClick: () => ctx.undo() } });
}

// 포인터 하나로 끌기(마우스·터치펜): 8px 넘게 움직이면 끌기, 아니면 누르기 = 고치기 팝업
function sortable(list, ctx) {
    let drag = null;
    list.addEventListener('pointerdown', e => {
        const card = e.target.closest('.wb-card');
        if (!card || e.button !== 0 || e.target.closest('button')) return;
        drag = { card, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
    });
    list.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.on) {
            if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
            drag.on = true;
            list.setPointerCapture(e.pointerId);
            drag.card.classList.add('lift');
            drag.mark = el('div.wb-drop');
        }
        drag.card.style.transform = `translateY(${e.clientY - drag.y}px)`;
        const others = [...list.querySelectorAll('.wb-card, .wb-page')].filter(n => n !== drag.card && !(n.classList.contains('wb-page') && n.dataset.pi === '0'));
        let before = null;
        for (const n of others) {
            const r = n.getBoundingClientRect();
            if (e.clientY < r.top + r.height / 2) { before = n; break; }
        }
        if (before) list.insertBefore(drag.mark, before); else list.append(drag.mark);
        // 가장자리에서 목록 스크롤
        const box = list.closest('.wb-scroll');
        if (box) {
            const r = box.getBoundingClientRect();
            if (e.clientY < r.top + 40) box.scrollTop -= 12;
            else if (e.clientY > r.bottom - 40) box.scrollTop += 12;
        }
    });
    const end = e => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        if (!d.on) {
            if (e.type === 'pointerup') editAct(ctx, +d.card.dataset.pi, +d.card.dataset.ai);
            return;
        }
        d.card.style.transform = '';
        d.card.classList.remove('lift');
        if (e.type !== 'pointerup' || !d.mark.isConnected) { d.mark.remove(); return; }
        // 표시 자리 앞의 마지막 쪽 머리 = 옮겨 갈 쪽, 그 쪽 안에서 몇 번째인지
        const seq = [...list.children];
        const at = seq.indexOf(d.mark);
        let pi = 0;
        let idx = 0;
        for (let i = 0; i < at; i++) {
            const n = seq[i];
            if (n.classList.contains('wb-page')) { pi = +n.dataset.pi; idx = 0; } else if (n.classList.contains('wb-card') && n !== d.card) idx++;
        }
        d.mark.remove();
        const from = [+d.card.dataset.pi, +d.card.dataset.ai];
        ctx.mutate(s => moveAct(s, from, [pi, idx]), '순서 바꿈');
    };
    list.addEventListener('pointerup', end);
    list.addEventListener('pointercancel', end);
}

// ---------------------------------------------------------------- 팝업
function editPage(ctx, pi) {
    const per = el('input', { type: 'text', value: ctx.sheet().pages[pi].per || '', maxLength: 40, placeholder: '예) 1차시' });
    const m = modal({ title: `${pi + 1}쪽 이름`, body: el('div.wb-form', el('label', '차시·쪽 이름', per)),
        actions: [el('button.btn.small.primary', { type: 'button', onclick: async () => { if (await ctx.mutate(s => { s.pages[pi].per = per.value.trim(); }, '쪽 이름')) m.close(); } }, '저장')] });
    per.focus();
}

export function addBlock(ctx) {
    const paper = ctx.mode?.() === 'paper';
    const m = modal({ title: paper ? '어떤 블록을 더할까요? (📄 종이 활동지)' : '어떤 블록을 더할까요?', body: el('div.wb-kinds', Object.entries(KIND_INFO).map(([k, [ico, name, desc]]) =>
        el('button.wb-kind-btn', { type: 'button', disabled: paper && TABLET_ONLY.has(k), title: paper && TABLET_ONLY.has(k) ? '종이 활동지에서는 못 써요 — 이름 옆 [📄 종이 ▾] 에서 태블릿으로 바꾸면 쓸 수 있어요' : null, onclick: async () => {
            m.close();
            const s = ctx.sheet();
            const pi = s.pages.length - 1;
            const ai = s.pages[pi].acts.length;
            const it = { id: newId(), kind: k };
            if (k === 'ai') it.ask = 'AI 에게 질문하기';
            const firstAi = k === 'ai' && !s.pages.some(p => p.acts.some(a => a.items.some(x => x.kind === 'ai')));
            if (k === 'choice') it.opts = ['보기 1', '보기 2', '보기 3', '보기 4'];
            if (k === 'sort') Object.assign(it, { cards: ['카드 1', '카드 2'], bins: ['칸 1', '칸 2'] });
            if (k === 'table') Object.assign(it, { cols: ['내용'], rows: ['', '', ''] });
            if (k === 'scale') Object.assign(it, { ask: '나를 돌아보기', rows: ['문장 1', '문장 2', '문장 3'], lv: ['아주 그렇다', '그렇다', '아니다', '전혀 아니다'] });
            if (k === 'lines') Object.assign(it, { n: 6, max: 1000 });
            const ok = await ctx.mutate(sh => {
                // 첫 AI 칸이면 평가 전체 학생 AI 설정을 기본값으로(질문 5번·최소 3번·200자)
                if (firstAi) sh.ai = { n: 5, minAsk: 3, qMin: 0, qMax: 200, guard: true };
                sh.pages[pi].acts.push({ t: k === 'submit' ? '' : `${ai + 1}. ${name}`, d: '', items: [it] });
            }, '블록 더함');
            if (ok) editAct(ctx, pi, ai);
        } }, el('span.wb-kind-ico', ico), el('b', name), el('span.small.muted', paper && TABLET_ONLY.has(k) ? '📱 태블릿에서만' : desc)))) });
}

const field = (label, input, hint) => el('label', el('span', label), input, hint ? el('span.hint', hint) : null);
const txt = (v, ph = '', max = 600) => el('input', { type: 'text', value: v ?? '', placeholder: ph, maxLength: max });
const area = (v, rows = 3, ph = '') => el('textarea', { rows, placeholder: ph }, v ?? '');
const numIn = (v, min, max) => el('input', { type: 'number', value: v ?? '', min, max, style: 'width: 6em' });
const lines = v => (v || []).join('\n');
const splitLines = v => v.split('\n').map(x => x.trim()).filter(Boolean);

// 블록 하나의 칸들 → { node, read() }
function itemForm(it, rub, ctx) {
    const f = {};
    const rows = [];
    const add = (key, label, input, hint) => { f[key] = input; rows.push(field(label, input, hint)); };
    if (it.kind !== 'info' && it.kind !== 'submit') add('ask', '물음(학생에게 보이는 제목)', txt(it.ask, '예) 알게 된 장점과 한계', 200));
    if (it.kind === 'info') add('text', '안내 글', area(it.text, 5));
    if (it.kind === 'lines') {
        rows.push(el('div.wb-inline', field('최소 글자', f.min = numIn(it.min ?? 0, 0, 20000)), field('최대 글자', f.max = numIn(it.max ?? 1000, 10, 20000)), field('줄 높이', f.n = numIn(it.n ?? 6, 2, 30))));
        add('ex', '예시 문장(흐린 글씨)', txt(it.ex, '예) 장점은 …, 한계는 … 왜냐하면 …'));
        const paste = el('input', { type: 'checkbox', checked: it.noPaste !== false });
        f.noPaste = paste;
        rows.push(el('label.check', paste, el('span', '붙여넣기 막기(기본)')));
    }
    if (it.kind === 'choice') {
        add('opts', '보기(한 줄에 하나)', area(lines(it.opts), 4));
        add('ans', '정답 보기 번호(학생에게 안 보임, 예: 1 또는 1,3)', txt((it.ans || []).map(a => a + 1).join(','), '비우면 정답 없이 채점', 40));
        const multi = el('input', { type: 'checkbox', checked: !!it.multi });
        f.multi = multi;
        rows.push(el('label.check', multi, el('span', '여러 개 고르기')));
    }
    if (it.kind === 'scale') {
        add('srows', '문장(한 줄에 하나, 20줄까지)', area(lines(it.rows), 5, '예) 활동에 적극적으로 참여했다'));
        add('lv', '단계 이름(한 줄에 하나, 2~7개 · 위가 가장 좋음)', area(lines(it.lv || ['아주 그렇다', '그렇다', '아니다', '전혀 아니다']), 4));
    }
    if (it.kind === 'table') {
        add('cols', '열 이름(한 줄에 하나)', area(lines(it.cols), 3));
        add('rows', '행 이름(한 줄에 하나, 비우면 빈 줄 3개)', area(lines(it.rows), 3));
    }
    if (it.kind === 'sort') {
        add('cards', '카드(한 줄에 하나)', area(lines(it.cards), 5));
        add('bins', '칸 이름(한 줄에 하나)', area(lines(it.bins), 3));
    }
    if (it.kind === 'photo') rows.push(field('사진 장 수', f.max = numIn(it.max ?? 1, 1, 6)));
    if (it.kind === 'ai') {
        // 학생 AI 모듈(D5): 블록에는 과제 목표와 켬·끔만. 질문 횟수·글자 수·복사 막기는 평가 전체 [🤖 학생 AI 설정]
        add('goal', '과제 목표(학생에게 보임)', area(it.goal, 2, '예) 재생에너지의 장점과 한계를 두 가지씩 찾아보세요'));
        const on = el('input', { type: 'checkbox', checked: !it.off });
        f.aiOn = on;
        rows.push(el('label.check', on, el('span', '이 AI 칸 켜기(끄면 학생 화면에 안 나옴)')));
        if (ctx) rows.push(el('p.hint', '질문 횟수·글자 수·복사 막기는 모든 AI 칸이 같이 써요 → ',
            el('button.btn.small', { type: 'button', onclick: () => openStudentAi(ctx) }, '🤖 학생 AI 설정')));
    }
    if (it.kind !== 'info' && it.kind !== 'submit' && ctx?.mode?.() === 'self') add('note', '교사 메모(학생에게 안 보임)', txt(it.note, '', 600));
    else if (it.kind !== 'info' && it.kind !== 'submit') {
        const box = el('div.wb-elpick');
        const on = new Set(it.el || []);
        f.el = on;
        rub.forEach((r, i) => {
            const b = el('button.wb-el', { type: 'button', ariaPressed: String(on.has(i + 1)), onclick: () => {
                if (on.has(i + 1)) on.delete(i + 1); else on.add(i + 1);
                b.ariaPressed = String(on.has(i + 1));
            } }, `${circled(i + 1)} ${r.name}`);
            box.append(b);
        });
        rows.push(el('div.wb-elrow', el('span', '채점 요소(누르면 고름)'), rub.length ? box : el('span.hint', '준비 단계의 채점 기준표에 요소를 먼저 더하세요')));
        add('note', '교사 메모(학생에게 안 보임)', txt(it.note, '', 600));
    }
    const read = () => {
        const out = { id: it.id, kind: it.kind };
        const val = k => f[k]?.value?.trim() ?? '';
        for (const k of ['ask', 'text', 'ex', 'goal', 'note']) if (f[k] && val(k)) out[k] = val(k);
        for (const k of ['min', 'max', 'n']) if (f[k] && val(k) !== '') out[k] = Number(val(k));
        if (f.aiOn && !f.aiOn.checked) out.off = true;
        if (it.kind === 'photo') out.max = Number(val('max')) || 1;
        if (f.opts) out.opts = splitLines(f.opts.value);
        if (f.cols) out.cols = splitLines(f.cols.value);
        if (f.rows) out.rows = f.rows.value.trim() ? f.rows.value.split('\n').map(x => x.trim()) : ['', '', ''];
        if (f.srows) out.rows = splitLines(f.srows.value).slice(0, 20);
        if (f.lv) out.lv = splitLines(f.lv.value).slice(0, 7);
        if (f.cards) out.cards = splitLines(f.cards.value);
        if (f.bins) out.bins = splitLines(f.bins.value);
        if (f.multi) out.multi = f.multi.checked;
        if (f.ans) out.ans = val('ans').split(/[,\s]+/).map(Number).filter(n => n >= 1).map(n => n - 1);
        if (out.ans?.length > 1) out.multi = true;   // 정답이 둘이면 여러 개 고르기(안 켜면 첫 정답만 남던 것, 점검 12)
        if (f.noPaste && !f.noPaste.checked) out.noPaste = false;
        if (f.el?.size) out.el = [...f.el].sort((a, b) => a - b);
        if (it.ph) out.ph = it.ph;   // 학생 칸의 흐린 안내 글(이 창에는 칸이 없어 지워지던 것, 점검 13)
        if (it.wide) out.wide = true;
        if (it.img) { out.img = it.img; out.alt = it.alt; }
        if (it.given) out.given = it.given;
        return out;
    };
    return { node: el('div.wb-form', rows), read };
}

export function editAct(ctx, pi, ai) {
    const s = ctx.sheet();
    const a = s.pages[pi]?.acts[ai];
    if (!a) return;
    ctx.select(a.items[0]?.id || null);
    const t = txt(a.t, '예) 1. AI 와 대화하기', 120);
    const d = area(a.d, 2, '활동 설명(비워도 됨)');
    const forms = a.items.map(it => itemForm(it, s.rubric || [], ctx));
    const sections = a.items.map((it, i) => el('fieldset.wb-item',
        el('legend', `${KIND_INFO[it.kind]?.[0] || ''} ${KIND_INFO[it.kind]?.[1] || it.kind}`,
            a.items.length > 1 && el('button.wb-mini', { type: 'button', title: '이 블록만 빼기 (지금 고친 내용은 저장)', onclick: async () => {
                if (!(await save())) return;   // 다른 칸에 쓰던 글을 먼저 저장 → [되돌리기]는 빼기만 되돌림
                // 되돌릴 수 있는 일은 묻지 않고 하고 알림에 [되돌리기] (UI 규칙 B2)
                if (!(await ctx.mutate(sh => { sh.pages[pi].acts[ai].items.splice(i, 1); }, '블록 뺌'))) return;
                toast('블록을 뺐어요.', 'info', 6000, { action: { label: '되돌리기', onClick: () => ctx.undo() } });
                editAct(ctx, pi, ai);
            } }, '✕')),
        forms[i].node));
    // → 저장했으면 true. 진행 중인 평가라 물었을 때 그만두면 창과 쓴 글을 그대로 둠
    const save = async () => {
        const read = new Map(forms.map((f, i) => [a.items[i].id, f.read()]));
        const ok = await ctx.mutate(sh => {
            const act = sh.pages[pi].acts[ai];
            // 블록 번호로 맞춰 넣음: 이 창이 뜬 사이 알림의 [되돌리기]로 살아난 블록을 지우지 않게
            Object.assign(act, { t: t.value.trim(), d: d.value.trim(), items: act.items.map(it => read.get(it.id) || it) });
        }, '블록 고침');
        if (ok) m.close();
        return ok;
    };
    const m = modal({
        title: '블록 고치기', wide: true, backdropClose: false,
        actions: [el('button.btn.small.primary', { type: 'button', onclick: () => save() }, '저장')],
        body: el('div.wb-form', field('활동 제목', t), field('활동 설명', d), sections,
            el('div.wb-foot',
                el('button.btn.small.danger', { type: 'button', onclick: async () => {
                    if (!(await ctx.mutate(sh => { sh.pages[pi].acts.splice(ai, 1); }, '카드 지움'))) return;
                    m.close();
                    toast('활동 카드를 지웠어요.', 'info', 6000, { action: { label: '되돌리기', onClick: () => ctx.undo() } });
                } }, '카드 지우기'),
                el('button.btn.small', { type: 'button', title: '지금 고친 내용은 저장하고, 이 카드를 바로 아래에 복사', onclick: async () => { if (await save()) copyAct(ctx, pi, ai); } }, '⧉ 카드 복사'),
                el('span.grow'),
                el('button.btn.small.primary', { type: 'button', onclick: save }, '저장'))),
    });
    t.focus();
}
