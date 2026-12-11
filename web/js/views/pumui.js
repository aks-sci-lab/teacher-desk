// 🧾 품의 창 (에듀파인 품의 자동 작성 E1a, 2026-12-09 계획·검토 끝 → 선생님 "시작해"):
// 살 물건을 한 곳에 모으는 떠 있는 창 하나. 새 메뉴를 만들지 않고 문서 작성 '새로 시작'·찾기(Ctrl+K) 어디서 열어도 같은 창.
// - 위: 품의 제목·예산(세부사업·과목 메모). 왼쪽: 물건 카드(품명·규격·수량 [−][+]·단가·금액·출처 칩·✕), 끌어서 순서 바꾸기.
// - 오른쪽: 개요(본문) 칸 — AI 초안·공문서 규칙 검사는 다음 판(E2).
// - 아래 줄: 합계(배송비는 판매처마다 한 번) · [새 품의] · [📤 에듀파인 엑셀](품목 [파일] 올리기 양식) · [📋 표 복사](엑셀·산출기초조사서에 붙여 넣기).
// - 엑셀·한글 표를 창 위에서 Ctrl+V 하거나 [엑셀 표 붙여 넣기] → 읽은 줄 미리 보기 → [N개 담기].
// - 출처 칩은 선생님 평소 크롬 새 탭으로 엶(/api/pumui/open). 데스크는 쇼핑몰에 접속하지 않음.
// 에듀파인에는 아직 아무것도 넣지 않음(넣기는 E3, 확장 단추로만). 쇼핑몰에서 담기는 E1b(확장).
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, download } from '../ui.js';
import { openWin } from '../docwin.js';

let win = null;
let st = null;            // 서버가 준 지금 품의 {draft, items, sum}
let parts = null;         // 다시 그릴 곳들
let watch = 0;            // 창이 열린 동안 바깥(확장 Alt+클릭·팝업)에서 담긴 물건 살피기

const won = n => `${Number(n || 0).toLocaleString('ko-KR')}원`;
const num = v => {
    const s = String(v ?? '').replace(/[,\s원]/g, '');
    const m = s.match(/^(\d+(?:\.\d+)?)(만)?/);
    return m ? Math.round(parseFloat(m[1]) * (m[2] ? 10000 : 1)) : 0;
};

async function load() {
    st = await api.get('/api/pumui');
    draw();
}

function setState(r) {
    st = { draft: r.draft, items: r.items, sum: r.sum };
}

// 창을 연 채 쇼핑몰에서 담으면(확장) 창을 닫았다 열어야 보이던 것 고침(선생님 12-10).
// 3초마다 지문(번호·판·합계)만 견줘 바뀌었을 때만 다시 그림. 창이 안 보이면 쉬고, 물건 칸을 쓰는 중이면 다음 번에.
async function refresh() {
    if (!parts || document.hidden || win?.min || !st) return;   // 창을 내려 두었으면(최소화) 묻지 않음 — 다시 펴면 바로 한 번
    const r = await api.get('/api/pumui').catch(() => null);
    if (!r || !parts || r.draft.fp === st.draft.fp) return;
    const a = document.activeElement;
    if (a && parts.list.contains(a) && a.matches('input, textarea')) return;
    const before = st.items.length;
    setState(r);
    for (const k of ['title', 'budget', 'summary', 'due']) {
        if (document.activeElement === parts[k]) continue;
        parts[k].value = k === 'due' ? (st.draft.due || st.draft.due_default || '') : (st.draft[k] || '');
    }
    drawList();
    drawSum();
    if (st.items.length > before) toast(`🧾 물건 ${st.items.length - before}개가 새로 담겼어요`, 'info', 3000);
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
    const qty = el('span.pm-qty-n', String(it.qty));
    const step = d => guarded(async () => {
        const n = Math.max(1, it.qty + d);
        if (n === it.qty) return;
        it.qty = n; qty.textContent = String(n);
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
            toast(`'${it.name}' 을(를) 뺐어요`, 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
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
        el('div.pm-qty', { title: '수량' },
            el('button.pm-step', { type: 'button', 'aria-label': '하나 줄이기', onclick: step(-1) }, '−'),
            qty,
            el('button.pm-step', { type: 'button', 'aria-label': '하나 늘리기', onclick: step(1) }, '+')),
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
        const r = await api.post('/api/pumui/items', { name: name.value, spec: spec.value, qty: num(qty.value) || 1, price: num(price.value), url: url.value.trim() });
        setState(r);
        drawList(); drawSum();
        name.value = spec.value = price.value = url.value = ''; qty.value = '1';
        name.focus();
    });
    const box = el('div.pm-add', name, spec, qty, price, url, el('button.btn.small', { type: 'button', onclick: go }, '＋ 담기'));
    box.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.tagName === 'INPUT') { e.preventDefault(); go(); } });
    return box;
}

// 엑셀·한글 표 붙여 넣기: 읽은 줄을 먼저 보여 주고 [N개 담기]
async function openPaste(text = '') {
    const ta = el('textarea.pm-paste', { rows: 6, placeholder: '엑셀·한글·견적서 표를 복사해 여기에 붙여 넣으세요 (Ctrl+V)\n품명·규격·수량·단가 칸이 있으면 알아서 맞춰요', value: text });
    const prev = el('div.pm-prev');
    const okBtn = el('button.btn.primary', { type: 'button', disabled: true }, '담기');
    let rows = [];
    const read = guarded(async () => {
        rows = [];
        if (!ta.value.trim()) { clear(prev); okBtn.disabled = true; okBtn.textContent = '담기'; return; }
        try {
            rows = (await api.post('/api/pumui/paste', { text: ta.value, preview: true })).rows;
        } catch (e) {
            clear(prev, el('p.muted', e.message)); okBtn.disabled = true; return;
        }
        clear(prev, el('table.pm-prev-t',
            el('thead', el('tr', ...['품명', '규격', '수량', '단가', '금액'].map(h => el('th', h)))),
            el('tbody', ...rows.map(r => el('tr', el('td', r.name), el('td', r.spec), el('td.n', String(r.qty)),
                el('td.n', r.price ? won(r.price) : el('span.warn', '단가 없음')), el('td.n', won(r.qty * r.price)))))));
        okBtn.disabled = !rows.length;
        okBtn.textContent = `${rows.length}개 담기`;
    });
    ta.addEventListener('input', () => { clearTimeout(ta._t); ta._t = setTimeout(read, 250); });
    const m = modal({ title: '📋 엑셀 표 붙여 넣기', body: el('div.pm-paste-box', ta, prev),
        foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'), okBtn] });
    okBtn.onclick = guarded(async () => {
        const r = await api.post('/api/pumui/paste', { text: ta.value });
        setState(r);
        m.close();
        draw();
        toast(`${r.added.length}개를 담았어요`);
    });
    if (text) read(); else setTimeout(() => ta.focus(), 50);
}

function drawList() {
    const { list } = parts;
    if (!st.items.length) {
        clear(list, el('li.pm-empty', el('b', '아직 담은 물건이 없어요'),
            el('span', '아래 칸에 품명을 적거나, 엑셀 표를 복사해 이 창에서 Ctrl+V 하세요')));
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
}

function draw() {
    if (!parts) return;
    parts.title.value = st.draft.title || '';
    parts.budget.value = st.draft.budget || '';
    parts.due.value = st.draft.due || st.draft.due_default || '';
    parts.summary.value = st.draft.summary || '';
    drawList();
    drawSum();
}

const saveDraft = key => guarded(async e => {
    const v = e.target.value;
    if ((st.draft[key] || '') === v) return;
    setState(await api.patch('/api/pumui', { [key]: v }));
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
    const list = el('ol.pm-list');
    const sum = el('div.pm-sum');
    const newBtn = el('button.btn', { type: 'button', title: '지금 품의는 그대로 보관하고 빈 품의로 시작',
        onclick: guarded(async () => {
            const r = await api.post('/api/pumui/new');
            if (!r.undo) return toast('이미 빈 품의예요');
            setState(r); draw();
            toast('새 품의를 시작했어요. 앞 품의는 보관했어요', 'info', 6000, { action: { label: '되돌리기', onClick: guarded(async () => {
                setState(await api.post('/api/pumui/reopen', { id: r.undo })); draw();
            }) } });
        }) }, '새 품의');
    const copyBtn = el('button.btn.primary', { type: 'button', title: '엑셀·산출기초조사서에 붙여 넣을 표(번호·품명·규격·단위·수량·단가·금액·판매처)',
        onclick: guarded(async () => {
            if (!st.items.length) return toast('먼저 물건을 담아 주세요');
            const { text } = await api.get('/api/pumui/table');
            await navigator.clipboard.writeText(text);
            toast('표를 복사했어요. 엑셀이나 산출기초조사서에 붙여 넣으세요');
        }) }, '📋 표 복사');
    // 에듀파인 품의등록 → 품목 표 [파일] 올리기 양식(품목내역통합.xls: 내용·규격·단위·수량·예상단가)과 같은 옛 엑셀. 내 PC '다운로드' 에 받고 '만든 문서' 에도 둠.
    const eduBtn = el('button.btn', { type: 'button', title: '에듀파인 품의등록 품목 [파일] 올리기에 고를 엑셀(.xls: 내용·규격·단위·수량·예상단가)',
        onclick: guarded(async () => {
            if (!st.items.length) return toast('먼저 물건을 담아 주세요');
            const r = await api.post('/api/pumui/edufine-xlsx');
            const res = await api.post('/api/pumui/edufine-xlsx', { download: true });
            download(await res.blob(), r.output);
            setState(await api.get('/api/pumui')); drawSum();
            toast(`에듀파인 엑셀(.xls)을 받았어요(${r.rows}줄, ${won(r.total)}). 품의등록 품목 표의 [파일] 올리기에서 다운로드 폴더의 이 파일을 고르세요`, 'info', 9000);
        }) }, '📤 에듀파인 엑셀');
    const body = el('div.pm',
        el('div.pm-top', title, budget, el('label.pm-due', { title: '에듀파인 완료요구일자' }, '언제까지', due)),
        el('div.pm-grid',
            el('section.pm-left', { 'aria-label': '물건' },
                el('div.pm-head', { 'aria-hidden': 'true' }, el('span'), el('span'), el('span', '품명 · 규격 · 판매처'), el('span', '수량'),
                    el('span', '단가'), el('span', '배송비'), el('span', '금액'), el('span')),
                list,
                addForm(),
                el('div.pm-tools',
                    el('button.btn.small', { type: 'button', onclick: () => openPaste() }, '📋 엑셀 표 붙여 넣기'))),
            el('section.pm-right', { 'aria-label': '개요' }, el('h4', '개요'), summary)),
        el('div.pm-foot', sum, el('span.pm-btns', newBtn, eduBtn, copyBtn)));
    // 창 위에서 표를 붙여 넣으면(칸 밖) 바로 미리 보기
    body.addEventListener('paste', e => {
        if (e.target.closest('input, textarea')) return;
        const t = e.clipboardData?.getData('text/plain') || '';
        if (!t.trim()) return;
        e.preventDefault();
        openPaste(t);
    });
    parts = { title, budget, due, summary, list, sum };
    return body;
}

export async function openPumui() {
    if (win && win.box.isConnected) { win.restore?.(); win.focus(); await load(); return win; }
    const body = build();
    win = openWin({ id: 'pumui', title: '🧾 품의', body, kind: 'pumui', mode: 'normal', modeKey: 'desk.pumui.mode',
        onMode: m => { if (m !== 'min') refresh(); },
        onDestroy: () => { win = null; parts = null; clearInterval(watch); watch = 0; } });
    win.setTitle?.('🧾 품의');
    body.tabIndex = -1;
    try { await load(); } catch (e) { toast(e.message, 'error'); }
    clearInterval(watch);
    watch = setInterval(refresh, 3000);
    return win;
}

// 쪽지 물품 표 [🧾 품의로](msghtml.js): 품의 창을 열고 그 표로 붙여 넣기 미리 보기
export async function openPumuiPaste(text) {
    await openPumui();
    openPaste(text);
}
