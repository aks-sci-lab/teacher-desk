// 🧾 품의 칸 (에듀파인 품의 E1a 2026-12-09 → EF0 2026-12-11 '에듀파인' 메뉴 화면 안 칸으로 옮김, 떠 있는 창은 없앰).
// 선생님 12-11 "품의만 할게 아니라 에듀파인 연동 기능을 따로" → 화면 틀·일 목록은 edufine.js, 이 파일은 고른 품의 하나를 그림.
// - 위: 단계 띠(모으기 → 엑셀 → 넣기 → 결재 → 검수), 품의 제목·예산·언제까지. 왼쪽: 물건 카드(품명·규격·수량 [−][+]·단가·금액·출처 칩·✕), 끌어서 순서 바꾸기.
// - 오른쪽: 개요(본문) 칸 + 바이트 수(에듀파인 개요 칸은 300바이트 안팎에서 잘린다고 함, 학교 PC 에서 잴 때까지 한글 3바이트로 셈).
// - 아래 줄: 합계(배송비는 판매처마다 한 번) · 주 단추 [📤 에듀파인 엑셀 받기](품목 [파일] 올리기 양식) · [📋 표 복사].
// - 엑셀·한글 표를 칸 위에서 Ctrl+V 하거나 [엑셀 표 붙여 넣기] → 읽은 줄 미리 보기 → [N개 담기].
// - 출처 칩은 선생님 평소 크롬 새 탭으로 엶(/api/pumui/open). 데스크는 쇼핑몰에 접속하지 않음.
// 에듀파인에 넣기는 확장 단추로만(E3). 저장·결재는 늘 선생님이 누름.
import { api } from '../api.js';
import { askConfirm, el, clear, toast, guarded, modal, download } from '../ui.js';
import { icon } from '../icons.js';
import { josa } from '../josa.js';

let st = null;            // 서버가 준 지금 품의 {draft, items, sum}
let parts = null;         // 다시 그릴 곳들
let watch = 0;            // 칸이 보이는 동안 바깥(확장 Alt+클릭·팝업)에서 담긴 물건 살피기
let onChange = null;      // 에듀파인 화면 왼쪽 목록에 알림(제목·물건 수·합계가 바뀜)

// 에듀파인 개요 칸 바이트(한글 3바이트, 학교 PC 에서 잴 때까지 — 12-11 계획 EF0)
export const BYTE_LIMIT = 300;
export const byteLen = s => new TextEncoder().encode(String(s || '')).length;

const LOCKED = ['approval', 'inspect', 'done'];   // 결재 올린 뒤 (desk/pumui.py LOCKED 와 같게)

const won = n => `${Number(n || 0).toLocaleString('ko-KR')}원`;
const num = v => {
    const s = String(v ?? '').replace(/[,\s원]/g, '');
    const m = s.match(/^(\d+(?:\.\d+)?)(만)?/);
    return m ? Math.round(parseFloat(m[1]) * (m[2] ? 10000 : 1)) : 0;
};

async function load() {
    setState(await api.get('/api/pumui'));
    draw();
}

function setState(r) {
    st = { draft: r.draft, items: r.items, sum: r.sum };
    onChange?.(st);
}

// 창을 연 채 쇼핑몰에서 담으면(확장) 창을 닫았다 열어야 보이던 것 고침(선생님 12-10).
// 3초마다 지문(번호·판·합계)만 견줘 바뀌었을 때만 다시 그림. 창이 안 보이면 쉬고, 물건 칸을 쓰는 중이면 다음 번에.
const sameView = (a, b) => ['fp', 'stage', 'edufine_at'].every(k => a[k] === b[k]);   // 단계만 바뀐 것(확장이 '넣음'으로 적음)도 (12-28)
async function refresh() {
    if (!parts || document.hidden || !st || !parts.root.isConnected || !parts.root.offsetParent) return;   // 다른 메뉴를 보는 동안은 묻지 않음
    const r = await api.get('/api/pumui').catch(() => null);
    if (!r || !parts || sameView(r.draft, st.draft)) return;
    const a = document.activeElement;
    if (a && parts.list.contains(a) && a.matches('input, textarea')) return;
    const before = st.items.length, was = st.draft, other = r.draft.id !== was.id;
    const typing = other && ['title', 'budget', 'summary', 'due'].find(k => parts[k] === a);
    if (typing && a.value !== (was[typing] || (typing === 'due' && was.due_default) || '')) await api.patch('/api/pumui', { id: was.id, [typing]: a.value });   // 쓰던 글은 앞 품의에
    setState(r);
    for (const k of ['title', 'budget', 'summary', 'due']) {
        if (document.activeElement === parts[k] && !other) continue;   // 새 품의로 바뀌었으면 커서가 있어도 새로 채움 (12-28)
        parts[k].value = k === 'due' ? (st.draft.due || st.draft.due_default || '') : (st.draft[k] || '');
    }
    drawBytes();
    drawList();
    drawSum();
    if (other) toast(`앞 품의는 '${was.stage_name}' 단계라 그대로 두고, 새 품의에 담았어요`, 'info', 6000);
    else if (st.items.length > before) toast(`🧾 물건 ${st.items.length - before}개가 새로 담겼어요`, 'info', 3000);
}

// 칸 하나 고치기: 목록을 통째로 다시 그리지 않고(쓰던 칸 초점 유지) 그 줄 금액·합계만
async function patchItem(id, data, row) {
    const r = await api.patch(`/api/pumui/items/${id}`, data);
    setState(r);
    const it = st.items.find(x => x.id === id);
    if (row && it) {
        row.querySelector('.pm-amt').textContent = won(it.amount);
        row.classList.toggle('old', !!it.old);
    }
    drawSum();
}

function field(cls, value, ph, onSave, { numeric = false, label = '' } = {}) {
    const inp = el(`input.${cls}`, { type: 'text', value: numeric ? (value ? Number(value).toLocaleString('ko-KR') : '') : (value || ''),
        placeholder: ph, 'aria-label': label || ph, inputMode: numeric ? 'numeric' : undefined, autocomplete: 'off' });
    let was = inp.value;
    const save = guarded(async () => {
        if (inp.value === was) return;
        was = inp.value;
        await onSave(numeric ? num(inp.value) : inp.value.trim());
        if (numeric) { inp.value = num(inp.value) ? num(inp.value).toLocaleString('ko-KR') : ''; was = inp.value; }
    });
    inp.addEventListener('change', save);
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
    return inp;
}

function sellerChip(it) {
    if (!it.url && !it.seller) return null;
    if (!it.url) return el('span.pm-src', { title: '판매처' }, it.seller);
    return el('button.pm-src.link', { type: 'button', title: `${it.url}\n평소 크롬 새 탭으로 열기`,
        onclick: guarded(async () => { await api.post('/api/pumui/open', { url: it.url }); toast('평소 크롬에 열었어요'); }) },
        it.seller || '링크', ' ↗');
}

function itemRow(it, i) {
    const row = el('li.pm-item', { dataset: { id: it.id } });
    row.classList.toggle('old', !!it.old);
    const qty = el('input.pm-qty-n', { type: 'text', inputMode: 'numeric', value: String(it.qty), 'aria-label': '수량', autocomplete: 'off' });
    qty.addEventListener('focus', () => qty.select());
    qty.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); qty.blur(); } });
    qty.addEventListener('change', guarded(async () => {
        const n = num(qty.value);
        qty.value = String(n >= 1 ? n : it.qty);
        if (n < 1) return toast('수량은 1부터 적어 주세요', 'error');
        if (n === it.qty) return;
        it.qty = n;
        await patchItem(it.id, { qty: n }, row);
    }));
    const step = d => guarded(async () => {
        const n = Math.max(1, it.qty + d);
        if (n === it.qty) return;
        it.qty = n; qty.value = String(n);
        await patchItem(it.id, { qty: n }, row);
    });
    const grip = el('span.pm-grip', { title: '끌어서 순서 바꾸기', draggable: 'true', 'aria-hidden': 'true' }, '⋮⋮');
    grip.addEventListener('dragstart', e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/x-pumui', String(it.id)); row.classList.add('dragging'); });
    grip.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.addEventListener('dragover', e => {
        if (![...e.dataTransfer.types].includes('text/x-pumui')) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        row.classList.toggle('drop-before', e.clientY < r.top + r.height / 2);
        row.classList.toggle('drop-after', e.clientY >= r.top + r.height / 2);
    });
    row.addEventListener('dragleave', () => row.classList.remove('drop-before', 'drop-after'));
    row.addEventListener('drop', guarded(async e => {
        const before = row.classList.contains('drop-before');
        row.classList.remove('drop-before', 'drop-after');
        const id = Number(e.dataTransfer.getData('text/x-pumui'));
        if (!id || id === it.id) return;
        e.preventDefault();
        const others = st.items.filter(x => x.id !== id);
        const at = others.findIndex(x => x.id === it.id) + (before ? 0 : 1);
        const prev = others[at - 1]?.sort, next = others[at]?.sort;
        const sort = prev == null ? (next ?? 1) - 1 : next == null ? prev + 1 : (prev + next) / 2;
        setState(await api.patch(`/api/pumui/items/${id}`, { sort }));
        drawList();
    }));
    const del = el('button.pm-del', { type: 'button', title: '이 물건 빼기', 'aria-label': '빼기',
        onclick: guarded(async () => {
            setState(await api.patch(`/api/pumui/items/${it.id}`, { deleted: true }));
            draw();
            toast(`${josa(`'${it.name}'`, '을')} 뺐어요`, 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
                setState(await api.patch(`/api/pumui/items/${it.id}`, { deleted: false }));
                draw();
            }) } });
        }) }, '✕');
    row.append(
        grip,
        el('span.pm-no', String(i + 1)),
        el('div.pm-main',
            field('pm-name', it.name, '품명', v => (v ? patchItem(it.id, { name: v }, row) : toast('품명은 비울 수 없어요', 'error'))),
            el('div.pm-sub',
                field('pm-spec', it.spec, '규격·옵션', v => patchItem(it.id, { spec: v }, row)),
                sellerChip(it),
                it.old ? el('span.pm-oldtag', { title: '가격은 담은 때 기준이에요. 원래 페이지에서 다시 확인해 주세요' }, '가격 7일 지남') : null)),
        el('div.pm-qtys', el('div.pm-qty', { title: '수량' },
            el('button.pm-step', { type: 'button', 'aria-label': '하나 줄이기', onclick: step(-1) }, '−'),
            qty,
            el('button.pm-step', { type: 'button', 'aria-label': '하나 늘리기', onclick: step(1) }, '+')),
            field('pm-unit', it.unit, '단위', v => patchItem(it.id, { unit: v }, row), { label: '단위 (개·박스·권)' })),
        el('label.pm-price', el('span', '단가'), field('pm-price-in', it.price, '0', v => patchItem(it.id, { price: v }, row), { numeric: true, label: '단가' })),
        el('label.pm-ship', el('span', '배송비'), field('pm-ship-in', it.ship, '0', v => patchItem(it.id, { ship: v }, row), { numeric: true, label: '배송비' })),
        el('span.pm-amt', won(it.amount)),
        del);
    return row;
}

function addForm() {
    const name = el('input.pm-name', { type: 'text', placeholder: '품명 (예: 비커 500mL)', 'aria-label': '새 물건 품명', autocomplete: 'off' });
    const spec = el('input', { type: 'text', placeholder: '규격', 'aria-label': '새 물건 규격', autocomplete: 'off' });
    const qty = el('input.pm-n', { type: 'text', inputMode: 'numeric', placeholder: '수량', 'aria-label': '새 물건 수량', value: '1' });
    const price = el('input.pm-n', { type: 'text', inputMode: 'numeric', placeholder: '단가', 'aria-label': '새 물건 단가' });
    const url = el('input', { type: 'url', placeholder: '링크 (있으면)', 'aria-label': '새 물건 링크', autocomplete: 'off' });
    const go = guarded(async () => {
        if (!name.value.trim()) { name.focus(); return toast('품명을 적어 주세요'); }
        const locked = LOCKED.includes(st.draft.stage);   // 결재 올린 금액이 바뀌지 않게
        if (locked && !await askConfirm({ title: '새 품의에 담을까요?', ok: '새 품의에 담기', cancel: '그만두기',
            message: `이 품의는 '${st.draft.stage_name}' 단계라 물건을 더하지 않아요. 이 품의는 그대로 두고 새 품의를 열어 담아요.` })) return;
        const r = await api.post('/api/pumui/items', { name: name.value, spec: spec.value, qty: num(qty.value) || 1, price: num(price.value), url: url.value.trim(), fresh: locked });
        setState(r);
        if (r.started) { draw(); toast('새 품의를 시작해 담았어요. 앞 품의는 그대로 있어요'); } else { drawList(); drawSum(); }
        name.value = spec.value = price.value = url.value = ''; qty.value = '1';
        name.focus();
    });
    const box = el('div.pm-add', name, spec, qty, price, url, el('button.btn.small', { type: 'button', onclick: go }, '＋ 담기'));
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.tagName === 'INPUT') { e.preventDefault(); go(); } });
    return box;
}

// 엑셀·한글 표 붙여 넣기: 읽은 줄을 먼저 보여 주고 [N개 담기]
// 뺀 줄은 까닭과 함께 보여 주고, 어느 칸이 품명·수량·단가인지 모르면 짐작하지 않고 고르게 함 (12-24 기능 검증)
// fresh: 쪽지 표에서 왔음 → 지금 품의가 이미 넣은·결재 올린 것이면 새 품의에 담음(서버가 정함)
async function openPaste(text = '', { fresh = false } = {}) {
    const ta = el('textarea.pm-paste', { rows: 6, placeholder: '엑셀·한글·견적서 표를 복사해 여기에 붙여 넣으세요 (Ctrl+V)\n품명·규격·수량·단가 칸이 있으면 알아서 맞춰요', value: text });
    const prev = el('div.pm-prev');
    const okBtn = el('button.btn.primary', { type: 'button', disabled: true }, '담기');
    let rows = [], stage = '', pick = {}, asked = [], seq = 0;
    const read = guarded(async () => {
        const mine = ++seq;
        rows = [];
        okBtn.disabled = true;
        if (!ta.value.trim()) { clear(prev); okBtn.disabled = true; okBtn.textContent = '담기'; return; }
        let r;
        try {
            r = await api.post('/api/pumui/paste', { text: ta.value, preview: true, fresh, pick });
        } catch (e) {
            if (mine === seq) clear(prev, el('p.muted', e.message));
            return;
        }
        if (mine !== seq) return;   // 그 사이 글이나 칸을 바꿈
        rows = r.rows;
        stage = r.fresh;
        for (const a of r.ask) if (!asked.some(x => x.f === a.f)) asked.push(a);
        const need = r.ask.length > 0;
        clear(prev, asked.length ? el('div.pm-ask', el('p', el('b', '확인이 필요해요. '), '표의 어느 칸인지 골라 주세요'),
            el('div.pm-ask-row', ...asked.map(({ f, label }) => {
                const sel = el('select', { 'aria-label': `${label} 칸`, onchange: () => { pick = { ...pick, [f]: Number(sel.value) }; read(); } },
                    f in pick ? null : el('option', { value: '', selected: true, disabled: true }, '고르기'),
                    ...r.cols.map(c => el('option', { value: String(c.i), selected: pick[f] === c.i }, c.name)),
                    f === 'name' ? null : el('option', { value: '-1', selected: pick[f] === -1 }, f === 'qty' ? '없음 (모두 1개)' : '없음 (나중에 적기)'));
                return el('label', label, sel);
            }))) : null,
        ...r.warn.map(w => el('p.pm-warn', w)),
        need ? null : stage ? el('p.hint', `지금 품의는 '${stage}' 단계라 새 품의에 담아요`) : null, need || !rows.length ? null : el('table.pm-prev-t',
            el('thead', el('tr', ...['품명', '규격', '수량', '단가', '금액'].map(h => el('th', h)))),
            el('tbody', ...rows.map(r => el('tr', el('td', r.name), el('td', r.spec), el('td.n', String(r.qty)),
                el('td.n', r.price ? won(r.price) : el('span.warn', '단가 없음')), el('td.n', won(r.qty * r.price), r.check ? el('div.warn', r.check) : null)))),
            el('tfoot', el('tr', el('td', { colSpan: 4 }, '합계'), el('td.n', won(rows.reduce((s, x) => s + x.qty * x.price, 0)))))),
        r.skipped.length && !need ? el('div.pm-skip', el('b', `담지 않는 줄 ${r.skipped.length}개`),
            el('ul', ...r.skipped.map(x => el('li', `${x.text} `, el('span.muted', `(${x.why})`))))) : null);
        okBtn.disabled = need || !rows.length;
        okBtn.textContent = need ? '담기' : `${rows.length}개 담기`;
    });
    ta.addEventListener('input', () => { clearTimeout(ta._t); pick = {}; asked = []; okBtn.disabled = true; ta._t = setTimeout(read, 250); });
    const m = modal({ title: '엑셀 표 붙여 넣기', body: el('div.pm-paste-box', ta, prev),
        foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'), okBtn] });
    okBtn.onclick = guarded(async () => {
        const r = await api.post('/api/pumui/paste', { text: ta.value, fresh, pick });
        setState(r);
        m.close();
        draw();
        toast(r.started ? `새 품의를 시작해 ${r.added.length}개를 담았어요. 앞 품의는 그대로 있어요` : `${r.added.length}개를 담았어요`);
    });
    if (text) read(); else setTimeout(() => ta.focus(), 50);
}

function drawList() {
    const { list } = parts;
    if (!st.items.length) {
        clear(list, el('li.pm-empty', el('b', '아직 담은 물건이 없어요'),
            el('span', '아래 칸에 품명을 적거나, 엑셀 표를 복사해 이 칸에서 Ctrl+V 하세요')));
        return;
    }
    clear(list, ...st.items.map(itemRow));
}

function drawSum() {
    const s = st.sum;
    const ships = s.ships.length ? s.ships.map(x => `${x.seller || x.item || '?'} ${won(x.ship)}`).join(' · ') : '';
    clear(parts.sum,
        el('span', `물건 ${st.items.length}개`),
        el('span', '물건 값 ', el('b', won(s.sub))),
        el('span', { title: ships ? `판매처마다 한 번: ${ships}` : '' }, '배송비 ', el('b', won(s.ship))),
        el('span.pm-total', '합계 ', el('b', won(s.total))),
        s.left ? (s.over ? el('span.pm-note.warn', { title: '예산 칸에 적은 남은 금액과 견줬어요' }, `남은 예산 ${won(s.left)}보다 ${won(s.over)} 많아요`)
            : el('span', { title: '예산 칸에 적은 남은 금액과 견줬어요' }, `남은 예산 ${won(s.left)} 안`)) : '',
        st.draft.xlsx_stale ? el('span.pm-note.warn', { title: st.draft.xlsx_name }, '엑셀을 받은 뒤 고쳤어요 · 에듀파인 엑셀을 다시 받아 주세요') : '',
        st.draft.edufine_at ? el('span.pm-note.ok', `에듀파인에 넣음 ${st.draft.edufine_at.slice(5, 16).replace('-', '/')}`) : '');
    drawSteps();
}

// 단계 띠(EF1): 품의 stage 칸으로. '에듀파인에 넣음'은 넣기 카드가 끝나면 저절로, 결재·검수는 기안기·결재가 크롬 밖이라
// 선생님이 띠 끝 단추로 옮김(알림에 되돌리기). 모으기·엑셀은 담은 물건·받은 엑셀로 짐작.
const STAGE_ORDER = ['write', 'inserted', 'approval', 'inspect', 'done'];
const NEXT = {   // 지금 단계 → [단추 이름, 옮길 단계, 알림]
    write: ['결재 올렸어요', 'approval', '결재 올림으로 옮겼어요'],
    inserted: ['결재 올렸어요', 'approval', '결재 올림으로 옮겼어요'],
    approval: ['결재 끝 · 검수로', 'inspect', '검수 단계로 옮겼어요'],
    inspect: ['검수 끝 · 끝냄', 'done', "끝냈어요. 왼쪽 '끝낸 일'에서 다시 열 수 있어요"],
};
function drawSteps() {
    const d = st.draft;
    const at = Math.max(0, STAGE_ORDER.indexOf(d.stage || 'write'));
    const xlsxOk = !!d.xlsx_name && !d.xlsx_stale;
    const done = [st.items.length > 0 || at >= 1, xlsxOk || at >= 1, at >= 1, at >= 3, at >= 4];
    const names = ['물건 모으기', '에듀파인 엑셀', '에듀파인에 넣기', at === 2 ? '결재 올림' : '결재', '검수'];
    let now = done.indexOf(false);
    if (at === 2) now = 3;
    const nx = d.stage === 'done' ? ['다시 진행 중으로', d.edufine_at ? 'inserted' : 'write', '다시 진행 중으로 옮겼어요'] : NEXT[d.stage || 'write'];
    clear(parts.steps,
        ...names.map((n, i) => el(`span.pm-step-i${done[i] ? '.done' : i === now ? '.now' : ''}`,
            { 'aria-current': i === now ? 'step' : undefined }, done[i] ? `✓ ${n}` : n)),
        nx ? el('button.btn.small.ghost.pm-stage-btn', { type: 'button', title: '에듀파인·결재는 데스크가 볼 수 없어 직접 눌러 옮겨요',
            onclick: guarded(() => moveStage(nx[1], nx[2])) }, nx[0]) : null);
}

async function moveStage(stage, msg) {
    const r = await api.post('/api/edufine/pumui/stage', { id: st.draft.id, stage });
    setState(r); drawSum();
    const id = st.draft.id;
    toast(msg, 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
        setState(await api.post('/api/edufine/pumui/stage', { id, stage: r.prev })); drawSum();
    }) } });
}

// 왼쪽 목록에서 다른 품의를 고름(EF1): 그 품의가 확장 담기·넣기 대상이 됨
export async function selectPumui(id) {
    setState(await api.post('/api/edufine/pumui/select', { id }));
    draw();
}

function drawBytes() {
    const n = byteLen(parts.summary.value);
    parts.bytes.textContent = `${n} / ${BYTE_LIMIT}바이트`;
    parts.bytes.classList.toggle('over', n > BYTE_LIMIT);
    parts.bytes.title = n > BYTE_LIMIT ? '에듀파인 개요 칸에서 뒷부분이 잘릴 수 있어요(한글 한 글자 = 3바이트로 셈)' : '한글 한 글자 = 3바이트로 셈';
}

function draw() {
    if (!parts) return;
    parts.title.value = st.draft.title || '';
    parts.budget.value = st.draft.budget || '';
    parts.due.value = st.draft.due || st.draft.due_default || '';
    parts.summary.value = st.draft.summary || '';
    drawBytes();
    drawList();
    drawSum();
}

const saveDraft = key => guarded(async e => {
    const v = e.target.value;
    if ((st.draft[key] || '') === v) return;
    setState(await api.patch('/api/pumui', { id: st.draft.id, [key]: v }));
    drawSum();
});

function build() {
    const title = el('input.pm-title', { type: 'text', placeholder: '품의 제목 (예: 과학실 실험 물품 구입)', 'aria-label': '품의 제목', maxLength: 200 });
    const budget = el('input.pm-budget', { type: 'text', placeholder: '예산 (세부사업·남은 금액, 예: 도서구입 잔액 60,000원)', 'aria-label': '예산', maxLength: 200 });
    const summary = el('textarea.pm-summary', { placeholder: '개요 (본문)\n예) 1. 관련: ○○고등학교-1234(2026. 3. 2.)\n2. 과학 실험 수업에 필요한 물품을 다음과 같이 구입하고자 합니다.', 'aria-label': '개요', maxLength: 4000 });
    title.addEventListener('change', saveDraft('title'));
    budget.addEventListener('change', saveDraft('budget'));
    // 에듀파인 완료요구일자(필수 칸). 비어 있으면 오늘+2주를 보여 주고 그대로 씀
    const due = el('input.pm-due-in', { type: 'date', 'aria-label': '언제까지 (완료요구일자)' });
    due.addEventListener('change', saveDraft('due'));
    summary.addEventListener('change', saveDraft('summary'));
    const bytes = el('span.pm-bytes');
    summary.addEventListener('input', drawBytes);
    const steps = el('div.pm-steps', { 'aria-label': '진행 단계' });
    const list = el('ol.pm-list');
    const sum = el('div.pm-sum');
    const copyBtn = el('button.btn', { type: 'button', title: '엑셀·산출기초조사서에 붙여 넣을 표(번호·품명·규격·단위·수량·단가·금액·판매처)',
        onclick: guarded(async () => {
            if (!st.items.length) return toast('먼저 물건을 담아 주세요');
            const { text } = await api.get('/api/pumui/table');
            await navigator.clipboard.writeText(text);
            toast('표를 복사했어요. 엑셀이나 산출기초조사서에 붙여 넣으세요');
        }) }, icon('copy'), '표 복사');
    // 에듀파인 품의등록 → 품목 표 [파일] 올리기 양식(품목내역통합.xls: 내용·규격·단위·수량·예상단가)과 같은 옛 엑셀. 내 PC '다운로드' 에 받고 '만든 문서' 에도 둠.
    const eduBtn = el('button.btn.primary', { type: 'button', title: '에듀파인 품의등록 품목 [파일] 올리기에 고를 엑셀(.xls: 내용·규격·단위·수량·예상단가)',
        onclick: guarded(async () => {
            if (!st.items.length) return toast('먼저 물건을 담아 주세요');
            const r = await api.post('/api/pumui/edufine-xlsx');
            const res = await api.post('/api/pumui/edufine-xlsx', { download: true });
            download(await res.blob(), r.output);
            setState(await api.get('/api/pumui')); drawSum();
            toast(`에듀파인 엑셀(.xls)을 받았어요(${r.rows}줄, ${won(r.total)}). 품의등록 품목 표의 [파일] 올리기에서 다운로드 폴더의 이 파일을 고르세요`, 'info', 9000);
        }) }, icon('download'), '에듀파인 엑셀 받기');
    const body = el('div.pm',
        steps,
        el('div.pm-top', title, budget, el('label.pm-due', { title: '에듀파인 완료요구일자' }, '언제까지', due)),
        el('div.pm-grid',
            el('section.pm-left', { 'aria-label': '물건' },
                el('div.pm-head', { 'aria-hidden': 'true' }, el('span'), el('span'), el('span', '품명 · 규격 · 판매처'), el('span', '수량 · 단위'),
                    el('span', '단가'), el('span', '배송비'), el('span', '금액'), el('span')),
                list,
                addForm(),
                el('div.pm-tools',
                    el('button.btn.small', { type: 'button', onclick: () => openPaste() }, icon('paste'), '엑셀 표 붙여 넣기'))),
            el('section.pm-right', { 'aria-label': '개요' }, el('h4', '개요 ', bytes), summary)),
        el('div.pm-foot', sum, el('span.pm-btns', eduBtn, copyBtn)));
    // 칸 위에서 표를 붙여 넣으면(칸 밖) 바로 미리 보기
    body.addEventListener('paste', e => {
        if (e.target.closest('input, textarea')) return;
        const t = e.clipboardData?.getData('text/plain') || '';
        if (!t.trim()) return;
        e.preventDefault();
        openPaste(t);
    });
    parts = { root: body, title, budget, due, summary, bytes, steps, list, sum };
    return body;
}

// 에듀파인 화면(edufine.js)이 오른쪽 칸에 품의를 그림. 돌려준 함수를 부르면 살피기를 멈춤
export function mountPumui(host, { changed } = {}) {
    onChange = changed || null;
    const body = build();
    body.tabIndex = -1;
    clear(host, body);
    load().catch(e => toast(e.message, 'error'));
    clearInterval(watch);
    watch = setInterval(refresh, 3000);
    return () => { clearInterval(watch); watch = 0; parts = null; onChange = null; };
}

// 지금 품의를 다시 읽음(에듀파인 메뉴로 다시 들어올 때)
export const reloadPumui = () => (parts ? load() : Promise.resolve());

// 왼쪽 목록 [+ 새 품의]: 지금 품의는 그대로 보관하고 빈 품의로 시작(알림에 되돌리기)
export async function newPumui() {
    const r = await api.post('/api/pumui/new');
    if (!r.undo) return toast('이미 빈 품의예요');
    setState(r); draw();
    toast('새 품의를 시작했어요. 앞 품의는 보관했어요', 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
        setState(await api.post('/api/pumui/reopen', { id: r.undo })); draw();
    }) } });
}

// 왼쪽 목록 '끝낸 일' 의 ⋯ [이 품의처럼 새로]: 제목·예산·개요·물건을 옮긴 새 품의 (12-28 업무 잇기 가12, 매년 비슷한 품의)
export async function copyPumui(id) {
    const r = await api.post('/api/pumui/copy', { id });
    setState(r); draw();
    toast('이 품의처럼 새 품의를 만들었어요. 개요의 날짜·문서 번호와 가격은 지금 것으로 고쳐 주세요', 'info', 9000, { action: { label: '되돌리기', onClick: guarded(async () => {
        setState(await api.post('/api/pumui/reopen', { id: r.undo, made: r.made })); draw();
    }) } });
}

export const pastePumui = text => openPaste(text, { fresh: true });

// 예전 여는 길(찾기·쪽지 표 [🧾 품의로]) → 에듀파인 화면으로
export async function openPumui() {
    return (await import('./edufine.js')).openEdufine();
}

// 쪽지 물품 표 [🧾 품의로](msghtml.js): 에듀파인 화면을 열고 그 표로 붙여 넣기 미리 보기
export async function openPumuiPaste(text) {
    return (await import('./edufine.js')).openEdufine({ paste: text });
}
