// 0.6.171 AI 답을 열린 한글 문서 칸에 바로 넣기 (선생님 "이 내용을 바로 입력하는 기능도 구현하고싶어").
// '지금 문서 같이 보내기'로 물은 답 아래 [📝 문서에 넣기] → AI 가 넣을 칸·글을 골라 이 말풍선 안 카드로 미리 보여 줌
// → 글을 그 자리에서 고치고 칸마다 켜고 끔 → [넣기] 한 번에 여러 칸(글자·문단 모양 그대로) → [↩ 되돌리기].
// 칸 지도는 web/js/hwp/docput.js, 서버는 desk/docput.py (데스크 AI 설정 하나, 외부면 학생 이름 가림).
import { api } from './api.js';
import { el, clear } from './ui.js';
import { cellMapText } from './hwp/docput.js';
import { mapText, whereOf } from './hwp/tableplan.js';
import { opsSection } from './aidock-tableops.js';

const where = c => (c.table ? whereOf(c) : [c.head, c.top].filter(Boolean).join(' · ') || c.label || `칸 ${c.id}`);
// 표 모양을 바꾸라는 말이면 답을 받자마자 미리보기 카드까지 (넣기는 선생님이 카드에서 누름) — 2026-12-15 "AI가 표 양식도 수정할 수 있게해"
export const TABLE_ASK = /(줄|행|열)[^\n]{0,10}(넣|추가|늘|지우|삭제|없애)|(칸|셀)[^\n]{0,10}(추가|늘려|지우|삭제|없애|합치|합쳐|병합|나누|나눠|분할)|테두리|배경색|칸 너비|줄 높이|표 (모양|양식)/;

function fit(area) { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight + 2, 260)}px`; }

// helper: 편집기(aidock setDockHelper) — cells()·putMany()·undoPut()·showCell() 가 있어야 함
export function docPutButton({ helper, question, answer, scroll }) {
    if (!helper?.cells || !helper?.putMany) return null;
    const box = el('div.dock-put');
    const btn = el('button.btn.small.primary', { type: 'button', title: `AI 가 이 답을 '${helper.docName}' 의 알맞은 칸에 나눠 넣을 곳을 골라 미리 보여 줘요` }, '📝 여러 칸에 나눠 넣기');
    btn.onclick = () => plan(helper, { question, answer, box, btn, scroll });
    box.append(el('div.hwp-row', btn));
    if (helper.docMap && TABLE_ASK.test(String(question || ''))) setTimeout(() => btn.isConnected && !btn.disabled && btn.click(), 0);
    return box;
}

async function plan(helper, { question, answer, box, btn, scroll, fill = false }) {
    // 표 모양 그대로 지도(표 이름·줄마다 칸·표 안의 표, hwp/tableplan.js) — 없는 편집기는 옛 칸 목록
    let dm = null;
    try { dm = helper.docMap ? helper.docMap() : null; } catch { dm = null; }
    const map = dm ? dm.entries : helper.cells();
    if (!map.length) { clear(box, el('div.dock-note', '문서 칸을 아직 읽는 중이에요. 잠시 뒤 다시 눌러 주세요.'), el('div.hwp-row', btn)); return; }
    const again = fill ? '🪄 다시 채우기' : '📝 다시 찾기';
    btn.disabled = true;
    btn.textContent = fill ? '문서를 읽고 빈칸 채우는 중…' : '넣을 칸 찾는 중…';
    let r;
    try {
        const base = { question, doc: helper.docName, cells: dm ? mapText(dm) : cellMapText(map), ids: map.map(c => c.id), tables: dm ? dm.tables.map(t => t.name) : [] };
        r = await api.post('/api/ai/docput', fill ? { ...base, mode: 'fill', doc_text: String(helper.docText?.() || '') } : { ...base, answer });
    } catch (e) {
        btn.disabled = false;
        btn.textContent = again;
        clear(box, el('div.dock-note.err', e.message || String(e)), el('div.hwp-row', btn));
        scroll?.();
        return;
    }
    const byId = new Map(map.map(c => [c.id, c]));
    const rows = r.items.map(it => ({ ...it, cell: byId.get(it.id), on: true })).filter(x => x.cell);
    const ops = dm ? (r.ops || []).map(o => ({ ...o, on: true })) : [];
    btn.disabled = false;
    btn.textContent = again;
    if (!rows.length && !ops.length) {
        clear(box, el('div.dock-note', fill ? '채울 빈칸을 찾지 못했어요. ' : '넣을 칸을 찾지 못했어요. ',
            r.note || (fill ? '' : '문서에서 넣을 칸을 누른 뒤 [칸에 넣기]를 써 보세요.')), el('div.hwp-row', btn));
        scroll?.();
        return;
    }
    showCard(helper, rows, { box, btn, note: r.note, model: r.model, scroll, fill, dm, ops, rev: helper.rev?.() });
}

function showCard(helper, rows, { box, btn, note, model, scroll, fill, dm, ops = [], rev }) {
    const count = el('span');
    const go = el('button.btn.small.primary', { type: 'button' });
    const recount = () => {
        const n = rows.filter(x => x.on).length, m = ops.filter(o => o.on !== false).length;
        go.textContent = m ? `넣기 (${n}칸 · 표 고치기 ${m})` : `넣기 (${n}칸)`;
        go.disabled = !n && !m;
    };
    const planNow = () => ({ items: rows.filter(x => x.on).map(x => ({ id: x.id, text: x.text.replace(/\r/g, '') })), ops });
    const table = ops.length ? opsSection(helper, dm, ops, { getPlan: planNow, onCount: recount }) : null;
    const list = el('div.dock-put-list', rows.map(x => {
        const area = el('textarea.dock-put-text', { rows: 2, value: x.text, oninput: () => { x.text = area.value; fit(area); table?.refresh(); } });
        const chk = el('input', { type: 'checkbox', checked: true, onchange: () => { x.on = chk.checked; item.classList.toggle('off', !x.on); recount(); table?.refresh(); } });
        const item = el('div.dock-put-item',
            el('div.dock-put-head', el('label.check', chk, el('b', where(x.cell))),
                el('button.dock-copy', { type: 'button', title: '문서에서 이 칸 보기', onclick: () => helper.showCell(x.cell.key) }, '칸 보기')),
            x.cell.text.trim() ? el('div.dock-put-old', { title: x.cell.text }, '지금: ', x.cell.text.replace(/\n/g, ' / ')) : el('div.dock-put-old', '지금: (빈칸)'),
            area);
        requestAnimationFrame(() => fit(area));
        return item;
    }));
    go.onclick = () => {
        const items = rows.filter(x => x.on).map(x => ({ key: x.cell.key, text: x.text.replace(/\r/g, '') }));
        let res;
        if (dm && helper.applyPlan) {
            if (rev != null && helper.rev?.() !== rev) { count.textContent = '그사이 문서가 바뀌었어요. [다시 찾기]를 눌러 주세요.'; return; }
            res = helper.applyPlan(dm, planNow());
            if (!res.done) { count.textContent = res.error ? `넣지 못했어요: ${res.error}` : '바뀐 게 없어요.'; return; }
        } else {
            res = helper.putMany(items);
            if (!res.done) {
                count.textContent = res.error ? '넣지 못했어요.' : res.missing ? '문서가 바뀌어 칸을 못 찾았어요. [다시 찾기]를 눌러 주세요.' : '이미 같은 글이 들어 있어요.';
                return;
            }
        }
        if (items[0]) helper.showCell(items[0].key);
        const undo = el('button.btn.small', { type: 'button', onclick: () => {
            if (helper.undoPut(res.rev)) { clear(done, el('span', '되돌렸어요.'), el('div.hwp-row', btn)); }
            else { undo.disabled = true; undo.textContent = '그 뒤에 고친 게 있어 편집기에서 Ctrl+Z 로'; }
        } }, '↩ 되돌리기');
        const m = ops.filter(o => o.on !== false).length;
        const what = [items.length && `${items.length}칸에 넣고`, m && `표를 ${m}가지 고쳤어요`].filter(Boolean).join(' ').replace(/넣고$/, '넣었어요');
        const done = el('div.dock-put-done', el('span', `✅ ${dm ? what : `${res.done}칸에 넣었어요`}${res.missing ? ` (${res.missing}칸은 못 찾음)` : ''}. 저장은 편집기에서.`), el('div.hwp-row', undo));
        clear(box, done);
        scroll?.();
    };
    recount();
    clear(box,
        rows.length ? el('div.dock-put-title', `${fill ? '🪄' : '📝'} ${helper.docName} 에 ${fill ? '채울 빈칸' : '넣을 곳'} ${rows.length}칸`, el('span.small.muted', ' · 글을 고치거나 체크를 끄고 넣어도 돼요')) : null,
        rows.length ? list : null,
        table?.node,
        note ? el('div.dock-note', `확인할 점: ${note}`) : null,
        el('div.hwp-row', go, btn, count),
        el('div.dock-note', `${model ? `${model} · ` : ''}글자 모양·글머리는 그 칸 것 그대로 · ${ops.length ? '칸 글과 표 고치기를 한 번에 넣고 ' : ''}넣은 뒤 [↩ 되돌리기] 한 번으로 모두 돌아감`));
    scroll?.();
}

// 문서 전체를 읽고 빈칸 모두 채우기 (선생님 12-08 "문서가 있어도 전체 내용을 파악한 다음 빈칸을 적절히 채우는 것도 해"):
// 앞선 답 없이 바로 AI 에게 → 같은 미리보기 카드. node: 카드를 붙일 말풍선
export function fillBlanks({ helper, question = '', node, scroll }) {
    if (!helper?.cells || !helper?.putMany) return;
    const box = el('div.dock-put');
    const btn = el('button.btn.small.primary', { type: 'button' }, '🪄 다시 채우기');
    btn.onclick = () => plan(helper, { question, box, btn, scroll, fill: true });
    node.append(box);
    return plan(helper, { question, box, btn, scroll, fill: true });
}

// 글이 하나도 없는 새 문서: 칸 고르기 없이 답을 기호 없는 글로 통째로 (가상 교사 점검 어-8, 선생님 12-08 '정할 것 C')
function putWhole(helper, answer, box, btn, scroll) {
    const res = helper.putBody(answer);   // 마크다운 그대로 — 편집기가 제목·본문·표로 나눔 (hwp/bodyput.js)
    if (!res.done) { clear(box, el('div.dock-note', res.error ? '넣지 못했어요.' : '넣을 본문 줄을 찾지 못했어요.'), el('div.hwp-row', btn)); return; }
    helper.showCell(res.key);
    const undo = el('button.btn.small', { type: 'button', onclick: () => {
        if (helper.undoPut(res.rev)) clear(box, el('span', '되돌렸어요.'), el('div.hwp-row', btn));
        else { undo.disabled = true; undo.textContent = '그 뒤에 고친 게 있어 편집기에서 Ctrl+Z 로'; }
    } }, '↩ 되돌리기');
    clear(box, el('div.dock-put-done', el('span', '✅ 문서에 넣었어요. 제목·글자 모양은 편집기에서 다듬고 저장하세요.'), el('div.hwp-row', undo)));
    scroll?.();
}

export function bodyPutButton({ helper, answer, scroll }) {
    if (!helper?.putBody) return null;
    const box = el('div.dock-put');
    const btn = el('button.btn.small.primary', { type: 'button', title: `이 답의 제목·본문·표를 '${helper.docName}' 에 넣어요 (AI 인사말·참고 줄은 빼요)` }, '📝 빈 문서에 넣기');
    btn.onclick = () => putWhole(helper, answer, box, btn, scroll);
    box.append(el('div.hwp-row', btn));
    return box;
}

// 자료로 새 문서 만들기(docmake.js): 누르지 않아도 바로 넣고 [↩ 되돌리기] 를 보여 줌
export function writeInto({ helper, answer, scroll }) {
    const box = bodyPutButton({ helper, answer, scroll });
    box?.querySelector('button')?.click();
    return box || '';
}
