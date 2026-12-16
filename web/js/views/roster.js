// 학교 전체 명렬 한 곳(2026-12-16 선생님 "앱 자체에 명렬 업로드 기능을 만들고 필요하면 명렬을 읽어 오도록").
// 한 번 올리면 평가·설문 반 채우기·채점 앱·세특 초안이 반별로 저절로 읽어 감. 이름은 이 PC(desk.db)에만.
// 설정 '일반'(학교 기본 정보)·평가 진행 화면 명렬 칸에서 엶. 서버는 desk/api/roster.py, 읽기·나누기는 desk/evalroster.py.
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';

// 요약 한 줄: '1학년 10반 350명 · 2학년 …' (없으면 '')
export function rosterLine(st) {
    const g = Object.entries(st?.grades || {});
    return g.map(([k, v]) => `${k}학년 ${v.classes}반 ${v.students}명`).join(' · ');
}

const b64 = file => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('파일을 읽지 못했어요.'));
    r.readAsDataURL(file);
});

// onSaved(요약) — 올린 뒤 부르는 쪽이 할 일(평가 반 다시 채우기 등)
export async function openWholeRoster({ onSaved = null } = {}) {
    let st = {};
    try { st = await api.get('/api/roster'); } catch { /* 요약을 못 읽어도 올리기는 됨 */ }
    const now = rosterLine(st);
    const ta = el('textarea.wb-roster', { rows: 8, placeholder: '엑셀에서 학번·이름 두 칸(또는 학년·반·번호·이름)을 복사해 붙여 넣어요\n예)\n10101\t김가온\n10102\t이하늘' });
    const grade = el('select', el('option', { value: '' }, '학년이 명렬에 있어요'), ['1', '2', '3'].map(g => el('option', { value: g }, `학년 없는 줄은 ${g}학년`)));
    const send = guarded(async body => {
        const r = await api.post('/api/roster', { ...body, grade: Number(grade.value) || null });
        m.close();
        toast(`${r.saved_grades.map(g => `${g}학년`).join('·')} 명렬 ${r.saved}명을 저장했어요. 평가·채점이 반별로 같이 써요.`, 'info', 6000);
        await onSaved?.(r);
    });
    const pick = el('input', { type: 'file', accept: '.xlsx,.csv,.txt', hidden: true, onchange: async () => { const f = pick.files[0]; if (f) send({ file: await b64(f), name: f.name }); } });
    const drop = el('div.wb-dropzone', { tabIndex: 0, role: 'button', onclick: () => pick.click(),
        onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } },
        ondragover: e => e.preventDefault(),
        ondrop: async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) send({ file: await b64(f), name: f.name }); } },
    el('b', '📂 명렬 엑셀 파일을 여기에 끌어 놓거나 눌러서 고르기'), el('div.small.muted', '나이스에서 받은 학생 명렬(.xlsx·.csv)을 그대로 올려도 돼요'), pick);
    const m = modal({ title: '📋 학교 전체 명렬', wide: true, body: el('div.wb-form',
        el('p.small', now ? `지금: ${now}` : '아직 전체 명렬이 없어요. 한 번만 올리면 돼요.'),
        el('p.hint', '평가·설문 반을 더할 때, 채점할 때 이 명렬에서 반별 학생을 저절로 읽어 와요. 올린 학년만 바뀌고 다른 학년은 그대로예요. 이름은 이 PC 에만 저장되고 클라우드·AI 로 보내지 않아요.'),
        drop,
        ta,
        el('div.wb-foot', grade, el('span.grow'),
            el('button.btn.primary', { type: 'button', onclick: () => { if (ta.value.trim()) send({ text: ta.value }); else ta.focus(); } }, '붙여 넣은 명렬 저장'))) });
}
