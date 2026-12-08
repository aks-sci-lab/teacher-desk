// 📝 문서 만들기 한 장 (D-b, 선생님 12-09 "문서작성은 추천안으로 진행" — 시안 1판 ①+② · 2판 S).
// 어디서 눌러도 같은 칸: 무엇에 답하나요(누른 자리의 쪽지·공문) · 무엇을(한 줄) · 종류 · 본뜰 것 · 참고 → [만들기] 한 번.
// - 본뜰 것: ✦ 새로 쓰기 / 붙임·양식 폴더 서식 = '빈칸 채우기'(복사본, 원본 그대로) / 🕘 지난 문서 = '짜임 본떠 새로'.
//   고른 칩 아래 한 줄이 무엇이 될지 말해 주고, [바꾸기] 로 두 방식을 오감.
// - 참고: 누른 자리의 폴더·파일은 켜진 채, '무엇을' 과 비슷한 업무 폴더 파일은 꺼진 칩(누르면 켬). 예전처럼 위 3개를 저절로 켜지 않음.
// - AI 채팅의 '문서 만들기' 카드도 같은 칸(docForm)을 카드 안에 그림 (aidock-actions.js, 시안 ②).
// 만드는 일은 docmake.js makeDoc 하나. 쪽지·공문으로 보내기는 하지 않음 (결과는 오른쪽 문서 창).
import { api } from './api.js';
import { el, clear, guarded, modal, debounce } from './ui.js';
import { makeDoc, KINDS, guessKind } from './docmake.js';

const SUGGEST = 4;
const nameOf = p => String(p || '').split('/').pop();
const schoolYear = (d = new Date()) => (d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear());
const srcLabel = s => `${{ 쪽지: '💬', 공문: '🏛', 파일: '📄', 폴더: '📂' }[s.kind] || '📌'} ${s.kind}: ${s.title}`;
const chip = (label, { on = false, title = '', onclick, x = null } = {}) => el(`button.ds-chip${on ? '.on' : ''}`,
    { type: 'button', title, 'aria-pressed': String(on), onclick }, label, x);

// init: docmake.openDocMaker 와 같음. → { node, value(), ok() }
export function docForm(init = {}, { compact = false, onChange = () => {} } = {}) {
    const st = {
        src: init.src || null,
        kind: init.kind || guessKind(init.task),
        model: init.model ? { ...init.model } : null,
        cands: [],           // 본뜰 것 후보 {path|bytes, name, mode, label}
        refs: (init.refs || []).map(r => ({ ...r, on: true, fixed: true })),
        found: [],           // '무엇을' 과 비슷한 업무 폴더 파일
    };
    const task = el('input.ds-task', { type: 'text', maxLength: 200, value: init.task || '',
        placeholder: '예) 12월 학부모 상담 주간 안내 · 2학기 과학실 운영 결과 보고' });
    const rows = { src: el('div.ds-chips'), kind: el('div.ds-chips'), model: el('div.ds-chips'), modelHint: el('p.ds-hint'), refs: el('div.ds-chips') };
    const row = (label, ...kids) => el('div.ds-row', el('span.ds-label', label), el('div.ds-val', ...kids));

    // 붙임 서식(쪽지·공문 첨부)·본뜰 파일은 처음부터 후보 맨 앞
    for (const p of init.forms || []) st.cands.push({ path: p, name: nameOf(p), mode: 'fill', label: `📎 붙임 서식: ${nameOf(p)}` });
    if (st.model && !st.cands.some(c => c.path && c.path === st.model.path)) st.cands.unshift({ ...st.model, label: `${st.model.mode === 'fill' ? '📎' : '📄'} ${st.model.name}` });
    if (!st.model && st.cands.length) st.model = { ...st.cands[0] };   // 공문 붙임에 서식이 있으면 '서식에 채우기'가 먼저

    let srcRow = null;
    const draw = () => {
        if (srcRow) srcRow.hidden = compact && !st.src;   // 채팅 카드는 좁아서 답할 자료가 없으면 줄을 뺌
        clear(rows.src, st.src
            ? chip(srcLabel(st.src), { on: true, title: `${st.src.title}\n✕ 를 누르면 이 자료 없이 새로 써요`,
                x: el('span.ds-x', { onclick: e => { e.stopPropagation(); st.src = null; draw(); } }, '✕') })
            : el('span.ds-none', '없음 · 새 문서'));
        clear(rows.kind, KINDS.map(k => chip(k, { on: st.kind === k, onclick: () => { st.kind = st.kind === k ? '' : k; draw(); } })));
        const same = c => st.model && (c.path ? c.path === st.model.path : c.name === st.model.name);
        clear(rows.model,
            chip('✦ 새로 쓰기', { on: !st.model, title: '빈 한글 문서에 AI 가 처음부터 써요', onclick: () => { st.model = null; draw(); } }),
            st.cands.map(c => chip(c.label, { on: same(c), title: c.path || c.name, onclick: () => { st.model = { ...c }; draw(); } })),
            chip('📂 다른 파일…', { title: "업무 폴더 '양식' 폴더·최근 한글 파일에서 고르기", onclick: guarded(async e => {
                const { pickForm } = await import('./views/hwpedit.js');
                await pickForm(e.currentTarget, { title: '본뜰 한글 파일 고르기 (원본은 그대로)', onPick: f => {
                    const c = { path: f.path, name: f.name, mode: 'fill', label: `📂 ${f.name}` };
                    st.cands = [c, ...st.cands.filter(x => x.path !== f.path)];
                    st.model = { ...c };
                    draw();
                } });
            }) }));
        clear(rows.modelHint, !st.model ? '→ 빈 한글 문서에 AI 가 처음부터 써요.'
            : [st.model.mode === 'fill' ? `→ '${st.model.name}' 복사본을 열고 빈칸을 채워요 (원본 그대로). `
                : `→ '${st.model.name}' 의 짜임(제목·항목 순서)을 본떠 새 문서로 써요. `,
            st.model.path && /\.hwpx?$/i.test(st.model.path) ? el('button.ds-link', { type: 'button', onclick: () => { st.model.mode = st.model.mode === 'fill' ? 'like' : 'fill'; draw(); } },
                st.model.mode === 'fill' ? '짜임만 본뜨기로 바꾸기' : '빈칸 채우기로 바꾸기') : null]);
        const found = st.found.filter(f => !(st.model && f.path === st.model.path) && !st.refs.some(r => r.path === f.path)).slice(0, SUGGEST);
        clear(rows.refs,
            st.refs.map(r => chip(r.name || nameOf(r.path), { on: r.on, title: r.path || r.dir || '',
                onclick: () => { r.on = !r.on; draw(); } })),
            found.map(f => chip(`＋ ${nameOf(f.path)}`, { title: `${f.path}${f.summary ? `\n${f.summary}` : ''}\n누르면 참고에 넣어요`,
                onclick: () => { st.refs.push({ path: f.path, name: `📄 ${nameOf(f.path)}`, on: true }); draw(); } })),
            !st.refs.length && !found.length ? el('span.ds-none', task.value.trim() ? '비슷한 업무 폴더 파일이 없어요' : "'무엇을' 을 쓰면 비슷한 파일이 여기 떠요") : null);
        onChange();
    };

    // '무엇을' 과 비슷한 업무 폴더 파일 → 지난 문서(본뜰 것)·참고 후보 (오래된 문서·학생 자료는 서버가 뺌)
    let asked = '';
    const search = guarded(async () => {
        const q = task.value.trim();
        if (!q || q === asked) return;
        asked = q;
        const r = await api.get(`/api/folderdoc/search?q=${encodeURIComponent(q.slice(0, 200))}`).catch(() => null);
        if (asked !== q) return;
        st.found = r?.files || [];
        const sy = schoolYear();
        const past = st.found.filter(f => f.form_ok && /\.hwpx?$/i.test(f.path)).slice(0, 2)
            .map(f => ({ path: f.path, name: nameOf(f.path), mode: 'like',
                label: `${f.year && f.year < sy ? `🕘 ${f.year}학년도` : '📄'} ${nameOf(f.path)}` }));
        st.cands = [...st.cands.filter(c => c.mode === 'fill' || c.path === st.model?.path), ...past.filter(p => !st.cands.some(c => c.path === p.path))].slice(0, 5);
        draw();
    });
    const later = debounce(search, 600);
    task.addEventListener('input', () => { if (!st.kind || st.kind === guessKind(asked)) st.kind = guessKind(task.value) || st.kind; later(); });

    const node = el(`div.ds${compact ? '.compact' : ''}`,
        srcRow = row('무엇에 답하나요', rows.src),
        row('무엇을', task),
        row('종류', rows.kind),
        row('본뜰 것', rows.model, rows.modelHint),
        row('참고', rows.refs));
    draw();
    search();
    return {
        node, focus: () => task.focus(),
        ok: () => !!(task.value.trim() || st.kind || st.model || st.src),
        value: () => ({ src: st.src, task: task.value.trim() || (st.src ? `「${st.src.title}」에 맞는 문서` : ''), kind: st.kind,
            model: st.model && { path: st.model.path, bytes: st.model.bytes, name: st.model.name, mode: st.model.mode },
            refs: st.refs.filter(r => r.on).map(r => (r.dir != null ? { dir: r.dir, name: r.name } : { path: r.path, name: r.name })) }),
    };
}

// 아래서 올라오는 한 장 (ui.js modal = One UI 식 판)
export function openDocSheet(init = {}) {
    const go = el('button.btn.primary', { type: 'button' }, '만들기');
    let form = null;   // docForm 이 그리는 동안 onChange 가 먼저 불림
    form = docForm(init, { onChange: () => { go.disabled = !form?.ok(); } });
    const m = modal({ title: '📝 문서 만들기', body: el('div.modal-pad', form.node),
        foot: [el('span.ds-foot', '오른쪽 문서 창에 바로 써요 · AI 가 쓰는 동안 1분쯤, 다 쓰면 [↩ 되돌리기]도 돼요'),
            el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'), go] });
    m.box.classList.add('ds-sheet');
    go.disabled = !form.ok();
    go.onclick = guarded(async () => {
        const v = form.value();
        m.close();
        await makeDoc(v);
    });
    form.node.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.target.matches('.ds-task')) { e.preventDefault(); go.click(); } });
    setTimeout(() => form.focus(), 40);
    return m;
}
