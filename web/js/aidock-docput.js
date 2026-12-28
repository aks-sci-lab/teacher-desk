// 0.6.171 AI 답을 열린 한글 문서 칸에 바로 넣기 (선생님 "이 내용을 바로 입력하는 기능도 구현하고싶어").
// '지금 문서 같이 보내기'로 물은 답 아래 [📝 문서에 넣기] → AI 가 넣을 칸·글을 골라 이 말풍선 안 카드로 미리 보여 줌
// → 글을 그 자리에서 고치고 칸마다 켜고 끔 → [넣기] 한 번에 여러 칸(글자·문단 모양 그대로) → [↩ 되돌리기].
// 칸 지도는 web/js/hwp/tableplan.js, 긴 문서 나누기·모으기는 hwp/docparts.js(고5), 서버는 desk/docput.py (데스크 AI 설정 하나, 외부면 학생 이름 가림).
import { api } from './api.js';
import { el, clear } from './ui.js';
import { store } from './store.js';
import { splitParts, LIMITS, wholeText, outline, settled, joinPlans, tooLong, follow, leftovers } from './hwp/docparts.js';
import { doubtful, deletedText, nameOf, plainNote, oldNames } from './hwp/docguard.js';
import { checkColumns, isNumber } from './hwp/tablecols.js';
import { opsSection } from './aidock-tableops.js';
import { KIND, CHECK, inspect, putList, leftNode } from './aidock-putlist.js';

// 표 모양을 바꾸라는 말이면 답을 받자마자 미리보기 카드까지 (넣기는 선생님이 카드에서 누름) — 2026-12-15 "AI가 표 양식도 수정할 수 있게해"
export const TABLE_ASK = /(줄|행|열)[^\n]{0,10}(넣|추가|늘|지우|삭제|없애)|(칸|셀)[^\n]{0,10}(추가|늘려|지우|삭제|없애|합치|합쳐|병합|나누|나눠|분할)|테두리|배경색|칸 너비|줄 높이|표 (모양|양식)/;

// helper: 편집기(aidock setDockHelper) — cells()·putMany()·undoPut()·showCell() 가 있어야 함
export function docPutButton({ helper, question, answer, scroll }) {
    if (!helper?.cells || !helper?.applyPlan) return null;
    const box = el('div.dock-put');
    const btn = el('button.btn.small.primary', { type: 'button', title: `AI 가 이 답을 '${helper.docName}' 의 알맞은 칸에 나눠 넣을 곳을 골라 미리 보여 줘요` }, '📝 여러 칸에 나눠 넣기');
    const job = { question, answer, box, btn, scroll };
    btn.onclick = () => plan(helper, job);
    box.append(el('div.hwp-row', btn));
    if (helper.docMap && TABLE_ASK.test(String(question || ''))) setTimeout(() => btn.isConnected && !btn.disabled && btn.click(), 0);
    return box;
}

// 글이 있는 칸은 AI 가 '빈칸'이라 해도 '고칠 글'로 (12-24 2차 점검 B2). '학년 반:'처럼 이름만 있고 값이 빈 칸을 이름째 채운 것은 빈칸
const kindOf = (it, cell) => {
    const old = cell.text.trim(), full = !old || (/[:：]$/.test(old) && it.text.trim().startsWith(old.slice(0, -1))) || isNumber(old);
    return KIND[it.kind] && it.kind !== 'blank' ? it.kind : full ? 'blank' : 'edit';
};

// 문서 지도를 부분으로 나눠(짧으면 하나) 차례로 묻고 모음. 돌려줌: 부분마다 답(못 읽은 부분은 { error }), 쓴 자료
// job: { question, answer, fill, files, attachments, itemId } · on: { step(글), stopped() }
async function askParts(helper, dm, parts, results, job, on) {
    const local = (store.settings.ai_work_provider || 'claude_cli') === 'local';
    const whole = parts.length > 1 && local ? outline(dm) : wholeText(dm);
    for (let i = 0; i < parts.length; i++) {
        if (results[i] && !results[i].error) continue;   // [못 읽은 부분만 다시]
        if (on.stopped()) return;
        const p = parts[i];
        if (parts.length > 1) on.step(`긴 문서라 ${parts.length}부분으로 나눠 읽어요 · ${i + 1}번째${p.label ? ` 「${p.label}」` : ''}`);
        const body = { question: job.question, doc: helper.docName, cells: p.cells, ids: p.ids, tables: p.tables,
            ...(parts.length > 1 ? { part: { n: [i + 1, parts.length], title: p.title } } : {}) };
        if (job.fill) {
            Object.assign(body, { mode: 'fill', doc_text: whole, attachments: job.attachments?.() || [] },
                job.itemId ? { item_id: job.itemId } : {}, job.files ? { files: job.files.map(f => f.path) } : {},
                parts.length > 1 ? { sofar: settled(dm, results.flatMap(r => r?.items || [])) } : {});
        } else body.answer = job.answer;
        try {
            const r = await api.post('/api/ai/docput', body);
            results[i] = r;
            await askMore(body, r, on, parts.length > 1 ? `${i + 1}번째 부분` : '이 문서');
            if (job.fill && !job.files) { job.files = r.refs || []; job.left = r.left || 0; }
            else if (job.fill) job.files = job.files.map(f => ({ ...f, ...((r.refs || []).find(x => x.path === f.path) || {}) }));   // 일부만 읽었는지   // 뒤 부분도 같은 자료로
        } catch (e) {
            results[i] = { error: e.message || String(e) };
            if (parts.length === 1) throw e;
        }
    }
}

// 바꿀 곳이 많아 답이 끊기면 그 뒤 번호부터 이어서 물음 (12-24 점검 4번: 60곳에서 멈춰 뒤쪽 예시가 그대로 남았음)
async function askMore(body, r, on, where) {
    let last = r;
    for (let n = 0; n < 3 && last.more && !on.stopped(); n++) {
        const after = Math.max(0, ...r.items.map(x => x.id));
        const ids = body.ids.filter(id => id > after);
        if (!after || !ids.length) { r.cut = false; return; }
        on.step(`${where}에 바꿀 곳이 많아 이어서 찾는 중 · 지금까지 ${r.items.length}곳`);
        try { last = await api.post('/api/ai/docput', { ...body, after }); } catch { return; }   // 못 이으면 '끝이 잘림' 알림이 그대로 보임
        r.items.push(...last.items);
        if (last.note && !r.note.includes(last.note)) r.note = [r.note, last.note].filter(Boolean).join(' / ');
        r.cut = last.cut;
    }
}

async function plan(helper, job) {
    const { box, btn, scroll, fill } = job;
    let dm = null;
    let broken = false;
    try { dm = helper.docMap ? helper.docMap() : null; } catch { broken = true; }
    if (!dm?.entries.length) { clear(box, el('div.dock-note', broken ? '이 문서의 칸을 읽지 못했어요. 넣을 칸을 누르고 [칸에 넣기]를 써 주세요.' : '문서 칸을 아직 읽는 중이에요. 잠시 뒤 다시 눌러 주세요.'), el('div.hwp-row', btn)); return; }
    const rev = helper.rev?.();
    const parts = splitParts(dm, (store.settings.ai_work_provider || 'claude_cli') === 'local' ? LIMITS.local : LIMITS.cli)
        .map(p => (job.only ? { ...p, ids: p.ids.filter(id => job.only.has(dm.entries[id - 1].key)) } : p)).filter(p => p.ids.length);   // [남은 곳 마저 채우기] 는 그 칸만
    if (!parts.length) { job.only = null; return plan(helper, job); }
    return run({ helper, dm, rev, parts, results: [], job, box, btn, scroll, fill });
}

async function run(ctx) {
    const { helper, dm, parts, results, job, box, btn, scroll, fill } = ctx;
    const again = fill ? '🪄 다시 채우기' : '📝 다시 찾기';
    let stop = false;
    const step = el('span', { role: 'status' }, fill ? '문서를 읽고 바꿀 곳을 고르는 중…' : '넣을 칸 찾는 중…');
    const halt = parts.length > 1 ? el('button.btn.small', { type: 'button', title: '지금 읽는 부분까지만 하고 그때까지 고른 것을 보여 줘요', onclick: () => {
        stop = true; halt.disabled = true; halt.textContent = '이 부분까지 읽고 멈춰요';
    } }, '여기까지만') : null;
    helperOf.set(box, helper);
    clear(box, el('div.dock-put-wait', step, halt));
    scroll?.();
    try {
        await askParts(helper, dm, parts, results, job, { step: t => { step.textContent = t; }, stopped: () => stop });
    } catch (e) {
        btn.textContent = again;
        clear(box, el('div.dock-note.err', e.message || String(e)), el('div.hwp-row', btn));
        scroll?.();
        return;
    }
    btn.textContent = again;
    const r = joinPlans(results.map(x => (x?.put ? { ...x, items: [], ops: [] } : x)));   // 이미 넣은 부분은 다시 안 넣음
    const left = parts.map((p, i) => ({ p, i, r: results[i] })).filter(x => !x.r || x.r.error);   // 못 읽었거나 멈춰서 안 읽은 부분
    const rows = inspect(dm, r.items.map(it => ({ ...it, cell: dm.entries[it.id - 1] })).filter(x => x.cell).map(x => {
        const long = tooLong(x.cell);
        return { ...x, said: x.kind, kind: kindOf(x, x.cell), long, on: !long };   // 뒤를 못 본 긴 칸은 꺼 둠 (통째로 바꾸면 뒷글이 사라짐)
    }));
    const asked = TABLE_ASK.test(String(job.question || ''));
    const ops = r.ops.map(o => {   // 부탁하지 않았는데 글이 든 줄을 지우려는 것은 꺼 둠
        const text = asked ? '' : deletedText(dm, o);
        return { ...o, on: !text, ...(text ? { why: `글이 든 줄이라 지우지 않게 꺼 뒀어요: ${text.slice(0, 120)}` } : {}) };
    });
    for (const x of rows) if (x.old) Object.assign(x, { on: false, past: `${x.old.year}학년도 자료에만 있는 값이에요: ${x.old.values.join(' · ')}. 올해도 맞으면 켜세요.` });   // 작년 숫자·이름 (desk/oldvalues.py)
    const shifted = checkColumns(dm, rows, ops, r.note);
    if (fill && !String(job.question || '').trim()) for (const x of rows) {   // 부탁이 없는데 '선생님이 고쳐 달라고 한 곳'이라며 바꾼 것 (12-24 C7)
        if (x.said !== 'edit' || x.why) continue;
        Object.assign(x, { on: false, unasked: true, why: '부탁하지 않은 고침이라 꺼 뒀어요. 바꿔도 되면 켜세요.' });
    }
    const retry = left.length ? el('div.dock-put-left',
        el('span', left[0].r?.error ? `${parts.length}부분 가운데 ${left.length}부분을 못 읽었어요: ${left[0].r.error}` : `${parts.length}부분 가운데 ${left.length}부분은 아직 안 읽었어요.`),
        el('button.btn.small', { type: 'button', onclick: () => run(ctx) }, '남은 부분 마저 읽기')) : null;
    if (!rows.length && !ops.length) {
        clear(box, el('div.dock-note', fill ? '바꿀 곳을 찾지 못했어요. ' : '넣을 칸을 찾지 못했어요. ',
            r.note && r.note !== '넣을 곳을 찾지 못했어요.' ? noteText(plainNote(dm, r.note, new Set())) : (fill ? '' : '문서에서 넣을 칸을 누른 뒤 [칸에 넣기]를 써 보세요.')), retry, el('div.hwp-row', btn));
        scroll?.();
        return;
    }
    showCard(ctx, rows, ops, { note: r.note, cut: r.cut, model: results.find(x => x?.model)?.model, retry, shifted });
}

// 쓴 자료 칩: 엉뚱한 자료면 ✕ 로 빼고 [다시 채우기]. (다른 파일은 채팅창에 끌어 놓으면 그것부터 봄)
export function refRow(files, onDrop, left = 0) {
    if (!files) return null;
    const part = files.filter(f => f.total);   // 길어서 일부만 읽은 자료
    const chips = files.map(f => {
        const chip = el('span.dock-put-ref', { title: f.path }, el('span', f.name), onDrop && el('button', { type: 'button', title: '이 자료 빼기', 'aria-label': `${f.name} 빼기`,
            onclick: () => { chip.remove(); onDrop(f); } }, '✕'));
        return chip;
    });
    const row = el('div.dock-put-refs', el('span.small.muted', files.length ? '참고한 자료' : '업무 폴더에서 맞는 자료를 찾지 못했어요 · 파일을 채팅창에 끌어 놓으면 그 자료를 봐요'), chips);
    const notes = [part.length && el('div.dock-note', `자료가 길어 관계있는 곳만 읽었어요: ${part.map(f => `${f.name} (${f.total.toLocaleString()}자 가운데 ${f.sent.toLocaleString()}자)`).join(', ')}. 빠진 내용이 없는지 원본과 맞춰 보세요.`),
        left && el('div.dock-note', `학생 정보가 있을 수 있는 파일 ${left}개는 안 봤어요 · 쓰려면 채팅창에 끌어 놓으세요`)].filter(Boolean);
    return notes.length ? el('div', row, notes) : row;
}

// 확인할 점: 길면 앞부분만 보이고 펼치기 (12-24 C6: 22쪽 양식에서 2,300자)
function noteText(text) {
    if (text.length <= 160) return text;
    const at = Math.max(text.lastIndexOf('. ', 150), text.lastIndexOf(' / ', 150), 80) + 1;
    const rest = el('span', { hidden: true }, text.slice(at));
    const more = el('button.dock-copy', { type: 'button', onclick: () => { rest.hidden = false; more.remove(); } }, '더 보기');
    return el('span', text.slice(0, at), rest, more);
}

// 문서를 닫은 뒤 되살린 카드: 눌러도 안 되는 단추를 끄고 까닭을 적음 (12-24 C3)
const helperOf = new WeakMap();
export function retireCards(root) {
    for (const box of root.querySelectorAll('.dock-put')) {
        const h = helperOf.get(box);
        if (!h?.alive || h.alive() || box.dataset.old) continue;
        box.dataset.old = '1';
        box.querySelectorAll('button, input, textarea').forEach(x => { x.disabled = true; });
        box.prepend(el('div.dock-note.err', '지난 대화의 카드예요(그 문서를 닫았어요). 문서를 열고 아래 [🪄 양식 채우기]를 다시 눌러 주세요.'));
    }
}

function showCard(ctx, rows, ops, { note, cut, model, retry, shifted }) {
    const { helper, dm, rev, job, box, btn, scroll, fill } = ctx;
    const count = el('span', { role: 'status' });
    const go = el('button.btn.small.primary', { type: 'button' });
    const recount = () => {
        const n = rows.filter(x => x.on).length, m = ops.filter(o => o.on !== false).length;
        go.textContent = m ? `넣기 (${n}곳 · 표 고치기 ${m})` : `넣기 (${n}곳)`;
        go.disabled = !n && !m;
    };
    const planNow = () => ({ items: rows.filter(x => x.on).map(x => ({ id: x.id, text: x.text.replace(/\r/g, '') })), ops });
    // 채우는 사이 문서를 고쳤으면 지금 문서 자리로 옮김 (그사이 고치신 칸만 빠짐)
    const current = p => {
        if (rev == null || helper.rev?.() === rev) return { map: dm, plan: p, lost: 0 };
        const map = helper.docMap(), f = follow(dm, map);
        const items = p.items.filter(x => f.ids.has(x.id)).map(x => ({ ...x, id: f.ids.get(x.id) }));
        const moved = p.ops.map(o => (f.tables.has(o.table) ? { ...o, table: f.tables.get(o.table) } : { ...o, on: false }));
        const lostOps = p.ops.filter((o, i) => o.on !== false && moved[i].on === false).length;
        return { map, plan: { items, ops: moved }, lost: p.items.length - items.length + lostOps };
    };
    const table = ops.length ? opsSection({ previewPlan: (m, p) => { const c = current(p); return helper.previewPlan(c.map, c.plan); } }, dm, ops, { getPlan: planNow, onCount: recount }) : null;
    const list = putList(helper, dm, rows, typing => { if (!typing) recount(); table?.refresh(); });
    const picked = new Set(rows.map(x => x.id));
    go.onclick = () => {
        if (helper.alive && !helper.alive()) { retireCards(box.parentElement); return; }
        const { map, plan: p, lost } = current(planNow());
        const res = helper.applyPlan(map, p);
        if (res.closed) { retireCards(box.parentElement); return; }
        if (!res.done) { count.textContent = res.error ? `넣지 못했어요: ${res.error}` : lost ? '그사이 고치신 칸뿐이라 넣지 않았어요. [다시 채우기]를 눌러 주세요.' : '바뀐 게 없어요.'; return; }
        ctx.results.forEach(x => { if (x && !x.error) x.put = true; });
        if (p.items[0]) helper.showCell(map.entries[p.items[0].id - 1].key);
        const undo = undoButton(helper, res.rev, () => clear(done, el('span', '되돌렸어요.'), el('div.hwp-row', btn)));
        const m = p.ops.filter(o => o.on !== false).length;
        const what = [p.items.length && `${p.items.length}곳에 넣고`, m && `표를 ${m}가지 고쳤어요`].filter(Boolean).join(' ').replace(/넣고$/, '넣었어요');
        const check = fill ? 0 : p.items.filter(x => CHECK.test(x.text)).length;   // 양식 채우기는 아래 '남은 곳'에 자리까지
        const done = el('div.dock-put-done', el('span', `✅ ${what}.${lost ? ` 그사이 고치신 ${lost}곳은 그대로 뒀어요.` : ''}${check ? ` '(확인 필요)' ${check}곳은 직접 채워 주세요.` : ''} 저장은 편집기에서.`),
            res.fitted ? el('div.dock-note', `한 쪽보다 길어진 표 ${res.fitted}개는 한컴에서 아래가 잘리지 않게 다음 쪽으로 나뉘도록 바꿨어요.`) : null,
            fill ? leftNode(helper, doubtful(dm, rows, rows.filter(x => x.on)), only => { job.only = only; plan(helper, job); }) : null,
            el('div.hwp-row', undo, retry ? retry.querySelector('button') : null));
        clear(box, done);
        scroll?.();
    };
    recount();
    const kinds = Object.keys(KIND).map(k => [k, rows.filter(x => x.kind === k).length]).filter(([, n]) => n);
    const miss = fill && !retry ? leftovers(dm, rows) : [];
    clear(box,
        rows.length ? el('div.dock-put-title', fill ? `🪄 바꿀 곳 ${rows.length}곳` : `📝 넣을 곳 ${rows.length}곳`,
            el('span.small.muted', ` · ${fill && kinds.length > 1 ? kinds.map(([k, n]) => `${KIND[k]} ${n}`).join(' · ') : '글을 고치거나 체크를 끄고 넣어도 돼요'}`)) : null,
        fill ? refRow(job.files, f => { job.files = job.files.filter(x => x !== f); count.textContent = '뺐어요. [다시 채우기]를 누르면 그 자료 없이 채워요.'; }, job.left) : null,
        shifted ? el('div.dock-note.err', `칸이 밀렸거나 이름 칸을 덮어쓸 것 같은 ${shifted}곳은 꺼 뒀어요. 맞는지 보고 켜거나 [다시 채우기]를 눌러 주세요.`) : null,
        rows.length ? list : null,
        table?.node,
        note ? el('div.dock-note', el('span', '확인할 점: ', noteText(plainNote(dm, note, picked)))) : null,
        ...oldNames(dm, rows.filter(x => x.on)).slice(0, 3).map(o => el('div.dock-put-refs', el('span.small.muted', `옛 글 「${o.old}」이(가) ${o.left.length}곳에 남아 있어요`),
            o.left.slice(0, 4).map(e => el('button.dock-ref-chip', { type: 'button', title: e.text.slice(0, 200), onclick: () => helper.showCell(e.key) }, nameOf(dm, e, picked))))),
        rows.some(x => x.trimmed) ? el('div.dock-note.err', `글이 너무 길어 4,000자에서 자른 칸이 있어요: ${rows.filter(x => x.trimmed).map(x => x.name).join(', ')}`) : null,
        cut ? el('div.dock-note.err', "AI 답이 길어 끝이 잘렸을 수 있어요. 넣은 뒤 나오는 '남은 곳'에서 마저 채울 수 있어요.") : null,
        miss.length ? el('div.dock-put-refs', el('span.small.muted', `AI 가 안 고른 ○○·예시 표시 ${miss.length}곳`),
            miss.slice(0, 6).map(e => el('button.dock-ref-chip', { type: 'button', title: e.text.slice(0, 200), onclick: () => helper.showCell(e.key) }, nameOf(dm, e, picked)))) : null,
        retry,
        el('div.hwp-row.dock-put-go', go, btn, count),
        el('div.dock-note', `${model ? `${model} · ` : ''}AI 답은 틀릴 수 있어요 · 글자 모양은 그 칸 그대로, [↩ 되돌리기] 한 번으로 모두 돌아가요`));
    box.scrollIntoView({ block: 'start' });   // 긴 카드는 첫 줄부터 ([넣기] 줄은 아래에 붙어 늘 보임)
}

function undoButton(helper, rev, back) {
    const undo = el('button.btn.small', { type: 'button', onclick: () => {
        if (helper.alive && !helper.alive()) { undo.disabled = true; undo.textContent = '문서를 닫아 되돌릴 수 없어요 (판 기록에서)'; return; }
        if (helper.undoPut(rev)) back();
        else { undo.disabled = true; undo.textContent = '그 뒤에 고친 게 있어 편집기에서 Ctrl+Z 로'; }
    } }, '↩ 되돌리기');
    return undo;
}

// 문서 전체를 읽고 바꿀 곳 채우기 (선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것도 해", 12-22 예시 글·○○ 까지):
// 앞선 답 없이 바로 AI 에게 → 같은 미리보기 카드. node: 카드를 붙일 말풍선, attachments(): 채팅창에 붙인 파일, itemId: 온 쪽지·공문
export function fillBlanks({ helper, question = '', node, scroll, attachments, itemId = null, files = null }) {
    if (!helper?.cells || !helper?.applyPlan) return;
    const box = el('div.dock-put');
    const btn = el('button.btn.small', { type: 'button' }, '🪄 다시 채우기');
    const job = { question, box, btn, scroll, fill: true, attachments, itemId, files };
    btn.onclick = () => { job.only = null; plan(helper, job); };
    node.append(box);
    return plan(helper, job);
}

// 글이 하나도 없는 새 문서: 칸 고르기 없이 답을 기호 없는 글로 통째로 (가상 교사 점검 어-8, 선생님 12-08 '정할 것 C')
// 넣은 뒤 첫 줄·끝 줄·뺀 줄을 보여 주고, 체크를 바꾸면 그대로 다시 넣음 (12-24 3차 점검 A3: AI 가 선생님께 한 말이 첫 줄·파일 이름이 되거나 진짜 끝 줄이 빠졌음)
function putWhole(helper, answer, box, btn, scroll, off = null) {
    const res = helper.putBody(answer, off);   // 마크다운 그대로 — 편집기가 제목·본문·표로 나눔 (hwp/bodyput.js)
    if (!res.done) { clear(box, el('div.dock-note', res.error ? '넣지 못했어요.' : '넣을 본문 줄을 찾지 못했어요.'), el('div.hwp-row', btn)); return; }
    helper.showCell(res.key);
    const undo = undoButton(helper, res.rev, () => clear(box, el('span', '되돌렸어요.'), el('div.hwp-row', btn)));
    const on = res.edges.filter(e => e.on), said = el('div.dock-note.err', { hidden: true }, '넣은 뒤에 문서를 고치셔서 여기서는 못 바꿔요. 문서에서 직접 고쳐 주세요.');
    const line = e => {
        const check = el('input', { type: 'checkbox', checked: e.on });
        check.onchange = () => {
            if ((helper.alive && !helper.alive()) || (e.on && on.length < 2) || !helper.undoPut(res.rev)) { check.checked = e.on; check.disabled = true; said.hidden = false; return; }
            const next = new Set(res.off);
            if (e.on) next.add(e.i); else next.delete(e.i);
            putWhole(helper, answer, box, btn, scroll, next);
        };
        return el('label.check', { title: e.text }, check, el('span.small.muted', !e.on ? '뺀 줄' : e === on[0] ? '첫 줄' : '끝 줄'), el('span', e.text));
    };
    clear(box, el('div.dock-put-done', el('span', '✅ 문서에 넣었어요. 제목·글자 모양은 편집기에서 다듬고 저장하세요.'),
        res.cut ? el('div.dock-note', '⚠ AI 답이 중간에 끊겨 뒷부분이 없어요. 문서 끝을 확인해 주세요.') : '',
        res.edges.length ? el('div.dock-put-edges', { role: 'group', 'aria-label': '문서에 넣을 앞뒤 줄' },
            el('div.small.muted', 'AI 가 선생님께 한 말이면 체크를 끄세요. 체크한 줄만 문서에 들어가요.'), res.edges.map(line), said) : '',
        el('div.hwp-row', undo)));
    scroll?.();
}

export function bodyPutButton({ helper, answer, scroll }) {
    if (!helper?.putBody) return null;
    const box = el('div.dock-put');
    const btn = el('button.btn.small.primary', { type: 'button', title: `이 답의 제목·본문·표를 '${helper.docName}' 에 넣어요 (AI 가 선생님께 한 말은 빼고, 뺀 줄을 보여 줘요)` }, '📝 빈 문서에 넣기');
    btn.onclick = () => putWhole(helper, answer, box, btn, scroll);
    box.append(el('div.hwp-row', btn));
    return box;
}
