// 평가계획서에 작년 계획서·학교 양식 넣기 (선생님 2026-12-08 "평가계획서 만들기에서 작년 평가계획서나 평가계획서 양식을 넣을 수 있게")
// - 계획서 카드에 한글 파일을 끌어 놓거나 [📄 작년 계획서·양식 넣기](업무 폴더 추천 창 먼저) → 서버가 계획서에 붙여 두고
//   표에서 영역·비율을 규칙으로 읽어 줌. 한글 파일은 화면을 바꾸지 않고 오른쪽 떠 있는 문서 창에서 열림.
// - 미리 보기 팝업에서 넣을 줄만 체크 → [n줄 넣기](빈 표) / [아래에 더하기]·[지금 줄 바꾸기](줄이 있을 때). 못 읽으면 [AI 로 읽기].
// - 넣은 줄은 표에서 왼쪽 파란 띠 + '파일에서'·'AI' 표시. 선생님이 줄을 고치면 표시가 없어짐(서버 desk/evalplan_src.py).
// - 기준은 계획서 표. 표의 값으로 학교 양식 빈칸을 채워 결재용 파일 만들기는 다음 PR(문서 작성 [🪄 빈칸 모두 채우기]).
import { api } from '../api.js';
import { el, toast, guarded, oneAtATime, modal, askConfirm, emptyState } from '../ui.js';
import { openUploadPick } from '../uploadpick.js';
import { josa } from '../josa.js';

const KIND = { written: '지필', perf: '수행' };
const ACCEPT = '.hwp,.hwpx,.docx,.pdf,.txt,.md';
const fmt = n => `${Number(n || 0).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`;

function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
}

// 한글 파일은 오른쪽 떠 있는 문서 창으로 (평가 화면은 그대로)
async function openSide(name, bytes) {
    if (!/\.hwpx?$/i.test(name)) return;
    const { openHwpEditor } = await import('./hwpedit.js');
    openHwpEditor({ name, bytes, float: true, winMode: 'right' });
}

export async function openSrc(plan) {
    const res = await api.get(`/api/evalplan/plan/${plan.id}/source`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (/\.hwpx?$/i.test(plan.src_name)) return openSide(plan.src_name, bytes);
    const url = URL.createObjectURL(new Blob([bytes], { type: res.headers.get('Content-Type') || 'application/octet-stream' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// 파일 하나 넣기 → 계획서에 붙이고 미리 보기
export async function sendSrc(file, ctx, { side = true } = {}) {
    if (!new RegExp(`(${ACCEPT.split(',').map(x => x.replace('.', '\\.')).join('|')})$`, 'i').test(file.name)) {
        toast('한글(.hwp·.hwpx)·워드·PDF·글 파일만 넣을 수 있어요.', 'error');
        return;
    }
    if (ctx.plan.src_name && ctx.plan.src_name !== file.name) {
        const ok = await askConfirm({ title: '넣은 파일 바꾸기', ok: '바꾸기',
            message: `이미 넣은 ${josa(`'${ctx.plan.src_name}'`, '을')} '${file.name}' 파일로 바꿀까요?\n표에 넣은 줄은 그대로 있어요.` });
        if (!ok) return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const r = await api.post(`/api/evalplan/plan/${ctx.plan.id}/source`, { name: file.name, data: toBase64(bytes) });
    if (side) openSide(file.name, bytes);   // 이미 미리 보기 창이 떠 있으면 하나 더 열지 않음
    await ctx.reload();
    preview({ ...ctx, plan: r.plan }, r.rows, { how: 'file', note: r.note });
}

export function pickSrc(e, ctx) {
    const input = el('input', { type: 'file', accept: ACCEPT, dataset: { suggestTitle: '📄 작년 평가계획서나 학교 양식을 골라 주세요' },
        onchange: guarded(async () => { if (input.files[0]) await sendSrc(input.files[0], ctx); }) });
    openUploadPick(e?.currentTarget, input, 'eval-plan');   // 업무 폴더 추천 먼저, [내 PC 에서 고르기] 는 원래 창
}

// 넣어 둔 파일 다시 읽기 (규칙)
export const rereadSrc = ctx => guarded(async () => {
    const r = await api.post(`/api/evalplan/plan/${ctx.plan.id}/source/rules`);
    preview(ctx, r.rows, { how: 'file' });
})();

export const dropSrc = ctx => guarded(async () => {
    const ok = await askConfirm({ title: '넣은 파일 떼기', ok: '떼기',
        message: `${josa(`'${ctx.plan.src_name}'`, '을')} 이 계획서에서 뗄까요?\n표의 줄은 그대로 두고 '파일에서' 표시만 지워요.` });
    if (!ok) return;
    await api.del(`/api/evalplan/plan/${ctx.plan.id}/source`);
    toast('넣은 파일을 뗐어요.');
    await ctx.reload();
})();

// 미리 보기 팝업: 읽은 줄 체크해 넣기
function preview(ctx, rows, { how, note = '' }) {
    const { plan, areas } = ctx;
    const picks = rows.map(() => true);
    const sum = el('b.eps-sum');
    const doBtns = [];
    const update = () => {
        const chosen = rows.filter((_, i) => picks[i]);
        const t = Math.round(chosen.reduce((n, r) => n + Number(r.ratio || 0), 0) * 10) / 10;
        sum.textContent = `고른 ${chosen.length}줄 · 비율 합 ${fmt(t)}`;
        sum.className = `eps-sum${t === 100 || !chosen.length ? '' : ' ep-bad'}`;
        doBtns.forEach(b => { b.disabled = !chosen.length; });
    };
    const put = replace => guarded(async () => {
        const chosen = rows.filter((_, i) => picks[i]);
        if (replace) {
            const ok = await askConfirm({ title: '지금 줄 바꾸기', ok: '바꾸기', danger: true,
                message: `지금 계획서의 영역 줄 ${areas.length}개를 지우고 고른 ${chosen.length}줄로 바꿀까요?` });
            if (!ok) return;
        }
        const r = await api.post(`/api/evalplan/plan/${plan.id}/import`, { rows: chosen, replace, how });
        m.close();
        toast(`${r.added}줄을 계획서에 넣었어요. 줄을 눌러 담당·방법을 맞춰 주세요.`);
        await ctx.reload();
    });
    const readAi = guarded(async () => {
        aiBtn.disabled = true;
        aiBtn.textContent = 'AI 가 읽는 중… (1분 안팎)';
        try {
            const r = await api.post(`/api/evalplan/plan/${plan.id}/source/ai`);
            m.close();
            preview(ctx, r.rows, { how: 'ai' });
        } finally {
            aiBtn.disabled = false;
            aiBtn.textContent = '🤖 AI 로 읽기';
        }
    });
    const aiBtn = el('button.btn', { type: 'button', onclick: readAi, title: '규칙으로 못 읽은 표를 데스크 AI 설정으로 읽어요(이름·전화번호는 가려서 보냄)' }, '🤖 AI 로 읽기');
    const line = (r, i) => el('label.eps-row', { dataset: { kind: r.kind } },
        el('input', { type: 'checkbox', checked: true, onchange: e => { picks[i] = e.target.checked; update(); } }),
        el('b', r.label), el('span.eps-title', r.title || el('span.ep-empty', '(내용 없음)')),
        el('span.eps-ratio', fmt(r.ratio)), el('span.eps-when', r.when_text || ''), el('span.eps-kind', KIND[r.kind]));
    const body = rows.length
        ? el('div.modal-pad.eps',
            el('p.eps-lead', how === 'ai' ? 'AI 가 읽은 영역이에요. 넣을 줄만 체크하세요. AI 는 틀릴 수 있으니 비율을 한 번 보세요.'
                : `'${plan.src_name}' 에서 읽은 영역이에요. 넣을 줄만 체크하세요.`),
            el('div.eps-list', rows.map(line)), sum)
        : el('div.modal-pad.eps', emptyState(note || '표에서 영역·비율을 찾지 못했어요',
            { hint: '양식처럼 비율이 빈 표이거나 칸이 복잡하면 규칙으로 못 읽어요. [AI 로 읽기]를 누르거나 줄을 직접 더해 주세요.' }));
    const replaceBtn = el('button.btn', { type: 'button', onclick: put(true) }, '지금 줄 바꾸기');
    const addBtn = el('button.btn.primary', { type: 'button', onclick: put(false) }, areas.length ? '아래에 더하기' : `${rows.length}줄 넣기`);
    if (rows.length) doBtns.push(addBtn, ...(areas.length ? [replaceBtn] : []));
    const m = modal({
        title: how === 'ai' ? 'AI 가 읽은 영역 줄' : '계획서 파일에서 읽은 영역 줄', size: rows.length ? '' : 'small',
        body,
        foot: [el('span.foot-left', how === 'ai' ? null : aiBtn),
            el('button.btn', { type: 'button', onclick: () => m.close() }, rows.length ? '취소' : '닫기'),
            rows.length && areas.length ? replaceBtn : null,
            rows.length ? addBtn : null],
    });
    if (rows.length) {
        update();
        const syncAdd = () => { if (!areas.length) addBtn.textContent = `${picks.filter(Boolean).length}줄 넣기`; };
        body.addEventListener('change', syncAdd);
    }
}

// 계획서 카드에 넣어 둔 파일 한 줄: 이름·[열기]·[다시 읽기]·[다른 파일]·[떼기] (넣은 파일이 없으면 없음 — 넣기는 단계 안내의 큰 단추·끌어 놓기)
export function srcLine(ctx) {
    const { plan } = ctx;
    if (!plan.src_name) return null;
    return el('div.eps-line',
        el('span.eps-file', { title: plan.src_name }, `📄 ${plan.src_name}`),
        el('button.btn.small', { type: 'button', onclick: guarded(() => openSrc(plan)), title: '오른쪽 떠 있는 문서 창으로 열어요' }, '열기'),
        el('button.btn.small', { type: 'button', onclick: () => rereadSrc(ctx), title: '이 파일에서 영역 줄을 다시 읽어 미리 보기' }, '다시 읽기'),
        el('button.btn.small', { type: 'button', onclick: e => pickSrc(e, ctx) }, '다른 파일'),
        el('button.btn.small.ghost', { type: 'button', onclick: () => dropSrc(ctx) }, '떼기'));
}

// 빈 계획서 끌어 놓기 칸 안: 업무 폴더에서 찾은 이 과목 작년 계획서 1~3개 (선생님 12-08 "작년 계획서가 자동으로 표시되게")
// 이름을 누르면 오른쪽 떠 있는 창으로 미리 보기, [이걸로 시작]은 그 파일을 넣고 미리 보기 줄까지(sendSrc). 못 찾으면 아무것도 안 그림.
export function lastYearList(ctx) {
    const box = el('div.gd-found', { hidden: true });
    api.get(`/api/evalplan/plan/${ctx.plan.id}/lastyear`).then(r => {
        if (!r.files?.some(f => !f.empty)) box.dispatchEvent(new Event('found-none'));   // 빈 양식 단추를 눈에 띄게
        if (!r.files?.length) return;
        const peeked = new Set();
        const start = f => oneAtATime(guarded(async () => {
            let res;
            try {
                res = await api.get(`/api/uploadpick/file?${new URLSearchParams({ path: f.path, kind: 'eval-plan' })}`);
            } catch (e) {
                box.dispatchEvent(new Event('found-none'));   // 못 읽으면 막히지 않게 빈 양식 단추를 눈에 띄게
                throw e;
            }
            await sendSrc(new File([await res.arrayBuffer()], f.name), ctx, { side: !peeked.has(f.path) });
        }));
        // 미리 보기 창 머리 아래에도 [이걸로 시작] (노트북에서는 창이 목록을 덮음)
        const peek = f => guarded(async () => {
            const tab = await (await import('./fileview.js')).openDocument({ path: f.path, name: f.name, ext: (f.name.match(/\.[^.]+$/) || [''])[0] }, { winMode: 'right' });
            if (!tab) return;
            peeked.add(f.path);
            tab.winAction = () => el('div.dw-act-in', { style: 'display: contents' },
                el('span.dw-act-text', '👀 작년 계획서 미리 보기'),
                el('button.btn.small.primary', { type: 'button', onclick: start(f) }, '이걸로 시작'));
            tab.win?.setAction(tab.winAction());
        });
        // empty: 이름만 있고 내용이 이 PC 에 없는 파일(12-22) — 단추 대신 까닭, 원본을 끌어 놓게 안내
        const gone = r.files.filter(f => f.empty).length;
        box.append(el('b.gd-found-h', gone === r.files.length ? '계획서 이름은 찾았지만 내용이 이 PC 에 없어요' : '업무 폴더에서 비슷한 계획서를 찾았어요 (최신 먼저)'),
            ...r.files.map((f, i) => el(`div.gd-found-row${f.empty ? '.gone' : ''}`,
                el('button.gd-found-name', { type: 'button', onclick: peek(f), title: `${f.dir ? `${f.dir}/` : ''}${f.name} · 누르면 오른쪽에 미리 보기` },
                    `📄 ${f.name}`, f.year ? el('small', ` ${f.year}학년도`) : null),
                f.empty ? el('span.gd-found-gone', '내용 없음')
                    : el(`button.btn.small${i === 0 ? '.primary' : ''}`, { type: 'button', onclick: start(f) }, '이걸로 시작'))),
            gone ? el('p.gd-found-hint', "'내용 없음' 파일은 이름만 남아 있어요. 원본을 업무 폴더에 다시 넣거나 이 칸에 끌어 놓아 주세요. 없으면 [빈 양식으로 시작]을 누르세요.") : '');
        box.hidden = false;
    }).catch(() => box.dispatchEvent(new Event('found-none')));   // 못 찾으면 끌어 놓기 칸과 빈 양식 단추만
    return box;
}

// 카드에 파일 끌어 놓기
export function dropZone(card, ctx) {
    let depth = 0;
    const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
    card.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; card.classList.add('eps-drop'); });
    card.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    card.addEventListener('dragleave', e => { if (hasFiles(e) && depth && --depth === 0) card.classList.remove('eps-drop'); });
    card.addEventListener('drop', e => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth = 0;
        card.classList.remove('eps-drop');
        const f = e.dataTransfer.files[0];
        if (f) guarded(() => sendSrc(f, ctx))();
    });
    return card;
}
