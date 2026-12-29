// 📄 문서 만들기 카드 (AI 채팅, aidock-actions.js 에서 나눔). 세 가지를 따로 보여 줌 (선생님 2026-12-28 "무엇을 쓸까요는 작성에 사용할 파일 전체를 말하는거야 작성할 파일의 양식을 말하는거야"):
// - 만들 문서: 제목 · 양식: 여기에 채울 파일 하나(복사본에, 원본은 그대로) · 참고 자료: AI 가 읽고 내용으로 쓸 파일들(공통 부품 refpick.js — 파일·폴더 직접 지정)
// 서식으로 보이는 파일은 서버가 짐작해(desk/formguess.py) 양식 자리에 먼저 놓고, [✕]·[양식으로]·끌어 놓기로 바꿈.
// 양식이 있으면 docmake.js fillForm, 없으면 writeDoc. 문서가 열려 있으면 '열린 문서에 쓰기' 도 고름.
import { el, clear } from './ui.js';
import { icon } from './icons.js';
import { fileIcon } from './fileicon.js';
import { findTab } from './shell.js';
import { bindDropZone } from './filedrag.js';
import { createRefList } from './refpick.js';
import { makeTalk, talkPicks } from './slides/talk.js';

const MAX = 8;        // 서버도 8개까지 (desk/api/aichat.py path_list)
const FIRST = 3;      // 미리 체크할 수
const isHwp = name => /\.hwpx?$/i.test(name || '');
const stem = name => name.replace(/\.\w+$/, '');

// 카드에 보일 참고 자료. 양식으로 보이는 다른 파일·학생 이름이 나오는 파일·이름이 같은 다른 종류(.pdf 와 .hwp)는 미리 체크하지 않음
export function refRows(files) {
    const seen = new Set();
    let n = 0;
    return files.map(f => {
        const s = f.student;
        const why = [f.old && `짜임만 참고 (${f.old}학년도)`, s && (s[1] ? `학생 이름 있음: ${s[0]}` : `학생 이름일 수 있음: ${s[0]}`)].filter(Boolean);
        const preset = n < FIRST && !s && !f.form && !seen.has(stem(f.name));
        seen.add(stem(f.name));
        if (preset) n++;
        return { ...f, why, preset };
    });
}

export function docCard(plan, ctx, { card, warnList, field, input, runner }) {
    const task = input(plan.task, { maxLength: 300 });
    let form = plan.form || plan.files.find(f => f.form === 1 && !f.student?.[1]) || null;   // { path, name } 또는 붙인 파일 { file, name, taken() }
    const isForm = f => !!form?.path && f.path === form.path;
    const open = ctx.openDoc?.();
    const blank = !!open?.isEmpty?.();
    const go = el('button.btn.primary.small', { type: 'button' });
    const here = open?.applyPlan && !blank ? el('button.btn.small', { type: 'button', title: `지금 열린 '${open.docName}' 의 알맞은 자리에 쓸 글을 골라 미리 보여 줘요` }, '열린 문서에 쓰기') : null;

    const slot = el('div.dfc-slot');
    let slides = !!plan.slides;   // 한글 문서 대신 발표 슬라이드
    let wasRef = null;   // 참고 자료로 체크했던 것을 양식으로 올렸으면, 양식에서 빼면 다시 체크
    const setForm = f => {
        const back = wasRef;
        wasRef = refs?.picked().find(x => x.path === f?.path) || null;
        form = f;
        if (f?.path) refs?.drop(f.path);   // 양식은 참고 자료가 아님
        if (back && back.path !== f?.path) refs.addFile(back);
        draw();
        refs?.repaint();
    };
    const refs = plan.nofile ? null : createRefList({ files: refRows(plan.files), max: MAX, shown: FIRST, title: '참고 자료 · 읽을 파일', hide: isForm,
        task: () => `${task.value} ${plan.request || ''}`,
        act: f => (isHwp(f.name) ? el('button.dock-copy.rfp-open', { type: 'button', title: '이 파일을 복사해 거기에 채워요 (원본은 그대로)', onclick: () => setForm(f) }, '양식으로') : null) });
    const draw = () => {
        slot.classList.toggle('on', !!form);
        clear(slot, form ? [fileIcon(form.name), el('b', { title: form.path || form.name }, form.name),
            el('button.dock-copy', { type: 'button', title: '양식을 쓰지 않고 새 문서로 써요', onclick: () => setForm(null) }, icon('x'), '양식 없이')]
            : el('span.small.muted', refs ? '없음 · 새 문서로 써요. 쓸 양식이 있으면 [양식으로]를 누르거나 여기에 끌어 놓으세요' : '없음 · 새 문서로 써요. 쓸 양식이 있으면 여기에 끌어 놓으세요'));
        go.textContent = slides ? '슬라이드 만들기' : form ? '양식에 채우기' : '새 문서로 만들기';
        formPart.hidden = slides;
        talk.node.hidden = !slides;
        talk.look(slides);
        if (here) here.hidden = slides;
        kinds.forEach(([v, b]) => { b.classList.toggle('on', v === slides); b.setAttribute('aria-pressed', String(v === slides)); });
    };
    const formPart = el('div.dfc-part', el('span.small.muted', '양식 · 복사해서 여기에 채워요 (원본은 그대로)'), slot), talk = talkPicks(plan.task);
    const kinds = [[false, '한글 문서'], [true, '슬라이드']].map(([v, name]) => [v, el('button', { type: 'button', onclick: () => { slides = v; if (v && form) setForm(null); else draw(); } }, name)]);
    draw();
    const student = plan.files.filter(f => f.student);
    const c = card('📄 문서 만들기', plan.files.length || plan.nofile ? warnList(plan) : null, el('div.seg.dfc-kind', kinds.map(k => k[1])), field('만들 문서', task), formPart, talk.node,
        refs?.node,
        student.length ? el('p.small.muted', '학생 이름이 나오는 파일은 체크를 꺼 뒀어요. 켜면 이름은 가리지만 내용은 AI 로 가요.') : null,
        student.some(f => !f.student[1]) ? el('p.small.muted', "'일 수 있음'은 낱말인지 이름인지 헷갈린 것이라, 켜면 이름이 안 가려질 수 있어요.") : null,
        plan.left ? el('p.small.muted', `학생 정보가 있을 수 있는 파일 ${plan.left}개는 뺐어요. 꼭 필요하면 찾아서 체크하세요.`) : null,
        el('div.dock-card-btns.dfc-go', go, here));
    bindDropZone(slot, { accept: '.hwp,.hwpx', acceptDesk: true, acceptOs: true, nested: true, activeClass: 'over',
        onDeskFile: f => setForm(f), onOsFiles: ([f]) => setForm({ name: f.name, file: f }),
        onReject: () => { c.status.textContent = '양식은 한글 파일(.hwp · .hwpx)만 놓을 수 있어요.'; } });

    const ticked = () => (refs ? refs.picked().filter(f => !isForm(f)).map(f => ({ path: f.path, name: f.name })).slice(0, MAX) : plan.own ? [] : null);   // null = 저절로 고름
    const said = () => { const t = task.value.trim(); if (!t) throw new Error('만들 문서를 한 줄 적어 주세요.'); return t; };
    go.onclick = runner(c.status, ctx)(go, async () => {
        const { writeDoc, fillForm } = await import('./docmake.js');
        const files = ticked(), what = said();
        if (slides) {
            const made = await makeTalk({ ...plan.extra, task: what, files: files?.map(f => f.path), attachments: ctx.attachments?.() || [], ...talk.picked() });
            c.status.textContent = `✅ 「${what}」 슬라이드를 쓰기 시작했어요. 창을 닫아도 계속 써요.`;
            ctx.done(c.status.textContent);
            made.open();
            return 'enable';
        }
        if (form) {
            const asked = plan.extra?.request || '';
            form.taken?.();   // 채팅창에 붙인 파일이면 자료로 또 보내지 않게 칩을 뺌
            c.status.textContent = `'${form.name}' 을 복사해 열고 채우는 중…`;
            const ok = await fillForm({ file: form.file || null, path: form.path || '', name: form.name, files, request: `만들 문서: ${what}${asked && asked !== what ? `\n${asked}` : ''}` });
            c.status.textContent = ok ? '✅ 양식 복사본에 채울 글을 골랐어요. 문서 창 옆 대화에서 보고 [넣기]를 누르세요.' : '';
            return 'enable';
        }
        const made = await writeDoc({ ...plan.extra, task: what, ...(files ? { files: files.map(f => f.path) } : {}), quiet: true, label: `새 문서: ${what}`,
            blankTab: blank ? findTab(open.tabId) : null });
        c.status.textContent = made ? `✅ ${made.file}` : '';
        return 'enable';
    });
    if (here) here.onclick = runner(c.status, ctx)(here, async () => {
        const { fillOpen } = await import('./docmake.js');
        c.status.textContent = '';
        await fillOpen(open.tabId, said(), plan.files.length || refs?.picked().length ? ticked() : null);
        return 'enable';
    });
    return c.node;
}
