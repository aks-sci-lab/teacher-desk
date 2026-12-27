// 한 평가를 여러 반에 — 반 칩 (0.6.170, 선생님 2026-12-07 '한 서식에 반 칩으로').
// 문항은 하나, 반마다 명렬·인증코드·열기·답이 따로(클라우드 평가 하나씩). 칩을 누르면 그 반으로 바뀌고
// ② 열기·③ 받은 답(④ 자리표)이 모두 그 반 것을 보여 줌. [+ 반 더하기] 팝업 = 반 여럿 고르기(classPicker) + 학생 수.
// 서버는 desk/api/selfeval.py, 동작은 desk/selfeval.py.
import { wantFresh } from './evalwb-pull.js';
import { api } from '../api.js';
import { el, toast, guarded, modal, askConfirm } from '../ui.js';
import { josa } from '../josa.js';
import { rowMenu, moreButton } from '../ctxmenu.js';
import { openWholeRoster } from './roster.js';

const ST = { draft: '준비', open: '열림', closed: '닫힘', gone: '클라우드에서 지움' };   // gone: 받은 답만 이 PC 에 남음(보기만)
const onCloud = list => list.filter(c => c.status !== 'gone');

// 학생에게 열려 있거나 이미 답을 낸 반이 있나 (선생님 2026-12-16 "진행 중인 설문이나 수행평가는 수정할 때 확인하도록").
// → null(아무도 안 씀) 또는 { open: 열린 반 이름들, answered: 답을 낸 학생 수 }
export function liveInfo(d) {
    if (!d?.cloud_eval) return null;
    const list = onCloud(d.classes?.length ? d.classes : [{ name: '', status: d.cloud_eval.status, submitted: d.cloud_eval.submitted, entered: d.cloud_eval.entered }]);
    const open = list.filter(c => c.status === 'open').map(c => c.name || '이 반');
    const answered = list.reduce((n, c) => n + (c.submitted || 0), 0);
    const entered = list.reduce((n, c) => n + (c.entered || 0), 0);
    return open.length || answered || entered ? { open, answered, entered } : null;
}

// 열린 평가를 고치기 전에 한 번 묻기. what: '문항' 처럼 고치는 것, publish: 학생 화면에 바로 나가는 [⟳ 다시 올리기] 인지
export function liveConfirm(info, { publish = false } = {}) {
    const who = [info.open.length ? `${info.open.join('·')} 학생에게 지금 열려 있어요.` : '', info.answered ? `이미 ${info.answered}명이 답을 냈어요.` : info.entered ? `이미 ${info.entered}명이 들어와 쓰고 있어요.` : ''].filter(Boolean).join(' ');
    return askConfirm({
        title: publish ? '학생 화면을 바꿀까요?' : '진행 중인 평가를 고칠까요?',
        message: [who,
            publish ? '다시 올리면 학생이 화면을 새로 고칠 때 문항이 바뀌어요. 지운 문항에 쓴 답은 받은 답에서 빠지고, 바꾼 문항은 이미 쓴 답과 맞지 않을 수 있어요.'
                : '고친 문항은 [⟳ 고친 문항 다시 올리기]를 눌러야 학생 화면에 나가요. 문항을 지우거나 바꾸면 이미 쓴 답과 맞지 않을 수 있어요.',
            publish ? '' : '고치기로 하면 이 평가를 보는 동안에는 다시 묻지 않아요.'].filter(Boolean).join('\n'),
        ok: publish ? '다시 올리기' : '고치기', cancel: '그만두기',
    });
}

// 반 정리(2026-12-16 선생님 "양식이 안맞는거 같아"·"명렬이 있는데 왜 명렬은 참고 안해?"): 이름이 '1-1' 한 양식이 아니거나
// 같은 반이 겹치거나 명렬 없는 반이 있으면, 이 평가를 처음 그릴 때 한 번 서버에 맡김(답 없는 겹친 반은 저절로 지움·데스크 명렬로 채움).
const tidied = new Map();   // 평가 번호 → 남은 겹친 반 이름들(답이 있어 그대로 둔 것)
function needTidy(list) {
    const keys = list.map(c => c.key).filter(Boolean);
    return list.some(c => c.name && c.key !== c.name) || new Set(keys).size < keys.length
        || list.some(c => !c.named && !c.entered && !c.submitted && c.status !== 'open');
}
async function tidyOnce(wb) {
    const d = wb.cur;
    if (tidied.has(d.id) || !d.cloud) return;
    tidied.set(d.id, []);
    try {
        const r = await api.post(`/api/evalwb/${d.id}/classes`, { action: 'tidy' });
        tidied.set(d.id, r.left || []);
        const said = [r.renamed ? `반 이름 ${r.renamed}개를 '1-1' 모양으로 맞췄어요` : '', r.dropped ? `겹친 빈 반 ${r.dropped}개를 지웠어요` : '',
            r.filled ? `${r.filled}개 반에 데스크 명렬을 넣었어요` : ''].filter(Boolean);
        if (said.length || r.left?.length) await wb.reload();
        if (said.length) toast(`${said.join(' · ')}.`, 'info', 6000);
    } catch (e) { toast(e.message || '반을 정리하지 못했어요.', 'warn'); }
}

// wb: { cur, reload() } — 올린 평가에서만(첫 반을 올리기 전에는 null)
export function classChips(wb) {
    const d = wb.cur;
    if (!d.cloud_eval) return null;
    const list = d.classes || [];
    if (!tidied.has(d.id) && needTidy(onCloud(list))) setTimeout(() => tidyOnce(wb), 0);
    const left = tidied.get(d.id) || [];
    const call = guarded(async (body, msg) => {
        await api.post(`/api/evalwb/${d.id}/classes`, body);
        if (msg) toast(msg);
        await wb.reload();
    });
    const remove = async c => {
        if (await askRemove(c)) call({ action: 'remove', eval_id: c.eval_id }, `${josa(c.name || '이 반', '을')} 지웠어요.`);
    };
    const rename = c => askName('반 이름 바꾸기', c.name, name => call({ action: 'rename', eval_id: c.eval_id, name }, '반 이름을 바꿨어요.'));
    // 이름 바꾸기·지우기는 칩 옆 ⋯ 하나에 (전에는 이름 바꾸기가 두 번 누르기로만 됨, 12-25). 오른쪽 클릭도 같은 메뉴
    const menu = c => () => [{ label: '이름 바꾸기', onclick: () => rename(c) }, { label: '지우기', danger: true, onclick: () => remove(c) }];
    const chip = c => rowMenu(el('span.wb-class-item',
        el('button.wb-class', { type: 'button', ariaPressed: String(!!c.current), dataset: { st: c.status },
            title: c.status === 'gone' ? '클라우드에서는 지웠고, 받아 둔 답은 이 PC 에 있어요' : c.current ? '누르면 이 반 답을 새로 받아 와요' : '이 반으로 바꾸고 답을 새로 받아 와요',
            onclick: () => { wantFresh(c.eval_id); return c.current ? wb.reload() : call({ action: 'pick', eval_id: c.eval_id }); },   // 누르면 그 반 답을 새로 받음(2026-12-22)
            ondblclick: () => rename(c) },
        el('b', c.name || '이 반'), el('span', `${c.opens_at && c.status !== 'open' ? '예약' : ST[c.status] || c.status} · ${c.submitted}/${(d.sheet?.mode === 'self' && c.expected) || c.named || c.seats}`)),
        moreButton(menu(c), `${c.name || '이 반'} 이름 바꾸기·지우기`)), menu(c));
    return el('div.wb-classes',
        el('span.small.muted', '반'),
        list.map(chip),
        el('button.btn.small', { type: 'button', title: '같은 문항으로 다른 반을 더해요(명렬·인증코드·답은 반마다 따로)', onclick: () => addClass(d, list, call) }, '+ 반 더하기'),
        left.length ? el('p.small.wb-warn-line', `같은 반이 두 개씩 있어요(${left.join(', ')}). 둘 다 답이 있어 그대로 두었어요. 쓰지 않을 쪽을 ⋯ › 지우기로 지워 주세요.`) : null);
}

// 반 지우기 확인 (2026-12-16 선생님 "반 삭제가 안되"). 아무도 안 쓴 반은 한 번 묻고,
// 열려 있거나 들어온·답을 낸 학생이 있으면 빨간 경고 + '알고 지워요' 체크를 켜야 [지우기]가 눌림.
// 학생 수는 마지막으로 [답 받아 오기] 한 때 기준이라, 열린 반은 숫자가 0이어도 강하게 묻는다.
function askRemove(c) {
    const name = c.name || '이 반';
    const used = c.status === 'open' || c.entered > 0 || c.submitted > 0;
    if (!used) return askConfirm({ title: `${name} 지우기`, danger: true, ok: '지우기', cancel: '그만두기',
        message: `${josa(name, '을')} 지울까요?\n이 반의 인증코드와 명렬이 클라우드와 이 PC에서 모두 지워져요. 되돌릴 수 없어요.` });
    return new Promise(resolve => {
        let answered = false;
        const done = v => { if (answered) return; answered = true; m.close(); resolve(v); };
        const okBtn = el('button.btn.danger-fill', { type: 'button', disabled: true, onclick: () => done(true) }, '답까지 지우기');
        const tick = el('input', { type: 'checkbox', 'data-autosave': '', onchange: () => { okBtn.disabled = !tick.checked; } });
        const who = [c.status === 'open' ? '지금 학생에게 열려 있어요.' : '',
            c.submitted ? `${c.submitted}명이 답을 냈어요.` : c.entered ? `${c.entered}명이 들어와 썼어요.` : ''].filter(Boolean).join(' ');
        const m = modal({ title: `${name} 지우기`, size: 'small', backdropClose: true,
            body: el('div.modal-pad.confirm-body',
                el('p.wb-warn', `⚠ ${who}`),
                el('p', c.status === 'gone' ? '클라우드에서는 이미 지워서 이 PC 의 답이 마지막 답이에요. 지우면 되돌릴 수 없어요. 필요한 답은 먼저 [📊 이 반 엑셀]로 받아 두세요.'
                    : '지우면 이 반 학생이 쓴 답이 클라우드와 이 PC에서 모두 지워지고 되돌릴 수 없어요. 필요한 답은 먼저 [📊 이 반 엑셀]로 받아 두세요.'),
                el('label.row', tick, el('span', '답이 함께 지워지는 것을 알고 지울게요'))),
            foot: [el('button.btn', { type: 'button', onclick: () => done(false) }, '그만두기'), okBtn],
            onClose: () => { if (!answered) { answered = true; resolve(false); } } });
    });
}

function askName(title, cur, run) {
    const inp = el('input', { type: 'text', value: cur || '', maxLength: 40, placeholder: '예) 1학년 3반' });
    const ok = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } m.close(); run(v); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) ok(); });
    const m = modal({ title, body: el('div.wb-form', el('label', el('span', '반 이름'), inp),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: ok }, '저장'))) });
    inp.select();
}

// 반 여러 개 고르기 (2026-12-16 선생님 "반 더하기를 일일히 해야 돼서 번거로워").
// suggest: 평가계획서 '내 반'(없으면 과목의 반)으로 만든 이름 — 있으면 모두 골라 둠. 없으면 학년 + 1~12반 칩.
// taken: 이미 있는 반 이름(고를 수 없음). again: 클라우드에서 지웠지만 답을 받아 둔 반 — 꺼 두고 고르면 알려 줌(점검 144). → { node, names() }
export function classPicker(suggest = [], taken = [], again = []) {
    const box = el('div.wb-picks');
    const all = el('input', { type: 'checkbox' });
    const extra = [];
    let grade = '1';
    const names = () => [...box.querySelectorAll('input:checked:not(:disabled)')].map(i => i.value);
    const sync = () => {
        const free = [...box.querySelectorAll('input:not(:disabled)')];
        all.checked = free.length > 0 && free.every(i => i.checked);
        count.textContent = `${names().length}개 고름`;
        const twice = names().filter(n => again.includes(n));
        note.textContent = twice.length ? `이미 답을 받은 반이에요: ${twice.join(', ')}. 다시 더해도 앞에서 받은 답은 남고, 새로 답을 낸 학생만 새 답을 써요.` : '';
    };
    const chip = (name, on) => el('label.wb-pick', { title: taken.includes(name) ? '이미 있는 반' : again.includes(name) ? '이미 답을 받은 반이에요' : '' },
        el('input', { type: 'checkbox', value: name, checked: on && !taken.includes(name), disabled: taken.includes(name), onchange: sync }),
        el('span', again.includes(name) ? `${name} · 답 받음` : name));
    const paint = keep => {
        const was = new Set(keep ? names() : []);
        const list = suggest.length ? suggest : Array.from({ length: 12 }, (_, i) => (grade ? `${grade}-${i + 1}` : `${i + 1}반`));
        box.replaceChildren(...[...list, ...extra.filter(n => !list.includes(n))].map(n => chip(n, keep ? was.has(n) : ((suggest.length > 0 && !again.includes(n)) || extra.includes(n)))));
        sync();
    };
    all.addEventListener('change', () => { box.querySelectorAll('input:not(:disabled)').forEach(i => { i.checked = all.checked; }); sync(); });
    const count = el('span.small.muted');
    const note = el('p.small.wb-warn-line');
    const gradeSel = suggest.length ? null : el('select', { onchange: e => { grade = e.target.value; paint(false); } },
        ['1', '2', '3'].map(g => el('option', { value: g }, `${g}학년`)), el('option', { value: '' }, '학년 없이'));
    const other = el('input', { type: 'text', maxLength: 40, placeholder: '다른 이름 (예: 물리 A반)', style: 'width: 12em' });
    const addOther = () => {
        const vs = other.value.split(/[,，]/).map(x => x.trim()).filter(Boolean);   // '1-4, 1-5' 처럼 여럿도(점검 25)
        if (!vs.length) return;
        vs.forEach(v => { if (!extra.includes(v)) extra.push(v); });
        other.value = '';
        paint(true);
        box.querySelectorAll('input').forEach(i => { if (vs.includes(i.value) && !i.disabled) i.checked = true; });
        sync();
    };
    other.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); addOther(); } });
    paint(false);
    const node = el('div.wb-picker',
        el('div.row', el('label.wb-pick.all', all, el('span', '전체 고르기')), gradeSel, el('span.grow'), count),
        suggest.length ? el('p.hint', suggest.every(n => taken.includes(n)) ? '평가계획서에 적은 반은 이미 모두 있어요. 다른 반은 아래 칸에 이름을 써서 더해 주세요.' : again.length ? '평가계획서에 적은 반을 골라 두었어요. 이미 답을 받은 반은 꺼 두었어요.' : '평가계획서에 적은 반을 모두 골라 두었어요. 뺄 반만 눌러 끄세요.') : null,
        box, note,
        el('div.row', other, el('button.btn.small', { type: 'button', onclick: addOther }, '+ 이름 더하기')));
    return { node, names };
}

function addClass(d, list, call) {
    const first = list.length === 1 && !list[0].name;
    const picker = classPicker(d.stages?.class_names || [], onCloud(list).map(c => c.key || c.name).filter(Boolean),
        list.filter(c => c.status === 'gone').map(c => c.key || c.name).filter(Boolean));
    const firstName = first ? el('input', { type: 'text', maxLength: 40, placeholder: '예) 1학년 3반' }) : null;
    const n = el('input', { type: 'number', min: 1, max: 120, value: 30, style: 'width: 6em' });
    const common = d.sheet?.mode === 'self';   // 설문: 인증코드 없이 학번·이름(학생 수 칸 없음)
    const ok = () => {
        const names = picker.names();
        if (!names.length) { toast('더할 반을 하나 이상 골라 주세요.'); return; }
        m.close();
        call({ action: 'add', names, count: Number(n.value) || 30, first_name: firstName?.value.trim() || '' },
            `${names.length === 1 ? josa(names[0], '을') : `반 ${names.length}개를`} 더했어요. ${common ? '공통 QR 하나로 학번에 맞는 반에 들어와요.' : '전체 명렬에 있는 반은 그 학생으로 채웠어요.'} [▶ 학생에게 열기]를 눌러 주세요.`);
    };
    const m = modal({ title: '+ 반 더하기', wide: true, body: el('div.wb-form',
        el('p.small', common ? '문항은 그대로 같이 쓰고, 고른 반마다 열기·답이 따로 생겨요. 학생은 같은 QR 로 들어와 학번으로 자기 반에 가요.' : '문항은 그대로 같이 쓰고, 고른 반마다 인증코드·명렬·열기·답이 따로 생겨요.'),
        first ? el('label', el('span', '먼저 올린 반 이름'), firstName) : null,
        picker.node,
        common ? null : el('label', el('span', '명렬이 없는 반의 학생 수(인증코드 개수)'), n),
        el('p.hint', common ? '들어온 학생 이름은 학교 전체 명렬과 맞춰 이 PC 에서만 붙여요. ' : '학교 전체 명렬에 있는 반은 그 학생 수와 이름으로 저절로 채워요. ',
            el('button.btn.small', { type: 'button', onclick: () => openWholeRoster() }, '📋 전체 명렬 보기·올리기')),
        el('div.wb-foot', el('span.grow'), el('button.btn.primary', { type: 'button', onclick: ok }, '고른 반 더하기'))) });
    (firstName || (common ? null : n))?.focus();
}
