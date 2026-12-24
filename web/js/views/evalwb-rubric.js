// 수행평가 작업대 ① 계획서: 채점 기준표(요소 × 상·중·하) 보기·고치기 팝업 (0.6.144, D3)
// 블록의 채점 요소 번호(el)는 기준표의 순서 번호와 같음 → 요소를 지우면 뒤 번호를 당겨 맞춤.
import { el, modal, toast } from '../ui.js';
import { KIND_INFO } from './evalwb-blocks.js';
import { circled, removeElement, totalPoints } from './evalwb-sheet.js';

// 요소 번호 → 그 요소를 쓰는 블록 이름들
function usedBy(sheet) {
    const m = new Map();
    for (const p of sheet.pages) for (const a of p.acts) for (const it of a.items) {
        for (const n of it.el || []) {
            if (!m.has(n)) m.set(n, []);
            m.get(n).push(it.ask || a.t || KIND_INFO[it.kind]?.[1] || '');
        }
    }
    return m;
}

// ctx: { sheet(), mutate(fn, label) } — mutate 는 늦게 적용됨: await 하고 true 일 때만 이어 감
export function rubricTable(ctx) {
    const s = ctx.sheet();
    const rub = s.rubric || [];
    const used = usedBy(s);
    const lvNames = rub[0]?.levels.map(l => l.lv) || ['상', '중', '하'];
    const table = el('table.wb-rub',
        el('thead', el('tr', el('th', '요소'), lvNames.map(n => el('th', n)), el('th', '점수'), el('th', '쓰는 블록'))),
        el('tbody', rub.map((r, i) => el('tr', { tabIndex: 0, title: '누르면 고치기', onclick: () => editElement(ctx, i), onkeydown: e => { if (e.key === 'Enter') editElement(ctx, i); } },
            el('td.wb-rub-n', `${circled(i + 1)} ${r.name}`),
            lvNames.map((_, j) => el('td', r.levels[j]?.desc || '')),
            el('td.wb-rub-p', r.levels.map(l => l.pts).join('·')),
            el('td.small', used.get(i + 1)?.join(', ') || el('span.wb-el.warn', '블록 없음'))))));
    return el('div.wb-rub-wrap',
        rub.length ? table : el('p.small.muted', '아직 채점 기준표가 없어요. 계획서를 끌어 놓으면 AI 가 블록과 함께 만들어요.'),
        el('div.wb-add-row',
            el('button.btn.small', { type: 'button', onclick: async () => {
                const ok = await ctx.mutate(sh => { sh.rubric = sh.rubric || []; sh.rubric.push({ n: sh.rubric.length + 1, name: `요소 ${sh.rubric.length + 1}`, levels: [{ lv: '상', desc: '', pts: 3 }, { lv: '중', desc: '', pts: 2 }, { lv: '하', desc: '', pts: 1 }] }); }, '요소 더함');
                if (ok) editElement(ctx, ctx.sheet().rubric.length - 1);
            } }, '+ 채점 요소'),
            rub.length ? el('span.small.muted', `만점 ${totalPoints(s)}점 · 요소 ${rub.length}개`) : null));
}

function editElement(ctx, i) {
    const r = ctx.sheet().rubric[i];
    if (!r) return;
    const name = el('input', { type: 'text', value: r.name, maxLength: 60 });
    const rows = r.levels.map(l => ({
        lv: el('input', { type: 'text', value: l.lv, maxLength: 10, style: 'width: 4em' }),
        desc: el('textarea', { rows: 2, placeholder: '관찰할 수 있는 말로, 예시 답을 붙이면 채점이 흔들리지 않아요' }, l.desc),
        pts: el('input', { type: 'number', value: l.pts, min: 0, max: 100, step: 0.5, style: 'width: 5em' }),
    }));
    const save = async () => {
        const ok = await ctx.mutate(sh => {
            sh.rubric[i] = { n: i + 1, name: name.value.trim() || `요소 ${i + 1}`,
                levels: rows.map(x => ({ lv: x.lv.value.trim() || '-', desc: x.desc.value.trim(), pts: Number(x.pts.value) || 0 })) };
        }, '기준표 고침');
        if (ok) m.close();   // 묻는 창에서 그만두면 쓴 글이 든 채로 둠
    };
    const m = modal({
        title: `채점 요소 ${circled(i + 1)}`, wide: true, backdropClose: false,
        actions: [el('button.btn.small.primary', { type: 'button', onclick: () => save() }, '저장')],
        body: el('div.wb-form',
            el('label', el('span', '요소 이름'), name),
            el('div.wb-levels', rows.map(x => el('div.wb-level', x.lv, x.desc, el('label.wb-pts', x.pts, el('span', '점'))))),
            el('div.wb-foot',
                el('button.btn.small.danger', { type: 'button', onclick: async () => {
                    if (!(await ctx.mutate(sh => removeElement(sh, i + 1), '요소 지움'))) return;
                    m.close();
                    toast('채점 요소를 지웠어요. 블록에 붙은 이 요소 표시도 빠졌어요.', 'info', 6000, { action: { label: '되돌리기', onClick: () => ctx.undo() } });
                } }, '요소 지우기'),
                el('span.grow'),
                el('button.btn.small.primary', { type: 'button', onclick: save }, '저장'))),
    });
    name.focus();
}
