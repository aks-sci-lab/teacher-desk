// 밖에서 쓴 세특 불러오기 (선생님 2026-12-28 "엑셀이나 한글 파일, 다른 AI에서 작성한 세특이야")
// [세특 쓰기] 팝업 아래 [세특 불러오기] → 이 창: ① 파일을 놓거나 글을 붙여 넣음 ② 학생별로 맞춘 것을 보고 고른 학생만 넣음.
// 저절로 고르는 것은 명렬과 이름이 맞고 아직 글이 없는 학생뿐. 나머지는 까닭과 함께 보여 주고 선생님이 고름(desk/seteuk_import.py)
import { api } from '../api.js';
import { el, clear, toast, guarded, modal, loadingState } from '../ui.js';

const FILES = /\.(xlsx|csv|hwpx?|docx|txt|md)$/i;
const WHY = {
    number: '이름은 있는데 반·번호가 명렬과 달라요', name: '명렬에 없는 이름이에요', noname: '이름이 없어 번호로만 맞췄어요',
    who: '누구 글인지 적혀 있지 않아요', twins: '이름이 같은 학생이 둘 이상이에요', dup: '한 학생 글이 둘 이상이에요', noroster: '맞춰 볼 명렬이 없어요',
};
const GROUPS = [
    { key: 'ok', title: '넣을 학생', hint: '이름이 명렬과 맞아요' },
    { key: 'old', title: '이미 글이 있는 학생', hint: '고른 학생만 지금 글을 덮어써요' },
    { key: 'check', title: '확인할 글', hint: '학생을 고르고 표시한 글만 들어가요' },
    { key: 'long', title: '너무 긴 글', hint: '한 학생 글이 맞는지 봐 주세요. 넣지 않아요' },
    { key: 'same', title: '이미 같은 글', hint: '넣지 않아도 돼요' },
];
export const keyOf = t => (t ? `${t.cls}|${t.no}` : '');
export function groupOf(x, max) {
    if (x.chars > max) return 'long';
    if (x.why) return 'check';
    return x.same ? 'same' : x.old.trim() ? 'old' : 'ok';
}
// 고른 줄 가운데 같은 학생이 둘이면 그 학생 열쇠들
export function clashes(rows) {
    const seen = new Set();
    const bad = new Set();
    for (const x of rows) { const k = keyOf(x.to); if (seen.has(k)) bad.add(k); seen.add(k); }
    return bad;
}

const toBase64 = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',', 2)[1] || '');
    r.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    r.readAsDataURL(file);
});

// where: { subject, year, term }, name: 과목 이름, onDone(): 넣거나 되돌린 뒤 [세특 쓰기] 다시 읽기
export function openSeteukImport({ where, name, onDone }) {
    let data = null;
    let on = new Set();
    let busy = false;
    const body = el('div.ski');
    const back = el('button.btn', { type: 'button', hidden: true, onclick: () => { data = null; render(); } }, '다른 글 불러오기');
    const prog = el('span.sk-prog', { role: 'status' });
    const main = el('button.btn.primary', { type: 'button' });
    const m = modal({ title: `세특 불러오기 — ${name}`, size: 'big', keep: true, body, foot: [el('span.foot-left', back), prog, main] });

    const paste = el('textarea.input.ski-paste', { rows: 9, 'aria-label': '세특 글 붙여 넣기',
        placeholder: '엑셀에서 반·번호·이름·세특 칸을 복사해 붙여 넣거나, 다른 AI 가 쓴 글을 그대로 붙여 넣어 주세요.\n\n예)\n1반 3번 김가온\n전자기 유도 실험에서 …',
        oninput: () => renderFoot() });
    const read = guarded(async src => {
        if (busy) return;
        busy = true;
        clear(body, loadingState('학생별로 맞추는 중…'));
        renderFoot();
        try {
            data = await api.post('/api/seteuk/import/read', { ...where, ...src });
            for (const x of data.rows) x.g = groupOf(x, data.max);
            on = new Set(data.rows.filter(x => x.ok).map(x => x.i));
        } finally {
            busy = false;
            if (body.isConnected) render();
        }
    });
    const readFile = guarded(async file => {
        if (!file) return;
        if (!FILES.test(file.name)) { toast('엑셀(.xlsx)·CSV·한글·워드(.docx)·텍스트 파일만 읽을 수 있어요. 다른 파일은 글을 복사해 붙여 넣어 주세요.', 'warn'); return; }
        await read({ name: file.name, data: await toBase64(file) });
    });
    const picker = el('input', { type: 'file', accept: '.xlsx,.csv,.hwp,.hwpx,.docx,.txt,.md', hidden: true, 'data-autosave': '1',
        onchange: e => { readFile(e.target.files[0]); e.target.value = ''; } });

    function renderInput() {
        clear(body,
            el('div.ski-drop', el('span', '파일을 여기에 끌어 놓거나'), el('button.btn', { type: 'button', onclick: () => picker.click() }, '파일 고르기'),
                el('span.small.muted', '엑셀 · CSV · 한글 · 워드 · 텍스트')), picker,
            paste,
            el('p.small.muted', '파일과 글은 이 PC 안에서만 읽고 AI 로 보내지 않아요. 다음 화면에서 학생을 확인한 뒤에 넣어요.'));
    }

    const chosen = () => data.rows.filter(x => on.has(x.i) && x.to);
    const setTo = (x, v) => {
        const s = data.students.find(t => keyOf(t) === v);
        x.to = s ? { cls: s.cls, no: s.no } : null;
        x.old = s ? s.old : '';
        if (x.to) on.add(x.i); else on.delete(x.i);
        renderRows();
    };
    const label = t => { const s = data.students.find(y => keyOf(y) === keyOf(t)); return `${t.cls} ${t.no}번 ${s?.name || ''}`.trim(); };
    function row(x, bad) {
        const check = x.g === 'check';
        const wrote = [x.cls, x.no ? `${x.no}번` : '', x.name].filter(Boolean).join(' ');
        const box = ['long', 'same'].includes(x.g) ? null : el('input', { type: 'checkbox', checked: on.has(x.i), disabled: !x.to, 'data-autosave': '1',
            'aria-label': `${x.to ? label(x.to) : wrote || '학생 모름'} 넣기`, onchange: e => { if (e.target.checked) on.add(x.i); else on.delete(x.i); renderRows(); } });
        return el(`div.ski-row${on.has(x.i) ? '.on' : ''}`, el('span.ski-box', box),
            el('div.ski-who',
                check && data.students.length
                    ? el('select.input', { 'data-autosave': '1', 'aria-label': `${wrote || '학생 모름'} 글을 넣을 학생`, onchange: e => setTo(x, e.target.value) },
                        el('option', { value: '' }, '학생 고르기'),
                        data.students.map(t => el('option', { value: keyOf(t), selected: keyOf(t) === keyOf(x.to) }, label(t))))
                    : el('b', x.to ? label(x.to) : wrote || '학생 모름'),
                check ? el('span.small.ski-why', `${WHY[x.why] || ''}${wrote ? ` · 적힌 학생 ${wrote}` : ''}`) : null,
                on.has(x.i) && bad.has(keyOf(x.to)) ? el('span.small.ski-bad', '같은 학생을 두 번 골랐어요') : null,
                el(`span.small${x.over ? '.ski-bad' : '.muted'}`, `${x.chars.toLocaleString('ko-KR')}자 · ${x.bytes.toLocaleString('ko-KR')}바이트${x.over ? ' — 넘침' : ''}`)),
            el('div.ski-text', el('p', x.text), x.old.trim() && !x.same ? el('details', el('summary', '지금 글 보기'), el('p.muted', x.old)) : null));
    }
    function renderRows() {
        const top = body.scrollTop;
        const bad = clashes(chosen());
        clear(body, data.roster ? null : el('p.ski-bad', '이 학년 명렬이 없어 이름을 맞춰 볼 수 없어요. 명렬을 먼저 올리면 학생별로 저절로 맞춰요.'),
            GROUPS.map(g => {
                const rows = data.rows.filter(x => x.g === g.key);
                if (!rows.length) return null;
                const can = ['old', 'check', 'ok'].includes(g.key) ? rows.filter(x => x.to) : [];
                const all = can.length > 0 && can.every(x => on.has(x.i));
                return el('section.ski-group',
                    el('div.sk-row', el('h3', `${g.title} ${rows.length}`), el('span.small.muted', g.hint), el('span.grow'),
                        can.length > 1 ? el('button.linkbtn.small', { type: 'button', onclick: () => { can.forEach(x => (all ? on.delete(x.i) : on.add(x.i))); renderRows(); } },
                            all ? '모두 빼기' : '모두 고르기') : null),
                    rows.map(x => row(x, bad)));
            }));
        body.scrollTop = top;
        renderFoot();
    }
    function renderFoot() {
        back.hidden = !data || busy;
        if (!data) {
            prog.textContent = '';
            main.textContent = '학생별로 맞춰 보기';
            main.disabled = busy || !paste.value.trim();
            return;
        }
        const n = chosen().length;
        const bad = clashes(chosen()).size;
        prog.textContent = bad ? '같은 학생을 두 번 골랐어요' : '';
        main.textContent = n ? `${n}명 넣기` : '넣을 학생을 골라 주세요';
        main.disabled = busy || !n || !!bad;
    }
    function render() { if (data) renderRows(); else renderInput(); renderFoot(); }

    const save = guarded(async () => {
        if (busy) return;
        busy = true;
        renderFoot();
        let r;
        try {
            r = await api.post('/api/seteuk/import', { ...where, rows: chosen().map(x => ({ ...x.to, text: x.text, old: x.old })) });
        } finally {
            busy = false;
            renderFoot();
        }
        m.close();
        await onDone();
        const skip = r.skipped.length ? ` 그사이 글이 바뀐 ${r.skipped.length}명은 넣지 않았어요.` : '';
        if (!r.saved) { toast(`넣은 글이 없어요.${skip}`, 'warn'); return; }
        toast(`${r.saved}명 세특을 넣었어요.${skip}`, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
            const u = await api.post('/api/seteuk/import/undo', { ...where, rows: r.undo });
            await onDone();
            toast(`${u.restored}명을 되돌렸어요.${u.kept ? ` 그 뒤 고친 ${u.kept}명은 그대로 두었어요.` : ''}`);
        }) } });
    });
    main.onclick = () => (data ? save() : read({ text: paste.value }));

    m.box.addEventListener('dragover', e => { if (!data && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); body.classList.add('drop'); } });
    m.box.addEventListener('dragleave', e => { if (!m.box.contains(e.relatedTarget)) body.classList.remove('drop'); });
    m.box.addEventListener('drop', e => {
        if (!e.dataTransfer?.files?.length) return;
        e.preventDefault();
        body.classList.remove('drop');
        if (!data) readFile(e.dataTransfer.files[0]);
    });
    render();
    paste.focus();
    return m;
}
