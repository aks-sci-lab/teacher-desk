// 한 평가를 여러 반에 — 반 칩 (0.6.170, 선생님 2026-12-07 '한 서식에 반 칩으로').
// 문항은 하나, 반마다 명렬·인증코드·열기·답이 따로(클라우드 평가 하나씩). 칩을 누르면 그 반으로 바뀌고
// ② 열기·③ 받은 답(④ 자리표)이 모두 그 반 것을 보여 줌. [+ 반 더하기] 팝업 = 반 이름 + 학생 수.
// 서버는 desk/api/selfeval.py, 동작은 desk/selfeval.py.
import { api } from '../api.js';
import { el, toast, guarded, modal } from '../ui.js';
import { josa } from '../josa.js';

const ST = { draft: '준비', open: '열림', closed: '닫힘' };

// wb: { cur, reload() } — 올린 평가에서만(첫 반을 올리기 전에는 null)
export function classChips(wb) {
    const d = wb.cur;
    if (!d.cloud_eval) return null;
    const list = d.classes || [];
    const call = guarded(async (body, msg) => {
        await api.post(`/api/evalwb/${d.id}/classes`, body);
        if (msg) toast(msg);
        await wb.reload();
    });
    const chip = c => el('button.wb-class', { type: 'button', ariaPressed: String(!!c.current), dataset: { st: c.status },
        title: c.current ? '지금 보는 반 · 두 번 누르면 이름 바꾸기' : '이 반으로 바꾸기',
        onclick: () => (c.current ? null : call({ action: 'pick', eval_id: c.eval_id })),
        ondblclick: () => askName('반 이름 바꾸기', c.name, name => call({ action: 'rename', eval_id: c.eval_id, name }, '반 이름을 바꿨어요.')) },
    el('b', c.name || '이 반'), el('span', `${ST[c.status] || c.status} · ${c.submitted}/${c.seats}`));
    return el('div.wb-classes',
        el('span.small.muted', '반'),
        list.map(chip),
        el('button.btn.small', { type: 'button', title: '같은 문항으로 다른 반을 더해요(명렬·인증코드·답은 반마다 따로)', onclick: () => addClass(d, list, call) }, '+ 반 더하기'));
}

function askName(title, cur, run) {
    const inp = el('input', { type: 'text', value: cur || '', maxLength: 40, placeholder: '예) 1학년 3반' });
    const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } m.close(); run(v); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) ok(); });
    const m = modal({ title, body: el('div.wb-form', el('label', el('span', '반 이름'), inp),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: ok }, '저장'))) });
    inp.select();
}

function addClass(d, list, call) {
    const first = list.length === 1 && !list[0].name;
    const name = el('input', { type: 'text', maxLength: 40, placeholder: '예) 1학년 4반' });
    const firstName = first ? el('input', { type: 'text', maxLength: 40, placeholder: '예) 1학년 3반' }) : null;
    const n = el('input', { type: 'number', min: 1, max: 120, value: 30, style: 'width: 6em' });
    const ok = () => {
        if (!name.value.trim()) { name.focus(); return; }
        m.close();
        call({ action: 'add', name: name.value.trim(), count: Number(n.value) || 30, first_name: firstName?.value.trim() || '' },
            `${josa(name.value.trim(), '을')} 더했어요. 명렬을 넣고 [▶ 학생에게 열기]를 눌러 주세요.`);
    };
    const m = modal({ title: '+ 반 더하기', body: el('div.wb-form',
        el('p.small', '문항은 그대로 같이 쓰고, 이 반만의 인증코드·명렬·열기·답이 새로 생겨요.'),
        first ? el('label', el('span', '먼저 올린 반 이름'), firstName) : null,
        el('label', el('span', '새 반 이름'), name),
        el('label', el('span', '학생 수(인증코드 개수)'), n),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: ok }, '더하기'))) });
    (firstName || name).focus();
}
