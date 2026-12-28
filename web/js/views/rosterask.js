// 학생 명단을 저장할 때 같은 번호의 이름이 달라졌으면 한 번 묻고, 바꾸기 전 것을 보관·되돌리기 (2026-12-25 점검 54). 서버는 desk/rosterchange.py
import { api } from '../api.js';
import { el, clear, guarded, toast, modal, askConfirm, whenLabel } from '../ui.js';
import { emit } from '../shell.js';
import { loadStudents } from '../store.js';

const CHOICES = [
    ['new', '새 학년도예요', '작년 것은 보관하고 빈칸으로 시작'],
    ['move', '번호만 바뀌었어요', '전학 온 학생·전학 간 학생이 있을 때도 이것'],
    ['name', '이름만 고쳤어요', '같은 학생인데 글자가 틀렸거나 이름이 바뀜'],
];

// 여럿이 명단에서 빠질 때 (12-28: 두 명만 붙여넣고 저장하면 나머지가 묻지 않고 사라졌음) → 'keep' 적은 학생만 고침, 'drop' 그대로 뺌, null 그만두기
function askDrop(rows, drop, pasted) {
    return new Promise(resolve => {
        let answer = null;
        const pick = v => () => { answer = v; m.close(); };
        const keep = pasted && el('button.btn.primary', { type: 'button', onclick: pick('keep') }, `${rows.length}명만 고치기`);
        const m = modal({
            title: `${drop.length}명이 명단에서 빠져요`, size: 'small', guard: false, backdropClose: false,
            body: el('div.modal-pad.confirm-body',
                el('p', pasted ? `붙여넣은 ${rows.length}명만 고칠까요? 나머지 ${drop.length}명은 그대로 두어요.` : `남은 ${rows.length}명으로 명단을 바꿀까요?`),
                el('p.small.muted', '빼고 저장해도 바꾸기 전 명단은 보관해 두고, [학생 명단] 맨 아래에서 되돌릴 수 있어요.')),
            foot: [el('button.btn', { type: 'button', onclick: pick(null) }, '취소'),
                el('button.btn', { type: 'button', onclick: pick('drop') }, `${drop.length}명 빼고 저장`), keep],
            onClose: () => resolve(answer),
        });
        (keep || m.box.querySelector('button'))?.focus();
    });
}

// 이미 빠졌던 학생과 이름이 같은 학생이 올 때 (12-28: 이름만 같은 전입생에게 앞 학생의 메모·출결이 붙었음). 권하지 않고 고르게 함 → true·false, 그만두면 null
function askSame(back) {
    return new Promise(resolve => {
        let answer = null;
        const pick = v => () => { answer = v; m.close(); };
        const m = modal({
            title: '같은 학생인가요?', size: 'small', guard: false, backdropClose: false,
            body: el('div.modal-pad.confirm-body',
                el('p', '명단에서 빠졌던 학생과 이름이 같아요.'),
                el('p.ra-names', back.slice(0, 5).map(b => el('span', `${b.name} (전에 ${b.old}번, 지금 ${b.number}번)`)), back.length > 5 ? el('span', `등 ${back.length}명`) : null),
                el('p.small.muted', '같은 학생이면 그때의 메모·자리·역할·제출물과 올해 출결 기록을 이어요. 학부모 연락처는 돌아오지 않으니 비어 있으면 다시 적어 주세요. 다른 학생이면 빈칸으로 시작하고 앞 학생 것은 보관해요.'),
                back.some(b => b.old === b.number) && el('p.small.muted', "번호까지 같은 다른 학생이면, 앞 학생의 올해 출결과 상담 기록에는 이름 뒤에 '(전출)'을 붙여 나눠요.")),
            foot: [el('button.btn', { type: 'button', onclick: pick(null) }, '취소'),
                el('button.btn', { type: 'button', onclick: pick(false) }, '다른 학생이에요'),
                el('button.btn', { type: 'button', onclick: pick(true) }, '같은 학생이에요')],
            onClose: () => resolve(answer),
        });
        m.box.querySelector('.modal-foot button')?.focus();
    });
}

// 저장할 줄과 답 {rows, how, same, kept: 보관이 생기나, votes: 묻지 않고 끝나는 투표 수}. 그만두면 null. pasted: 붙여넣은 명단인지(직접 고치기면 뺀 줄이 분명함)
export async function askSave(rows, students, pasted) {
    let q = await api.post('/api/students/check', { rows });
    if (q.drop.length) {
        const answer = await askDrop(rows, q.drop, pasted);
        if (!answer) return null;
        if (answer === 'keep') {
            const stay = new Set(q.drop);
            rows = [...rows, ...students.filter(s => stay.has(s.number)).map(s => ({ number: s.number, name: s.name }))].sort((a, b) => a.number - b.number);
            q = await api.post('/api/students/check', { rows });
        }
    }
    let same;
    if (q.back.length) {
        same = await askSame(q.back);
        if (same === null) return null;
        q = await api.post('/api/students/check', { rows, same });
    }
    const how = q.ask ? await askRoster(q) : undefined;
    return how === null ? null : { rows, how, same, kept: q.out, votes: q.votes };
}

// 한두 명이 딴 이름으로 바뀌면 서버가 권하지 않음(suggest 없음): 고를 때까지 저장 단추를 잠가 둠
// → 'new'·'move'·'name', 그만두면 null
function askRoster(q) {
    return new Promise(resolve => {
        let how = q.suggest;
        let answer = null;
        const ok = el('button.btn.primary', { type: 'button', disabled: !how, onclick: () => { answer = how; m.close(); } }, '이대로 저장');
        const shown = q.changed.slice(0, 5);
        const cards = el('div.ra-list', { role: 'radiogroup', 'aria-label': '무엇이 달라졌나요' }, CHOICES.map(([id, name, hint]) =>
            el('label.ra-card',
                el('input', { type: 'radio', name: 'roster-how', value: id, checked: id === how, onchange: () => { how = id; ok.disabled = false; } }),
                el('span', el('b', id === 'new' ? `새 학년도예요 (${q.year}학년도)` : name), id === q.suggest ? el('span.ra-tip', '권함') : null,
                    el('span.ra-hint', hint),
                    el('ul', q.lines[id].map(t => el('li', t)))))));
        const m = modal({
            title: `같은 번호의 이름이 ${q.changed.length}명 달라졌어요`, guard: false, backdropClose: false,
            body: el('div.modal-pad.ra',
                el('p.ra-names', shown.map(c => el('span', `${c.number}번 ${c.old} → ${c.new}`)), q.changed.length > shown.length ? el('span', `등 ${q.changed.length}명`) : null),
                !q.suggest && el('p', '이름을 바꾼 학생인가요, 새로 온 학생인가요? 하나를 골라 주세요.'),
                cards,
                el('p.small.muted', '무엇을 골라도 바꾸기 전 것을 보관해 두고, 나중에 [학생 명단] 맨 아래에서 되돌릴 수 있어요.')),
            foot: [el('button.btn', { type: 'button', onclick: () => m.close() }, '취소'),
                ok],
            onClose: () => resolve(answer),
        });
        // 권하는 답이 있으면 그 답에, 없으면 [취소]에: 맨 위 '새 학년도'에 두면 스페이스 한 번에 골라졌음 (12-28)
        (cards.querySelector('input:checked') || m.box.querySelector('.modal-foot button'))?.focus();
    });
}

async function goBack(id, after) {
    const r = await api.post(`/api/class/archive/${id}/restore`, {});
    await loadStudents();
    emit('data-changed');
    toast(r.skipped ? `되돌렸어요. 그 사이 고친 출결·상담 기록 ${r.skipped}건은 그대로 두었어요` : '되돌렸어요. 되돌리기 전 것도 보관했어요', 'info', 8000, { key: 'roster' });
    after?.();
}

// 저장 뒤 알림의 [되돌리기]: 방금 보관한 것(목록 맨 위)
export async function savedToast(message, after) {
    const [last] = await api.get('/api/class/archive');
    toast(message, 'info', 8000, last ? { key: 'roster', action: { label: '되돌리기', onClick: guarded(() => goBack(last.id, after)) } } : {});
}

// [수업]을 3월에 처음 열어 작년 ✓ 를 저절로 넘겼을 때 한 번 알림 (desk/lessonyear.py)
export const lessonRolled = (r, after) => toast(`${r.year}학년도 진도 ✓ 는 보관하고 새로 시작했어요. 차시와 자료는 그대로예요`, 'info', 8000,
    { key: 'roster', action: { label: '되돌리기', onClick: guarded(() => goBack(r.id, after)) } });

async function openArchive(a) {
    const v = await api.get(`/api/class/archive/${a.id}`);
    const table = (heads, rows) => el('table.tbl', el('thead', el('tr', heads.map(h => el('th', h)))), el('tbody', rows.map(r => el('tr', r.map(c => el('td', c))))));
    modal({
        title: a.label, wide: true,
        body: el('div.modal-pad.ra',
            el('p.small.muted', `${whenLabel(v.created_at)}에 보관했어요. 여기서는 보기만 해요.`),
            v.seats && [el('h3', '자리 (위가 칠판)'), el('div.ra-seats', { style: `--cols: ${v.seats.cols}` }, v.seats.cells.map(c => el('span', c)))],
            v.students.length ? [el('h3', '학생'), table(['번호', '이름', '특징 메모', '역할', '안 낸 제출물'],
                v.students.map(s => [`${s.number}번`, s.name, s.memo, s.roles.join(', '), s.missing.join(', ')]))] : null,
            v.tasks.length ? [el('h3', '제출물'), table(['항목', '마감', '냄'], v.tasks.map(t => [t.title, t.due || '', `${t.done} / ${t.total}명`]))] : null,
            v.lessons.length ? [el('h3', '진도'), table(['과목', '반마다 끝낸 차시'],
                v.lessons.map(l => [l.title, l.classes.map(c => `${c.cls} ${c.done}/${l.total}`).join(' · ')]))] : null),
    });
}

// 학생 명단 창 맨 아래 '보관한 자료'
export function archiveBox(after) {
    const box = el('div');
    guarded(async () => {
        const list = await api.get('/api/class/archive');
        if (!list.length) return;
        const row = a => el('div.row',
            el('span', el('b', a.label), el('span.small.muted', ` ${whenLabel(a.created_at)}`)),
            el('button.btn.small', { type: 'button', onclick: guarded(() => openArchive(a)) }, '보기'),
            el('button.btn.small', { type: 'button', onclick: guarded(async () => {
                if (!await askConfirm({ title: '이때로 되돌릴까요?', ok: '되돌리기',
                    message: a.kind === 'lesson' ? '진도표의 반과 ✓ 를 보관한 그대로 돌려놓아요. 지금 것도 먼저 보관해서 다시 되돌릴 수 있어요.'
                        : '학생 명단·메모·자리·역할·제출물을 보관한 그대로 돌려놓아요. 지금 것도 먼저 보관해서 다시 되돌릴 수 있어요.' })) return;
                await goBack(a.id, after);
            }) }, '되돌리기'));
        clear(box, el('h2', '보관한 자료'), el('div.ra-arch', list.slice(0, 5).map(row),
            list.length > 5 ? el('details', el('summary', `더 보기 (${list.length - 5}개)`), list.slice(5).map(row)) : null));
    })();
    return box;
}
