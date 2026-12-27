// 📝 한글 편집기 — [양식에서 시작] 고르는 창 (hwpedit.js 에서 나눔, 2026-12-28)
import { api } from '../api.js';
import { el, clear, toast, guarded, makeDraggable } from '../ui.js';
import { icon } from '../icons.js';
import { madeCopy } from '../hwp/savetext.js';
import { openHwpEditor, openBlank, pickLocal } from './hwpedit.js';

// [양식에서 시작] (0.6.54, 선생님 "양식 폴더에 없다고만 나와"):
// 빈 문서·내 PC 파일은 늘, '양식' 폴더(색인 없이 바로 읽음)·업무 폴더의 한글 파일(찾기)·만든 문서. 모두 복사본으로
// 0.6.55 onPick(f) 을 주면 편집기 대신 그 함수로 (문서 작성 'AI 로 채울 서식' 도 같은 목록에서 고름: 빈 문서·만든 문서는 빼고)
export async function pickForm(anchor, { onPick, title } = {}) {
    const r = await api.get('/api/hwpedit/forms');
    if (onPick && !r.forms.length && !(r.recent || []).length) {
        toast(r.folder ? "업무 폴더에 서식으로 쓸 한글 파일이 아직 없어요. [내 PC 파일 올리기]로 골라 주세요."
            : '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 먼저 고르거나 [내 PC 파일 올리기]로 골라 주세요.', 'error', 6000);
        return;
    }
    // 양식 폴더가 비었으면 고를 것 없이 바로 빈 문서에서 쓰기 시작 (선생님 "선택하면 빈 문서에 바로 작성할 수 있게")
    if (!onPick && !r.forms.length) {
        openBlank();
        toast("'양식'·'서식' 폴더에 한글 서식이 없어 빈 문서로 시작했어요. 다 쓴 뒤 왼쪽 [★ 양식으로]를 누르면 다음부터 양식 목록에 나와요.", 'ok', 7000);
        return;
    }
    const close = () => { pop.remove(); document.removeEventListener('mousedown', outside, true); document.removeEventListener('keydown', esc, true); };
    const outside = e => { if (!pop.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    const open = src => { close(); openHwpEditor(src); };
    const item = (f, sub) => el('button.hwp-form', { type: 'button', title: f.path,
        onclick: () => { if (onPick) { close(); onPick(f); } else open({ path: f.path, name: f.name, copy: true }); } },
        el('b', f.name), sub ? el('span.small.muted', sub) : null);
    const formDirBtn = () => el('button.btn.small', { type: 'button', onclick: guarded(async () => {
        const x = await api.post('/api/hwpedit/form-dir', {});
        toast(x.opened ? "'양식' 폴더를 열었어요. 서식을 넣고 이 창을 다시 열면 맨 위에 나와요." : "업무 폴더에 '양식' 폴더를 만들었어요.", 'ok', 6000);
    }) }, r.can_open ? "'양식' 폴더 보기" : "'양식' 폴더 만들기");
    const body = el('div.hwp-forms');
    const find = el('input.hwp-find', { type: 'search', placeholder: '한글 파일 이름으로 찾기' });
    const draw = () => {
        const q = find.value.trim();
        const hit = f => !q || `${f.name} ${f.dir || ''}`.includes(q);
        const forms = r.forms.filter(hit), recent = r.recent.filter(hit), outs = onPick ? [] : r.outputs.filter(hit);
        const kids = [];
        if (!r.folder) kids.push(el('p.small.muted', '왼쪽 아래 📂 업무 폴더에서 업무 폴더를 정하면 그 안의 한글 파일도 여기서 바로 고를 수 있어요.'));
        else {
            kids.push(el('h4', `📁 양식 폴더 ${r.forms.length ? `(${r.forms.length})` : ''}`));
            if (forms.length) kids.push(...forms.slice(0, q ? 50 : 20).map(f => item(f, f.year ? `${f.year}학년도` : '')));
            else if (!q) kids.push(el('div.hwp-hint', el('p.small.muted', "아직 비어 있어요. 자주 쓰는 서식을 업무 폴더의 '양식' 폴더에 넣어 두거나, 편집기에서 [양식으로 보관]을 누르면 여기 맨 위에 나와요."), formDirBtn()));
            if (r.recent.length) {
                kids.push(el('h4', q ? `업무 폴더의 한글 파일 — '${q}' ${recent.length}개` : '업무 폴더의 한글 파일 (최근 고친 순)'));
                kids.push(...recent.slice(0, q ? 50 : 12).map(f => item(f, [f.dir, f.year ? `${f.year}학년도` : ''].filter(Boolean).join(' · '))));
                if (!q && r.recent.length > 12) kids.push(el('p.small.muted', `… ${r.recent.length - 12}개 더 — 위 찾기 칸에 이름을 적어 보세요`));
            } else if (!q) kids.push(el('p.small.muted', '업무 폴더에서 읽어 둔 한글 파일이 아직 없어요. 📂 업무 폴더에서 [업무 폴더 읽기 시작]을 누르면 나와요.'));
        }
        if (q && !forms.length && !recent.length && !outs.length) kids.push(el('p.small.muted', `'${q}' 이(가) 이름에 든 한글 파일이 없어요.`));
        if (outs.length) {
            kids.push(el('h4', q ? `만든 문서 — '${q}' ${outs.length}개` : `만든 문서 (${outs.length})`));
            kids.push(...outs.slice(0, q ? 50 : 8).map(o => el('button.hwp-form', { type: 'button', onclick: guarded(async () => open(await madeCopy(api, o.name))) }, el('b', o.name), el('span.small.muted', o.at))));
            if (!q && outs.length > 8) kids.push(el('p.small.muted', `… ${outs.length - 8}개 더 — 위 찾기 칸에 이름을 적어 보세요`));
        }
        clear(body, ...kids);
    };
    find.addEventListener('input', draw);
    const popHead = el('h4', title || '무엇으로 시작할까요? (고른 파일은 복사본으로 열려 원본은 그대로)');
    const pop = el('div.hwp-pop',
        popHead,
        !onPick && el('div.hwp-start',
            el('button.btn.small.primary', { type: 'button', onclick: () => { close(); openBlank(); } }, icon('doc'), '빈 문서'),
            el('button.btn.small', { type: 'button', onclick: () => { close(); pickLocal(); } }, icon('pc'), '내 PC 파일')),
        (r.forms.length + r.recent.length + (onPick ? 0 : r.outputs.length)) > 8 ? find : null, body);
    makeDraggable(pop, popHead);
    draw();
    // 12-11 원격 확인: 새로 시작 칸 안에 붙이면 노트북(밀려나오는 칸)에선 칸이 닫히며 같이 숨고, 24인치(펼친 칸)에선 칸 밖이 잘렸음 → 화면에 바로 띄움
    document.body.append(pop);
    placePop(pop, anchor);
    setTimeout(() => { document.addEventListener('mousedown', outside, true); document.addEventListener('keydown', esc, true); }, 0);
}

// 누른 단추 아래(오른쪽 끝 맞춤)에 띄우되 화면 밖으로 나가지 않게
function placePop(pop, anchor) {
    pop.classList.add('hwp-pop-fixed');
    const w = pop.offsetWidth, h = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
    const a = anchor?.isConnected ? anchor.getBoundingClientRect() : null;
    let left = a ? a.right - w : (vw - w) / 2, top = a ? a.bottom + 4 : (vh - h) / 2;
    left = Math.max(8, Math.min(left, vw - w - 8));
    if (top + h > vh - 8) top = Math.max(8, vh - h - 8);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
}
