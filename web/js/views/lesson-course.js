// [수업] 과목 창: 더하기·이름과 반 바꾸기·지우기·지운 평가계획서 과목 되살리기 — desk/lessons.py, desk/lessonsubj.py
import { api } from '../api.js';
import { icon } from '../icons.js';
import { el, toast, guarded, askConfirm } from '../ui.js';
import { openPopover, closePopover } from '../popover.js';

export function courseForm(anchor, c, { off = [], load, pick }) {
    const auto = c?.subject?.name || c?.subj;   // 따로 적지 않으면 보이는 이름
    const subj = el('input', { value: c?.subj || '', placeholder: '과목 (예: 통합과학)', disabled: !!c, maxLength: 40 });
    const title = el('input', { value: c?.own_title || '', placeholder: c ? `비우면 '${auto}'` : '보이는 이름 (비우면 과목 이름)', maxLength: 60 });
    const classes = el('input', { value: (c?.classes || []).join(', '), placeholder: '반 (예: 2-1, 2-3)' });
    const save = guarded(async () => {
        const list = classes.value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean);
        if (c) {
            const r = await api.put(`/api/lessons/courses/${c.id}`, { title: title.value, classes: list });
            classToast(c, r, load);
        }
        else {
            const r = await api.post('/api/lessons/courses', { subj: subj.value, title: title.value, classes: list });
            pick(r.id);
        }
        closePopover();
        load();
    });
    const del = c && el('button.btn.small.danger', { type: 'button', onclick: guarded(async () => {
        closePopover();
        if (!(await askConfirm(`'${c.title}' 진도표를 지울까요?\n차시 ${c.steps.length}개와 반별 진도·자료 주소가 모두 지워져요.${c.subject ? '\n평가계획서는 그대로 있어요.' : ''}`,
            { title: '과목 지우기', ok: '지우기', danger: true }))) return;
        await api.del(`/api/lessons/courses/${c.id}`);
        pick(null);
        load();
    }) }, '과목 지우기');
    // [수업] 에서 지운 평가계획서 과목: 한 번 눌러 다시 넣기
    const again = !c && off.length ? el('div.lp-pick', el('span.muted', '여기서 지운 평가계획서 과목'), off.map(s => el('button.btn.small', { type: 'button', title: '진도표에 다시 넣기', onclick: guarded(async () => {
        pick((await api.post('/api/lessons/courses', { subject: s.id })).id);
        closePopover();
        load();
    }) }, icon('plus'), s.name))) : null;
    const from = c?.subject ? el('p.muted', `평가계획서의 '${c.subject.name}' 과목이에요. 평가에서 이름을 고치면 여기도 바뀌어요.`) : null;
    const form = el('form.lp-form', { onsubmit: e => { e.preventDefault(); save(); } },
        again, from, el('label.field', el('span', c?.subject && !c.subject.made ? '시간표 이름' : '과목'), subj), el('label.field', el('span', '이름'), title),
        el('label.field', el('span', '반'), classes),
        el('div.row', del, el('span.spacer'), el('button.btn.small.primary', { type: 'submit' }, c ? '저장' : '만들기')));
    openPopover(anchor, { title: c ? '과목 바꾸기' : '과목 더하기', body: form, width: 340 });
    (c ? title : subj).focus();
}

// 반을 빼도 진도 체크는 서버에 남음(2026-12-24, desk/lessons.py update_course) — 뺀 것과 돌아온 것을 알려 줌
function classToast(c, { gone, back }, load) {
    const names = Object.keys(gone), left = names.filter(k => gone[k]), again = Object.keys(back);
    const say = [names.length && `${names.join(', ')} 반을 뺐어요.${left.length ? ' 진도 체크는 남겨 두어서 반을 다시 적으면 돌아와요.' : ''}`,
        again.length && `${again.join(', ')} 반의 진도 체크가 돌아왔어요.`].filter(Boolean).join(' ');
    if (!say) return;
    toast(say, 'info', 7000, names.length ? { action: { label: '되돌리기', onClick: guarded(async () => {
        await api.put(`/api/lessons/courses/${c.id}`, { classes: c.classes });
        load();
    }) } } : {});
}
