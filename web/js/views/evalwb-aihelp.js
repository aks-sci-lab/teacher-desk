// 학생 AI 가 힌트를 틀리지 않게 볼 문제·해설 칸(이 PC 에만)과 [🔎 준비 확인] 팝업 (2026-12-29).
// 문제·해설은 평가 시트(sheet)에 넣지 않는다: 시트는 클라우드에 올라가고 작업대 AI 에도 가기 때문. 서버 desk/api/evalaihelp.py.
import { api } from '../api.js';
import { el, clear, guarded, modal } from '../ui.js';

export const HELP_MAX = 6000;   // desk/evalhelp.py MAX 와 같음
const area = (rows, ph) => el('textarea', { rows, placeholder: ph, maxLength: HELP_MAX, disabled: true });

// 학생 AI 설정 팝업 안의 칸들 → { node, save() }. blocks: [{ it, act }] (evalwb-studentai.js aiBlocks)
export function helpFields(id, blocks) {
    let had = null;   // 불러온 값(못 불러왔으면 저장하지 않음 — 빈칸으로 덮지 않게)
    const state = el('p.hint', '불러오는 중…');
    const rows = blocks.map(({ it, act }) => {
        const problem = area(4, '문제 글을 그대로 붙여 넣어 주세요');
        const solution = area(6, '풀이 과정과 최종 답(교사용 해설)');
        const node = el('div.wb-aihelp',
            el('label', el('span', '문제 글'), problem),
            el('label', el('span', '해설'), solution, el('span.hint', '마감 뒤 혼자 푸는 확인 문제(3단계)는 넣지 마세요.')));
        return { id: it.id, name: act.t || it.ask || 'AI 칸', problem, solution, node };
    });
    api.get(`/api/evalwb/${id}/aihelp`).then(r => {
        had = r.items;
        for (const x of rows) {
            x.problem.value = had[x.id]?.problem || '';
            x.solution.value = had[x.id]?.solution || '';
            x.problem.disabled = x.solution.disabled = false;
        }
        state.textContent = '이 PC 에만 저장하고 데스크 AI 에게만 보여 줘요. 학생 화면과 클라우드에는 가지 않아요.';
    }).catch(e => { state.textContent = `문제·해설을 불러오지 못했어요. ${e.message || ''}`; state.classList.add('warn'); });
    const box = el('fieldset.wb-item', el('legend', '🔒 AI 만 볼 문제·해설'), state,
        rows.length === 1 ? rows[0].node : rows.map((x, i) => el('details', { open: i === 0 }, el('summary', x.name), x.node)));
    return {
        node: box,
        async save() {
            if (!had) return;
            const items = {};
            for (const x of rows) {
                const v = { problem: x.problem.value.trim(), solution: x.solution.value.trim() };
                if (v.problem !== (had[x.id]?.problem || '') || v.solution !== (had[x.id]?.solution || '')) items[x.id] = v;
            }
            if (Object.keys(items).length) had = (await api.put(`/api/evalwb/${id}/aihelp`, { items })).items;
        },
    };
}

// 준비 확인 결과 → 줄들 [{ ok: true|false|null, text }] (화면 없이 시험함)
export function checkLines(r) {
    const s = r.sample;
    return [
        r.why_not ? { ok: false, text: `API 방식이 아니에요. ${r.why_not} ⚙ 설정 → AI 에서 바꿔 주세요. 이대로 열면 학생은 AI 를 못 써요.` } : { ok: true, text: 'AI 를 API 방식으로 쓰고 있어요.' },
        !r.connected ? { ok: false, text: '평가 클라우드에 연결돼 있지 않아요.' }
            : r.rules_ok === false ? { ok: false, text: '클라우드 규칙이 옛것이에요. ⚙ 설정 → 학생 태블릿 평가의 [규칙 복사]로 한 번 다시 게시해 주세요.' }
                : r.rules_ok ? { ok: true, text: '클라우드 규칙이 최신이에요.' } : { ok: null, text: '클라우드 규칙을 확인하지 못했어요. 인터넷을 확인한 뒤 다시 눌러 주세요.' },
        ...(r.local_guard ? [{ ok: null, text: "'로컬 AI 로 한 번 더 가리기'가 켜져 있어 답이 느려질 수 있어요." }] : []),
        ...(!s ? [] : [s.answer ? { ok: true, text: s.rej ? `받지 않은 질문으로 갈랐어요(${s.rej}).` : `답이 ${s.sec}초 만에 왔어요.${s.sec > 20 ? ' 조금 느려요.' : ''}` }
            : { ok: false, text: `AI 가 답하지 못했어요. ${s.err || ''}` }]),
    ];
}

const MARK = { true: '✓', false: '✕', null: '⚠' };

// [🔎 준비 확인]: 학생과 같은 규칙·문제·해설로 질문 하나를 진짜로 보내 봄
export function openAiCheck(id, blocks) {
    const on = blocks.filter(b => !b.it.off);
    if (!on.length) return;
    const pick = on.length > 1 ? el('select', on.map(b => el('option', { value: b.it.id }, b.act.t || b.it.ask || 'AI 칸'))) : null;
    const input = el('input', { type: 'text', maxLength: 300, value: '어떤 개념부터 떠올려야 할지 모르겠어요. 무엇을 먼저 봐야 하나요?' });
    const out = el('div.wb-aicheck', { 'aria-live': 'polite' });
    const go = el('button.btn.primary', { type: 'button' }, '질문 보내 보기');
    go.onclick = guarded(async () => {
        go.disabled = true;
        clear(out, el('p.small.muted', '질문을 보내고 답을 기다리는 중… (길면 1분 30초)'));
        try {
            const r = await api.post(`/api/evalwb/${id}/aicheck`, { item: pick ? pick.value : on[0].it.id, question: input.value });
            clear(out, el('ul', checkLines(r).map(x => el('li', { dataset: { ok: String(x.ok) } }, el('b', MARK[x.ok]), ` ${x.text}`))),
                r.sample?.answer ? el('div.wb-aireply', el('small', '학생에게 보일 글'), el('p', r.sample.answer)) : null);
        } catch (e) { clear(out); throw e; } finally { go.disabled = false; }
    });
    input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !go.disabled) go.click(); };
    modal({ title: '🔎 학생 AI 준비 확인', body: el('div.wb-form',
        el('p.small', '학생과 같은 길로 질문 하나를 진짜로 보내요. 답을 읽고 정답이나 완성된 식이 새지 않는지 봐 주세요. 학생 횟수와 기록에는 남지 않아요.'),
        pick ? el('label', el('span', 'AI 칸'), pick) : null,
        el('label', el('span', '보낼 질문'), input),
        out, el('div.wb-foot', el('span.grow'), go)) });
    input.select();
}
