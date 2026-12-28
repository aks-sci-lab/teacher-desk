// 학교 전체 명렬 한 곳(2026-12-16 선생님 "앱 자체에 명렬 업로드 기능을 만들고 필요하면 명렬을 읽어 오도록").
// 한 번 올리면 평가·설문 반 채우기·채점 앱·세특 초안이 반별로 저절로 읽어 감. 이름은 이 PC(desk.db)에만.
// 설정 '일반'(학교 기본 정보)·평가 진행 화면 명렬 칸에서 엶. 서버는 desk/api/roster.py, 읽기·나누기는 desk/evalroster.py.
import { api } from '../api.js';
import { el, toast, guarded, modal, askConfirm } from '../ui.js';

// 학년도(12-28): 명렬마다 학년도가 붙어, 3월에 새 명렬을 올려도 지난 평가는 그 학년도 명렬로 이름을 보임(desk/rosteryears.py).
// 요약 한 줄: '1학년 10반 350명(2026학년도) · 2학년 …' (없으면 '')
export function rosterLine(st) {
    const g = Object.entries(st?.grades || {});
    return g.map(([k, v]) => `${k}학년 ${v.classes}반 ${v.students}명${v.year ? `(${v.year}학년도)` : ''}`).join(' · ');
}

const b64 = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    r.readAsDataURL(file);
});

const yearName = x => (x.year ? `${x.year}학년도` : `${x.until}학년도까지`);

// 지금 명렬(학년마다 학년도 고르기)·지난 명렬·되돌리기. change(주소, 보낼 것, 알림 글): 서버에 적고 이 칸을 다시 그림
function rosterState(st, change) {
    const now = st.now || new Date().getFullYear();
    const years = y => [...new Set([now + 1, now, now - 1, now - 2, y].filter(Boolean))].sort((a, b) => b - a);
    const rows = Object.entries(st.grades || {}).map(([g, v]) => el('div.wb-rosterrow',
        el('b', `${g}학년`), el('span', `${v.classes}반 ${v.students}명`),
        v.mine ? el('span.muted', '우리 반 명단에서 읽어요')
            : el('select', { 'aria-label': `${g}학년 명렬의 학년도`, title: '이 명렬이 몇 학년도 학생인지',
                onchange: e => { const y = Number(e.target.value); if (y) change('/api/roster/year', { grade: Number(g), year: y }, `${g}학년 명렬을 ${y}학년도로 적었어요.`); } },
            v.year ? null : el('option', { value: '' }, '학년도를 골라 주세요'),
            years(v.year).map(y => el('option', { value: y, selected: y === v.year }, `${y}학년도`)))));
    const past = st.past || [], undo = st.undo || [];
    return el('div.wb-rosternow',
        rows.length ? el('div', rows) : el('p.small', '아직 전체 명렬이 없어요. 한 번만 올리면 돼요.'),
        Object.values(st.grades || {}).some(v => !v.mine && !v.year)
            ? el('p.hint', '학년도가 없는 명렬은 고르기 전까지 올해까지의 평가에만 써요. 골라 두면 새 명렬을 올려도 지난 평가 이름이 그대로예요.') : null,
        past.length ? el('p.small.muted', `지난 명렬: ${past.map(x => `${yearName(x)} ${x.grade}학년 ${x.students}명`).join(' · ')} (지난 평가가 읽어요)`) : null,
        undo.length ? el('details.small', el('summary', `바꾸기 전 명렬 ${undo.length}개 (30일 동안 보관)`),
            undo.map(x => el('div.wb-rosterrow', el('span', `${yearName(x)} ${x.grade}학년 ${x.classes}반 ${x.students}명`), el('span.muted', `${x.at.slice(5, 16)} 까지 쓰던 것`),
                el('button.btn.small', { type: 'button', onclick: () => change('/api/roster/undo', { id: x.id }, `${x.grade}학년 명렬을 되돌렸어요.`) }, '되돌리기')))) : null);
}

// onSaved(요약) — 올리거나 학년도를 고친 뒤 부르는 쪽이 할 일(평가 반 다시 채우기 등)
export async function openWholeRoster({ onSaved = null } = {}) {
    let st = {};
    try { st = await api.get('/api/roster'); } catch { /* 요약을 못 읽어도 올리기는 됨 */ }
    const state = el('div');
    const draw = () => state.replaceChildren(rosterState(st, guarded(async (path, body, done) => {
        st = await api.post(path, body);
        draw();
        toast(done);
        await onSaved?.(st);
    })));
    draw();
    // 3~12월은 올해 것, 새 학기를 준비하는 1~2월은 올해 것인지 새 학년도 것인지 꼭 고르게
    const thisYear = st.now || new Date().getFullYear(), early = new Date().getMonth() < 2;
    const year = el('select', { 'aria-label': '올릴 명렬의 학년도' }, early ? el('option', { value: '' }, '몇 학년도 명렬인가요?') : null,
        [thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map(y => el('option', { value: y, selected: !early && y === thisYear }, `${y}학년도 명렬`)));
    const ta = el('textarea.wb-roster', { rows: 6, placeholder: '엑셀에서 학번·이름 두 칸(또는 학년·반·번호·이름)을 복사해 붙여 넣어요\n예)\n10101\t김가온\n10102\t이하늘' });
    const grade = el('select', el('option', { value: '' }, '학년이 명렬에 있어요'), ['1', '2', '3'].map(g => el('option', { value: g }, `학년 없는 줄은 ${g}학년`)));
    const send = guarded(async body => {
        if (!year.value) { toast('몇 학년도 명렬인지 먼저 골라 주세요.', 'warn'); year.focus(); return; }
        const full = { ...body, grade: Number(grade.value) || null, year: Number(year.value) };
        let r = await api.post('/api/roster', full);
        if (r.ask) {
            const gs = r.ask.map(g => `${g}학년`).join('·');
            const yes = await askConfirm({ title: `${r.year}학년도 명렬이 맞나요?`, ok: `${r.year}학년도로 바꾸기`, cancel: '학년도 다시 고르기',
                message: `이미 있는 ${r.year}학년도 ${gs} 명렬과 학생이 절반 넘게 달라요.\n새 학년도 명렬이면 학년도를 바꿔서 올려 주세요. 그대로 바꾸면 ${r.year}학년도 평가에 이 학생들 이름이 보여요.` });
            if (!yes) { year.focus(); return; }
            r = await api.post('/api/roster', { ...full, ok: true });
        }
        m.close();
        toast(`${r.saved_year}학년도 ${r.saved_grades.map(g => `${g}학년`).join('·')} 명렬 ${r.saved}명을 저장했어요. 평가·채점이 반별로 같이 써요.`, 'info', 6000);
        await onSaved?.(r);
    });
    const pick = el('input', { type: 'file', accept: '.xlsx,.csv,.txt', hidden: true, onchange: async () => { const f = pick.files[0]; if (f) await send({ file: await b64(f), name: f.name }); pick.value = ''; } });
    const drop = el('div.wb-dropzone', { tabIndex: 0, role: 'button', onclick: () => pick.click(),
        onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } },
        ondragover: e => e.preventDefault(),
        ondrop: async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) send({ file: await b64(f), name: f.name }); } },
    el('b', '📂 명렬 엑셀 파일을 여기에 끌어 놓거나 눌러서 고르기'), el('div.small.muted', '나이스에서 받은 학생 명렬(.xlsx·.csv)을 그대로 올려도 돼요'), pick);
    const m = modal({ title: '학교 전체 명렬', wide: true, body: el('div.wb-form',
        state,
        el('p.hint', '평가·설문 반을 더할 때, 채점할 때 이 명렬에서 반별 학생을 저절로 읽어 와요. 올린 학년만 바뀌고, 지난 평가는 그 학년도 명렬로 이름을 보여요. 이름은 이 PC 에만 저장되고 클라우드·AI 로 보내지 않아요.'),
        el('div.wb-foot', year, grade),
        drop,
        ta,
        el('div.wb-foot', el('span.grow'),
            el('button.btn.primary', { type: 'button', onclick: () => { if (ta.value.trim()) send({ text: ta.value }); else ta.focus(); } }, '붙여 넣은 명렬 저장'))) });
}
