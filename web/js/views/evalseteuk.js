// 과목 세특 한 번에 쓰기 (선생님 2026-12-16 "수행평가가 두개 이상이고 학생의 소감도 세부능력 특기사항에 한번에 들어가도록 하고싶어")
// 평가 브리핑 과목 이름 옆 [세특 쓰기] → 큰 팝업 하나:
// - 위: 근거 자료 칩(그 학기 수행평가마다 · 학기 자기 평가서 · 더한 자료) — 누르면 켜고 끄기·다시 불러오기, [+ 자료 더하기], 글자 수·요청
// - 반 칩 → 왼쪽 학생 목록 · 가운데 그 학생 세특(고치면 바로 저장, 글자·나이스 바이트 셈, 근거 칩, 관찰 메모)
//   · 넓은 화면(24인치)은 오른쪽에 AI 에 보낼 근거 글을 같이 보여 줌(좁으면 [보낼 근거 보기] 작은 창)
// - 아래: [세특 불러오기](엑셀·한글·다른 AI 에서 쓴 글, seteukimport.js) [이 반 복사] [엑셀로 내려받기] · 주 단추 [이 반 모두 쓰기](학생마다 차례로 AI, 멈추기 됨)
// 파일(엑셀·CSV)을 팝업 위에 끌어 놓아도 자료로 더해짐. AI 는 데스크 AI 설정 하나(desk/seteuk.py, 이름·학번 가림)
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, emptyState, errorState, loadingState, download } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';
import { csvBlob } from '../csv.js';
import { openSeteukImport } from './seteukimport.js';

// 나이스 글자 셈(어림): 한글 3바이트, 영문·숫자·빈칸 1바이트, 줄바꿈 2바이트 (desk/seteuk.py neis_bytes 와 같음)
export function neisBytes(text) {
    let n = 0;
    for (const c of String(text || '').replace(/\r\n/g, '\n')) n += c === '\n' ? 2 : c.charCodeAt(0) < 128 ? 1 : 3;
    return n;
}
const comma = n => Number(n).toLocaleString('ko-KR');
const clsSort = (a, b) => String(a).localeCompare(String(b), 'ko', { numeric: true });
const ST_LABEL = { empty: '아직 없음', ai: 'AI 초안', edited: '고침', stale: '자료 바뀜', held: '이름 확인', none: '근거 없음', nobasis: '쓸 근거 없음', absent: '결시', nums: '숫자 확인' };
function stateOf(s) {
    if (!s.text && s.absent && !s.memo) return 'absent';
    if (!s.text && s.none) return 'nobasis';
    if (!s.text) return s.has.length || s.memo ? 'empty' : s.held.length ? 'held' : 'none';
    if (s.nums.length && !s.stale) return 'nums';
    if (s.edited) return 'edited';
    return s.stale ? 'stale' : 'ai';
}
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',', 2)[1] || '');
        r.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
        r.readAsDataURL(file);
    });
}

// subject: { id, name }, year·term: 평가 브리핑에서 보던 학기
export function openSeteuk({ subject, year, term }) {
    const st = { data: null, cls: '', pick: null, run: null };
    const where = () => ({ subject: subject.id, year, term });
    const qs = () => `subject=${subject.id}&year=${year}&term=${term}`;

    const top = el('div.sk-top');
    const chips = el('div.sk-cls');
    const opts = el('div.sk-opts');
    const list = el('div.sk-list', { role: 'listbox', 'aria-label': '학생' });
    const pane = el('div.sk-pane');
    const side = el('aside.sk-side', { 'aria-label': 'AI 에 보낼 근거' });
    const body = el('div.sk', top, el('div.sk-bar', chips, opts), el('div.sk-main', list, pane, side));
    const prog = el('span.sk-prog');
    const runBtn = el('button.btn.primary', { type: 'button' }, '이 반 모두 쓰기');
    const copyBtn = el('button.btn', { type: 'button', title: '이 반 학생 번호·이름·세특을 엑셀에 붙여 넣는 모양(칸 나눔)으로 복사' }, '이 반 복사');
    const csvBtn = el('button.btn', { type: 'button', title: '모든 반 세특을 엑셀 파일(CSV)로' }, '엑셀로 내려받기');
    const inBtn = el('button.btn', { type: 'button', title: '엑셀·한글·다른 AI 에서 쓴 세특을 학생별로 맞춰 한 번에 넣기' }, '세특 불러오기');
    const m = modal({
        title: `세특 한 번에 쓰기 — ${subject.name} · ${year} ${term}학기`, size: 'big', keep: true,
        body, foot: [el('span.foot-left', inBtn, copyBtn, csvBtn), prog, runBtn],
        onClose: () => { if (st.run) st.run.stop = true; closePopover(); flush(); },
    });

    // ------------------------------------------------------------ 불러오기
    const load = async (keepPick = true) => {
        if (!st.data) clear(list, loadingState('근거 자료 모으는 중…'));
        try {
            st.data = await api.get(`/api/seteuk?${qs()}`);
        } catch (e) {
            clear(pane);
            clear(list, errorState(e.message || String(e), () => load()));
            return;
        }
        const classes = [...new Set(st.data.students.map(s => s.cls))].sort(clsSort);
        if (!classes.includes(st.cls)) st.cls = classes[0] || '';
        if (!keepPick || !st.data.students.some(s => s.cls === st.pick?.cls && s.no === st.pick?.no)) st.pick = null;
        render();
    };
    const find = (cls, no) => st.data.students.find(s => s.cls === cls && s.no === no);
    const inClass = () => st.data.students.filter(s => s.cls === st.cls);
    const put = (row) => {   // 서버가 돌려준 학생 줄로 바꿔 끼우기
        const i = st.data.students.findIndex(s => s.cls === row.cls && s.no === row.no);
        if (i >= 0) st.data.students[i] = row;
    };

    // ------------------------------------------------------------ 위: 근거 자료
    const saveOpts = guarded(async patch => {
        const r = await api.put('/api/seteuk/opts', { ...where(), ...patch });
        st.data.opts = r.opts;
        await load();
    });
    const toggle = (src) => {
        const off = new Set(st.data.opts.off);
        if (off.has(src.key)) off.delete(src.key); else off.add(src.key);
        closePopover();
        saveOpts({ off: [...off] });
    };
    function srcPop(anchor, src) {
        const refresh = guarded(async () => {
            closePopover();
            toast('자기 평가서를 다시 불러오는 중…');
            const r = await api.post(`/api/seteuk/src/${src.id}/refresh`, { subject: subject.id });
            toast(`${r.rows}명 글을 다시 불러왔어요.`);
            load();
        });
        const drop = guarded(async () => {
            closePopover();
            await api.del(`/api/seteuk/src/${src.id}?subject=${subject.id}`);
            toast(`'${src.title}' 자료를 뺐어요. 다시 넣으면 돌아와요.`);
            load();
        });
        openPopover(anchor, {
            title: src.title, width: 340,
            body: el('div.ed-pop',
                el('p.small.muted', `${src.sub} · 학생 ${src.count}명${src.at ? ` · ${src.at.slice(5, 16).replace('T', ' ')} 불러옴` : ''}`),
                src.note ? el('p.small', src.note) : null,
                src.held ? el('p.small', `이름이 달라 넣지 않은 글 ${src.held}개 — 눌러서 정해 주세요`) : null,
                src.held ? el('div.ed-pop-list', heldOf(src).map(({ s, h }) => el('button.ed-pop-item', { type: 'button', onclick: async () => {
                    closePopover(); await flush(); st.cls = s.cls; st.pick = { cls: s.cls, no: s.no }; renderAll();
                } }, el('b', `${s.cls} ${s.no}번 ${s.name}`.trim()), el('span.small.muted', `쓴 이름 ${h.name}`)))) : null,
                src.ok ? el('button.btn', { type: 'button', onclick: () => toggle(src) }, src.on ? '근거에서 빼기(끄기)' : '근거로 쓰기(켜기)') : null,
                src.kind === 'selfweb' ? el('button.btn', { type: 'button', onclick: refresh }, '다시 불러오기(새로 낸 글)') : null,
                src.id ? el('button.linkbtn.small', { type: 'button', onclick: drop }, '이 자료 빼기') : null),
        });
    }
    // ---- 이름이 다른 글(학번을 잘못 쓴 학생 등): 저절로 넣지 않고 선생님이 정함 (desk/seteuk_who.py)
    const heldOf = src => st.data.students.flatMap(s => s.held.filter(h => h.src === src.key).map(h => ({ s, h })));
    const putHeld = guarded(async (h, to) => {
        await flush();
        await api.put('/api/seteuk/opts', { ...where(), who: { [h.id]: to ? `${to.cls}|${to.no}` : '' } });
        await load();
        if (to) toast(`「${h.name}」 글을 ${to.cls} ${to.no}번 근거로 넣었어요.`, 'info', 8000, { action: { label: '되돌리기', onClick: () => putHeld(h, null) } });
    });
    const heldBox = (s, h) => el('div.sk-held',
        el('p', el('b', `이름이 다른 글이라 넣지 않았어요 — 쓴 이름 「${h.name}」`),
            el('span.small', ` ${h.title} · 학번은 ${s.no}번${s.name ? `(${s.name})` : ''}으로 냈어요`)),
        el('div.sk-row',
            el('button.btn.small', { type: 'button', onclick: e => openPopover(e.currentTarget, { title: `「${h.name}」로 쓴 글`, width: 480, body: el('pre.sk-evid', h.lines.join('\n\n')) }) }, '글 보기'),
            h.to ? el('button.btn.small', { type: 'button', onclick: () => putHeld(h, h.to) }, `${h.to.cls} ${h.to.no}번 ${h.name}에게 넣기`) : null,
            el('button.btn.small', { type: 'button', onclick: () => putHeld(h, { cls: s.cls, no: s.no }) }, `${s.no}번 학생 글이 맞아요`)));
    const addFile = guarded(async file => {
        if (!file) return;
        if (!/\.(xlsx|csv)$/i.test(file.name)) { toast('엑셀(.xlsx)이나 CSV 파일만 넣을 수 있어요.', 'warn'); return; }
        const r = await api.post('/api/seteuk/src', { ...where(), kind: 'file', name: file.name, data: await fileToBase64(file) });
        toast(`'${file.name}'에서 학생 ${r.rows}명 자료를 더했어요.`);
        load();
    });
    const picker = el('input', { type: 'file', accept: '.xlsx,.csv', hidden: true, 'data-autosave': '1', onchange: e => { addFile(e.target.files[0]); e.target.value = ''; } });
    const addSelf = guarded(async anchor => {
        const { forms } = await api.get('/api/seteuk/selfweb');
        const pick = guarded(async f => {
            closePopover();
            toast('자기 평가서 글을 불러오는 중…');
            const r = await api.post('/api/seteuk/src', { ...where(), kind: 'selfweb', fid: f.id });
            toast(`'${f.title}'에서 학생 ${r.rows}명 글을 불러왔어요.`);
            load();
        });
        openPopover(anchor, {
            title: '자기 평가서 웹앱에서 불러오기', width: 380,
            body: el('div.ed-pop', forms.length
                ? el('div.ed-pop-list', forms.map(f => el('button.ed-pop-item', { type: 'button', onclick: () => pick(f) },
                    el('b', f.title), el('span.small.muted', [f.classes?.length ? `${f.classes.length}반` : '', f.status === 'open' ? '받는 중' : f.status === 'closed' ? '마감' : ''].filter(Boolean).join(' · ') || ' '))))
                : el('p.small', '평가 클라우드에 만든 자기 평가서가 없어요.')),
        });
    });
    function addMenu(e) {
        const anchor = e.currentTarget;
        openPopover(anchor, {
            title: '근거 자료 더하기', width: 340,
            body: el('div.ed-pop',
                el('button.ed-pop-item', { type: 'button', onclick: () => { closePopover(); addSelf(anchor); } },
                    el('b', '자기 평가서 웹앱에서 불러오기'), el('span.small.muted', '학생이 쓴 학기 자기 평가서(평가 클라우드)')),
                el('button.ed-pop-item', { type: 'button', onclick: () => { closePopover(); picker.click(); } },
                    el('b', '엑셀·CSV 파일 넣기'), el('span.small.muted', '한 줄에 한 학생(학번 또는 반·번호 칸), 팝업에 끌어 놓아도 돼요'))),
        });
    }
    function renderTop() {
        const d = st.data;
        const chars = el('input.input.sk-chars', { type: 'number', min: 100, max: 1500, step: 50, value: d.opts.chars, 'aria-label': '글자 수', 'data-autosave': '1',
            onchange: e => saveOpts({ chars: Number(e.target.value) || 500 }) });
        const note = el('input.input.sk-note', { type: 'text', maxLength: 300, value: d.opts.note, placeholder: '요청(선택) 예: 탐구 과정과 협업 중심으로',
            'data-autosave': '1', onchange: e => saveOpts({ note: e.target.value }) });
        clear(top,
            el('span.sk-lbl', '근거'),
            el('div.sk-srcs', d.sources.length ? d.sources.map(s => el(`button.sk-src${s.ok ? (s.on ? '.on' : '') : '.bad'}`, {
                type: 'button', title: s.note || (s.on ? '근거로 씀 — 눌러서 끄기·자세히' : '꺼 둠 — 눌러서 켜기'),
                onclick: e => srcPop(e.currentTarget, s),
            }, s.ok ? (s.on ? '✓ ' : '') : '! ', el('span', s.title), el('small', s.ok ? `${s.count}명${s.held ? ` · 이름 확인 ${s.held}` : ''}` : s.sub))) : el('span.small.muted', '이 학기 계획서에 내 수행평가가 없어요'),
            el('button.btn.small', { type: 'button', onclick: addMenu }, '+ 자료 더하기')), picker);
        clear(opts, el('label.sk-opt', '글자 수', chars, '자'), note);
    }

    // ------------------------------------------------------------ 반 칩 · 학생 목록
    function renderChips() {
        const classes = [...new Set(st.data.students.map(s => s.cls))].sort(clsSort);
        clear(chips, classes.map(c => {
            const all = st.data.students.filter(s => s.cls === c);
            const done = all.filter(s => s.text).length;
            return el(`button.chip${c === st.cls ? '.on' : ''}`, { type: 'button', onclick: async () => { await flush(); st.cls = c; st.pick = null; render(); } },
                `${c} `, el('small', `${done}/${all.length}`));
        }));
    }
    function renderList() {
        const rows = inClass();
        if (!rows.length) {
            clear(list, emptyState(st.data.sources.some(s => s.ok) ? '이 반에 근거 자료가 있는 학생이 없어요.' : '근거 자료가 아직 없어요.',
                { hint: '평가 칸 ⋯ 에서 채점 평가를 잇거나, [+ 자료 더하기]로 자기 평가서를 불러와 주세요.' }));
            return;
        }
        if (!st.pick || st.pick.cls !== st.cls) st.pick = { cls: rows[0].cls, no: rows[0].no };
        clear(list, rows.map(s => {
            const k = stateOf(s);
            const on = s.cls === st.pick.cls && s.no === st.pick.no;
            const over = s.text && (s.chars > st.data.opts.chars || s.bytes > st.data.opts.chars * 3);
            return el(`button.sk-stu.${k}${on ? '.on' : ''}${over ? '.over' : ''}`, { type: 'button', role: 'option', ariaSelected: on ? 'true' : 'false', title: ST_LABEL[k],
                onclick: async () => { await flush(); st.pick = { cls: s.cls, no: s.no }; renderList(); renderPane(); } },
            el('b', String(s.no)), el('span.sk-stu-name', s.name || `${s.no}번`),
            el('small', over ? `${s.chars}자 넘침` : ['stale', 'nums'].includes(k) ? ST_LABEL[k] : s.text ? `${s.chars}자` : ST_LABEL[k]));
        }));
    }

    // ------------------------------------------------------------ 오른쪽: 학생 한 명
    // 고친 글·메모는 학생마다 모았다가 0.7초 뒤 저장(학생을 바꾸거나 AI 로 쓰기 전·닫을 때는 바로)
    const numBox = el('div');
    const showNums = s => clear(numBox, s.nums.length ? el('p.small.sk-nums', `자료에 없는 숫자가 있어요: ${s.nums.join(', ')} — 맞는지 보고 고쳐 주세요.`) : null);
    const pend = new Map();
    let timer = 0;
    const flush = async () => {
        clearTimeout(timer);
        timer = 0;
        const jobs = [...pend.values()];
        pend.clear();
        for (const { s, patch } of jobs) {
            try { put(await api.put('/api/seteuk/text', { ...where(), cls: s.cls, no: s.no, ...patch })); } catch (e) { toast(e.message || String(e), 'error'); }
        }
        if (jobs.length && list.isConnected) { renderList(); const s = find(st.pick.cls, st.pick.no); if (s) showNums(s); }   // 고친 글에 맞춰 '숫자 확인' 안내도
    };
    const saveText = (s, patch) => {
        const k = `${s.cls}|${s.no}`;
        const cur = pend.get(k) || { s, patch: {} };
        Object.assign(cur.patch, patch);
        pend.set(k, cur);
        clearTimeout(timer);
        timer = setTimeout(flush, 700);
    };
    const writeOne = async (s) => {
        const r = await api.post('/api/seteuk/write', { ...where(), cls: s.cls, no: s.no });
        put(r);
        return r;
    };
    const rewrite = guarded(async s0 => {
        if (st.run) return;
        await flush();
        const s = find(s0.cls, s0.no) || s0;
        const prev = { text: s.text, edited: s.edited, basis: s.basis.map(b => ({ src: b.src, title: b.title, note: b.note })) };
        st.run = { stop: false, one: true };
        renderFoot(`${s.no}번 쓰는 중…`);
        renderPane();
        let none = false;
        try {
            none = (await writeOne(s)).none;
        } finally {
            st.run = null;
            renderAll();
        }
        if (prev.text) {
            toast(none ? '쓸 근거가 없어 빈칸으로 두었어요.' : '다시 썼어요.', 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
                put(await api.put('/api/seteuk/text', { ...where(), cls: s.cls, no: s.no, ...prev }));
                renderAll();
            }) } });
        }
    });
    const showEvidence = guarded(async (anchor, s) => {
        const r = await api.get(`/api/seteuk/evidence?${qs()}&cls=${encodeURIComponent(s.cls)}&no=${s.no}`);
        openPopover(anchor, { title: `AI 에 보낼 근거 — 자료 ${r.sources}개(이름·학번 가림)`, width: 560,
            body: el('pre.sk-evid', r.text || '(근거 없음)') });
    });
    let sideKey = '';
    const renderSide = async (s) => {
        const k = s ? `${s.cls}|${s.no}|${s.has.join(',')}|${s.memo}|${s.put.map(h => h.id)}|${st.data.opts.off.join(',')}` : '';
        if (k === sideKey) return;
        sideKey = k;
        if (!s || getComputedStyle(side).display === 'none') { clear(side); sideKey = ''; return; }
        try {
            const r = await api.get(`/api/seteuk/evidence?${qs()}&cls=${encodeURIComponent(s.cls)}&no=${s.no}`);
            if (sideKey === k) clear(side, el('h4', `AI 에 보낼 근거 — 자료 ${r.sources}개`, el('small', ' 이름·학번은 가림')), el('pre.sk-evid', r.text || '(근거 없음)'));
        } catch (e) {
            if (sideKey === k) clear(side, el('p.small.muted', e.message || String(e)));
        }
    };
    function renderPane() {
        const s = st.pick && find(st.pick.cls, st.pick.no);
        renderSide(s);
        if (!s) { clear(pane); return; }
        const lim = st.data.opts.chars;
        const count = el('span.sk-count');
        const tick = t => {
            const c = [...t].length;
            const b = neisBytes(t);
            count.className = `sk-count${c > lim || b > lim * 3 ? ' over' : ''}`;
            count.textContent = `${comma(c)}/${comma(lim)}자 · ${comma(b)}/${comma(lim * 3)}바이트${c > lim || b > lim * 3 ? ' — 넘침' : ''}`;
        };
        const busy = !!st.run;
        const ta = el('textarea.input.sk-text', { rows: 9, 'data-autosave': '1', disabled: busy, placeholder: busy ? '쓰는 중…' : s.none ? '쓸 근거가 없어요.' : '아직 세특이 없어요. 아래 [AI 로 쓰기]를 누르거나 직접 써 주세요.',
            oninput: e => { tick(e.target.value); saveText(s, { text: e.target.value }); } });
        ta.value = s.text;
        tick(s.text);
        showNums(s);
        const memo = el('input.input.sk-memo', { type: 'text', maxLength: 1000, value: s.memo, 'data-autosave': '1',
            placeholder: '관찰 메모(선택) — AI 에 같이 보내요. 칭찬할 점을 적으면 그 점만 돋보이게 써요. 예: 모둠 토의를 정리해 발표한 점이 좋았음',
            oninput: e => saveText(s, { memo: e.target.value }) });
        const titles = Object.fromEntries(st.data.sources.map(x => [x.key, x.title]));
        const copy = guarded(async () => { await navigator.clipboard.writeText(ta.value); toast('세특을 복사했어요.'); });
        clear(pane,
            el('div.sk-who', el('b', `${s.cls} ${s.no}번 ${s.name || ''}`.trim()),
                el('span.sk-has', s.has.length ? s.has.map(k => el('span.tag', { title: '이 학생 자료가 있는 근거' }, titles[k] || k)) : el('span.small.muted', '근거 자료 없음')),
                el('span.grow'),
                s.stale ? el('span.pill.warn', { title: '쓴 뒤에 근거 자료나 메모가 바뀌었어요' }, '자료 바뀜') : null,
                s.edited ? el('span.pill.ok', '선생님이 고침') : null),
            s.absent ? el('p.small.muted', '켜 둔 근거의 평가를 모두 결시해서 AI 로 쓰지 않아요. 쓰려면 다른 자료를 켜거나 관찰 메모를 적어 주세요.') : null,
            s.none ? el('p.small.muted', '쓸 근거가 없어요. 이 학생 자료에 세특에 쓸 활동이 없어 빈칸으로 두었어요. 다른 자료를 켜거나 관찰 메모를 적으면 다시 쓸 수 있어요.') : null,
            s.hand ? el('p.small.sk-nums', '점수를 직접 고쳐 요소별 판정과 맞지 않는 평가가 있어요. 그 평가는 점수만 보내서 쓸 말이 적어요. 채점 화면에서 요소 줄의 단추로 수준을 고르거나, 아래 관찰 메모를 적어 주세요.') : null,
            s.held.map(h => heldBox(s, h)),
            s.put.map(h => el('div.sk-row', el('span.small.muted', `「${h.name}」 이름으로 쓴 글(${h.title})을 이 학생 근거로 넣었어요`),
                el('button.linkbtn.small', { type: 'button', onclick: () => putHeld(h, null) }, '빼기'))),
            ta,
            el('div.sk-row', count, el('span.grow'),
                s.model && s.text ? el('span.small.muted', `AI ${s.model}${s.at ? ` · ${s.at.slice(5, 16).replace('T', ' ')}` : ''}`) : null),
            numBox,
            s.basis.length ? el('div.sk-basis', el('span.small.muted', '쓴 근거'), s.basis.map(b => el('span.tag', { title: b.note || '' }, b.title || titles[b.src] || b.src, b.note ? el('small', ` ${b.note}`) : null))) : null,
            memo,
            el('div.sk-row',
                el('button.btn.small.sk-evbtn', { type: 'button', onclick: e => showEvidence(e.currentTarget, s) }, '보낼 근거 보기'),
                el('span.grow'),
                el('button.btn.small', { type: 'button', disabled: !s.text, onclick: copy }, '복사'),
                el('button.btn.small', { type: 'button', disabled: busy || (!s.has.length && !s.memo), onclick: () => rewrite(s) }, s.text ? '다시 쓰기' : 'AI 로 쓰기')));
    }

    // ------------------------------------------------------------ 아래: 이 반 모두 쓰기 · 복사 · 내려받기
    const targets = () => inClass().filter(s => (!s.absent || s.memo) && (s.has.some(k => st.data.sources.find(x => x.key === k)?.on) || s.memo) && ((!s.text && !s.none) || (s.stale && !s.edited)));
    function renderFoot(msg = '') {
        prog.textContent = msg;
        const t = st.data ? targets() : [];
        if (st.run && !st.run.one) {
            runBtn.textContent = '멈추기';
            runBtn.className = 'btn';
            runBtn.disabled = false;
        } else {
            runBtn.className = 'btn primary';
            runBtn.textContent = t.length ? `이 반 모두 쓰기 (${t.length}명)` : '이 반은 다 썼어요';
            runBtn.disabled = !!st.run || !t.length;
            const off = inClass().filter(s => !s.text && s.absent && !s.memo).length;
            if (off && !msg) prog.textContent = `결시 ${off}명은 빼고 써요`;
            runBtn.title = '빈 학생과 자료가 바뀐 학생(선생님이 고친 글은 빼고)을 차례로 AI 가 써요';
        }
        inBtn.disabled = !st.data || !!st.run;
        copyBtn.disabled = csvBtn.disabled = !st.data?.students.some(s => s.text);
    }
    runBtn.onclick = guarded(async () => {
        if (st.run) { st.run.stop = true; runBtn.disabled = true; prog.textContent = '지금 학생까지 쓰고 멈춰요…'; return; }
        const list0 = targets();
        if (!list0.length) return;
        await flush();
        st.run = { stop: false };
        renderFoot();
        let n = 0;
        let blank = 0;
        let failed = null;
        try {
            for (const s of list0) {
                if (st.run.stop) break;
                renderFoot(`${n + 1}/${list0.length} 쓰는 중 · ${s.no}번`);
                st.pick = { cls: s.cls, no: s.no };
                renderList();
                renderPane();
                if ((await writeOne(s)).none) blank += 1;
                n += 1;
                renderList();
            }
        } catch (e) {
            failed = e;
        } finally {
            const stopped = st.run?.stop;
            st.run = null;
            if (list.isConnected) renderAll();
            if (failed) toast(`${n}명 쓰고 멈췄어요: ${failed.message || failed}`, 'error', 8000);
            else toast(stopped ? `${n}명 쓰고 멈췄어요.` : `${n - blank}명 세특을 썼어요. 한 명씩 읽고 고쳐 주세요.${blank ? ` 쓸 근거가 없는 ${blank}명은 빈칸이에요.` : ''}`);
        }
    });
    inBtn.onclick = guarded(async () => {
        await flush();
        openSeteukImport({ where: where(), name: `${subject.name} · ${year} ${term}학기`, onDone: () => load() });
    });
    copyBtn.onclick = guarded(async () => {
        const rows = inClass().filter(s => s.text);
        await navigator.clipboard.writeText(rows.map(s => [s.no, s.name, s.text.replace(/\s*\n+\s*/g, ' ')].join('\t')).join('\n'));
        toast(`${st.cls} ${rows.length}명 세특을 복사했어요(번호·이름·세특 칸).`);
    });
    csvBtn.onclick = () => {
        const head = ['반', '번호', '이름', '세특', '글자 수', '바이트', '근거', '선생님이 고침'];
        const rows = st.data.students.filter(s => s.text).map(s => [s.cls, s.no, s.name, s.text, [...s.text].length, neisBytes(s.text),
            s.basis.map(b => b.title).join(' · '), s.edited ? '예' : '']);
        download(csvBlob([head, ...rows]), `${subject.name}_${year}-${term}학기_세특.csv`.replace(/[\\/:*?"<>|]/g, '_'));
    };

    function renderAll() { renderTop(); renderChips(); renderList(); renderPane(); renderFoot(); }
    function render() {
        if (!st.data.has_plan && !st.data.students.length) {
            clear(top);
            clear(chips);
            clear(opts);
            clear(list, emptyState(`${year}학년도 ${term}학기 ${subject.name} 계획서가 없어요.`, { hint: '평가계획서에 수행평가 줄을 넣으면 그 평가들이 근거가 돼요.' }));
            clear(pane);
            renderFoot();
            return;
        }
        renderAll();
    }

    // 파일을 팝업에 끌어 놓으면 자료로 (스마트폰처럼 끌어 놓기)
    m.box.addEventListener('dragover', e => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); body.classList.add('drop'); } });
    m.box.addEventListener('dragleave', e => { if (!m.box.contains(e.relatedTarget)) body.classList.remove('drop'); });
    m.box.addEventListener('drop', e => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        body.classList.remove('drop');
        addFile(e.dataTransfer.files[0]);
    });
    load(false);
    return m;
}
