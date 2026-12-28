// 반별 날짜 표에 붙는 '내 수업 날' 후보 (12-28 업무 잇기 나1-②) — 자료: GET /api/evalrun/picks (desk/evaldaypick.py)
// - 아직 날짜가 없는 반마다 계획서 시기에 맞는 내 수업 날을 단추로. 누르면 그 날과 교시가 예정일로 들어감
// - 시기에 맞는 반이 둘 이상이면 [모두 넣기] 하나. 넣은 것은 알림의 [되돌리기] 한 번에 모두 돌아옴
// - 후보를 못 찾으면 까닭 한 줄만. 직접 고르는 날짜 칸은 늘 그대로
import { api } from '../api.js';
import { el, clear, toast, guarded } from '../ui.js';
import { replacePopover } from '../popover.js';

const dayText = iso => {
    const [y, m, d] = iso.split('-').map(Number);
    return `${m}/${d}(${'일월화수목금토'[new Date(y, m - 1, d).getDay()]})`;
};
const pickText = d => `${dayText(d.date)} ${d.period}교시`;

// rows: dayTable 의 줄. redraw(r): 그 줄을 다시 그림, saved(): 고친 뒤, later(): 창이 닫힌 뒤 되돌렸을 때 화면 새로
export function dayPicks(rows, { redraw, saved, later }) {
    const bar = el('div.lp-pickbar'), note = el('p.muted.lp-picknote');
    const cells = new Map();   // 줄 → 후보 칸
    const open = new Set();    // 후보를 모두 펼친 줄
    let got = {};
    bar.hidden = note.hidden = true;
    const of = r => got[r.area]?.classes?.[r.key];
    const waiting = r => { const o = of(r); return Boolean(o) && !r.x.done && (!r.x.planned || o.gone); };

    const put = guarded(async (list, over) => {
        const { done } = await api.post('/api/evalrun/fill', { items: list.map(([r, d]) => ({ area_id: r.area, cls: r.key, planned: d.date, period: d.period, over })) });
        const at = x => list.find(([r]) => r.area === x.area_id && r.key === x.cls)?.[0];
        for (const x of done) {
            const r = at(x), o = of(r);
            r.x.planned = x.planned;
            Object.assign(o, { gone: false, period: list.find(([y]) => y === r)[1].period });
            redraw(r);
        }
        drawBar();
        saved();
        if (done.length < list.length) toast('다른 곳에서 이미 날짜를 넣은 반은 그대로 두었어요.');
        if (!done.length) return;
        const r0 = at(done[0]);
        toast(done.length > 1 ? `${done.length}반의 예정일을 넣었어요` : `${r0.label} 예정일을 ${dayText(done[0].planned)}로 넣었어요`, 'info', 8000, { action: { label: '되돌리기', onClick: guarded(async () => {
            const { undone } = await api.post('/api/evalrun/fill', { undo: done });
            if (undone < done.length) toast('그 사이 고친 반은 그대로 두었어요.');
            if (!bar.isConnected) { later(); return; }
            await load();
            for (const x of done) {
                const r = at(x);
                if (r.x.planned === x.planned && !r.x.done) r.x.planned = x.was.planned;
                redraw(r);
            }
            drawBar();
            saved();
        }) } });
    });

    function draw(r) {
        const td = cells.get(r), o = of(r);
        if (!td) return;
        if (!waiting(r)) { clear(td, o?.period && r.x.planned && !r.x.done ? el('span.muted', `${o.period}교시`) : null); return; }
        const best = o.best ?? 0;
        const chip = (d, i) => el('button', { type: 'button', className: `lp-day${i === o.best ? ' best' : ''}`, title: `${r.label} 예정일로 넣기${d.note ? ` · ${d.note}` : ''}`,
            onclick: () => put([[r, d]], o.gone) }, pickText(d), d.note ? el('small', d.note) : null);
        const show = open.has(r) ? o.days.map(chip) : o.days.length ? [chip(o.days[best], best)] : [];
        clear(td, o.gone ? el('span.lp-gone', '이 시간 수업이 없어졌어요') : null, ...show,
            o.days.length > 1 && !open.has(r) ? el('button.linkbtn.small', { type: 'button', title: '다른 수업 날도 보기', 'aria-label': `${r.label} 다른 수업 날 ${o.days.length - 1}개 더 보기`,
                onclick: () => { open.add(r); draw(r); replacePopover(); } }, `+${o.days.length - 1}`) : null);
    }
    function drawBar() {
        const all = rows.filter(r => !r.head && waiting(r) && of(r).best != null).map(r => [r, of(r).days[of(r).best]]);
        bar.hidden = all.length < 2;
        clear(bar, el('span.muted', '계획서 시기에 맞는 내 수업 날'), el('span.spacer'),
            el('button.btn.small', { type: 'button', onclick: () => put(all, false) }, `모두 넣기 ${all.length}반`));
    }
    async function load() {
        const areas = [...new Set(rows.filter(r => !r.head).map(r => r.area))];
        if (!areas.length) return;
        got = (await api.get(`/api/evalrun/picks?areas=${areas.join(',')}`)).areas || {};
    }
    async function start() {
        try { await load(); } catch { return; }   // 후보가 없어도 날짜 칸은 그대로 씀
        if (!bar.isConnected) return;
        for (const r of cells.keys()) draw(r);
        const texts = [...new Set(Object.values(got).map(a => a.text).filter(Boolean))];
        note.hidden = !texts.length;
        note.textContent = texts.slice(0, 2).join(' ');
        drawBar();
        replacePopover();
    }
    return { bar, note, start, drawBar,
        typed(r) { const o = of(r); if (o) Object.assign(o, { gone: false, period: '' }); draw(r); },   // 날짜를 직접 고침(교시는 그 날짜 것이라 지움, 서버도 같음)
        cell(r) { const td = el('td.lp-picks'); cells.set(r, td); draw(r); return td; },
    };
}
