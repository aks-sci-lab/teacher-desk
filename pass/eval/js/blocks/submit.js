import { h } from '../dom.js';
import { showModal } from '../modal.js';
import { progress, cleanAnswers, cleanTrace, allItems } from '../sheet.js';
import { exportPng } from '../drawing.js';

// 제출 꾸러미: 정리한 답 + 그림 PNG. (클라우드로 보내는 것은 D2)
export function buildPayload(sheet, answers, trace) {
    const ans = cleanAnswers(sheet, answers);
    const png = {};
    for (const it of allItems(sheet)) if (it.kind === 'draw' && ans[it.id] && ans[it.id].strokes.length) png[it.id] = exportPng(ans[it.id].strokes, it.ratio);
    return { v: 1, evalId: sheet.id, submittedAt: Date.now(), answers: ans, drawings: png, trace: cleanTrace(trace) };
}

export function mount(item, ctx) {
    const note = h('p', { class: 'submit-note', role: 'status' });
    const btn = h('button', { type: 'button', class: 'btn primary big', onClick: go }, '📨 제출하기');
    const paint = () => {
        const at = ctx.state.submittedAt;
        btn.textContent = at ? '📨 다시 제출하기' : ctx.onlyAi ? '📨 AI 대화 제출하기' : '📨 제출하기';
        note.textContent = at ? `✅ ${new Date(at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}에 제출했어요. 고칠 게 있으면 다시 제출해도 돼요.` : (item.text || (ctx.onlyAi ? '풀이는 종이에 쓰고, 여기서는 AI 와 나눈 대화만 제출해요.' : ''));
        note.classList.toggle('done', !!at);
        sync();
    };
    // 한 화면씩 넘길 때는 마지막 화면 아래 [다음 →] 자리가 이 단추 노릇을 함(render.js) → 글자·누를 수 있는지 같이 맞춤
    const sync = () => { if (ctx.onSubmitPaint) ctx.onSubmitPaint(); };
    async function go() {
        const pr = progress(ctx.sheet, ctx.answersRef());
        const body = (close) => (pr.missing.length
            ? h('div', null, h('p', null, `아직 다 하지 않은 문항이 ${pr.missing.length}개 있어요. 눌러서 그 문항으로 가 볼 수 있어요.`),
                h('ul', { class: 'miss' }, pr.missing.map((m) => h('li', null,
                    h('button', { type: 'button', class: 'link', onClick: () => { close(false); ctx.jumpTo(m.id); } }, m.label),
                    m.status === 'partial' ? ' (조금 더 필요해요)' : ''))))
            : h('p', null, '모든 문항에 답했어요. 제출할까요?'));
        const ok = await showModal({
            title: pr.missing.length ? '그래도 제출할까요?' : '제출할까요?',
            body,
            buttons: [{ label: pr.missing.length ? '돌아가서 하기' : '아니요', value: false, kind: 'ghost' }, { label: '제출하기', value: true, kind: 'primary' }],
        });
        if (!ok) return;
        btn.disabled = true;
        sync();
        note.classList.remove('done', 'err');
        note.textContent = '제출하는 중…';
        try {
            const res = await ctx.submit(buildPayload(ctx.sheet, ctx.answersRef(), ctx.traceRef()));
            ctx.state.submittedAt = (res && res.at) || Date.now();
            ctx.afterSubmit();
            paint();
        } catch (e) {
            note.classList.add('err');
            note.textContent = e && e.kind === 'denied'   // 규칙이 막음 = 대개 선생님이 마감한 뒤
                ? '제출하지 못했어요. 평가가 마감된 것 같아요. 답은 이 기기에 저장돼 있으니 선생님께 말해 주세요.'
                : `제출하지 못했어요. ${e && e.message ? e.message : ''} 답은 이 기기에 저장돼 있으니 다시 눌러 보세요.`;
        } finally {
            btn.disabled = false;
            sync();
        }
    }
    ctx.onSubmittedChange = paint;
    ctx.submitBtn = btn;
    ctx.doSubmit = go;
    paint();
    return h('div', { class: 'submit' }, btn, note);
}
