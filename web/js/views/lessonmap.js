// [수업] 학기 지도 띠 (12-09 선생님 고른 안 "6이 마음에 들어", 12-24) — 진도표 위에 한 학기를 한눈에
// 가로 = 차시와 평가(진도표와 같은 차례), 세로 = 반. 채운 칸 = 한 차시, 테두리 칸 = 그 반의 다음, 평가 칸 = 본 날 ✓·예정일
// - 숫자·칸을 누르면 아래 진도표가 그 줄로 굴러감. 지금 보이는 줄은 위 숫자가 진해짐
// - 평가 이름을 끌면 자리만 바뀜(날짜는 그대로). '학기 지도'를 누르면 접힘(이 PC 에 기억)
import { el } from '../ui.js';
import { evalName } from './lesson-evals.js';

const FOLD = 'td.lessonmap.fold';
const md = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };

function folded() { try { return localStorage.getItem(FOLD) === '1'; } catch { return false; } }

// c = 과목, order = rowsOf(c), pick(반) = 반 고르기, drag(칸, {kind,id}) = 끌어 놓기 붙이기
export function lessonMap(c, order, { cls, pick, drag, redraw }) {
    if (!c.steps.length || !c.classes.length) return null;
    const off = folded();
    const title = el('button.lp-map-t', { type: 'button', 'aria-expanded': String(!off), title: off ? '학기 지도 펴기' : '학기 지도 접기',
        onclick: () => { try { localStorage.setItem(FOLD, off ? '0' : '1'); } catch { /* 저장이 막힌 브라우저 */ } redraw(); } },
        el('span', { 'aria-hidden': 'true' }, off ? '▸' : '▾'), '학기 지도');
    if (off) return el('div.lp-map.off', title);
    const units = [];   // 같은 단원이 이어지는 만큼 묶음. 평가 칸은 앞 단원에 넣음
    for (const { kind, row } of order) {
        const u = kind === 'step' ? row.unit : units.at(-1)?.u ?? '';
        if (units.length && units.at(-1).u === u) units.at(-1).n++; else units.push({ u, n: 1 });
    }
    const go = (kind, id) => () => showRow(kind, id);
    const heads = order.map(({ kind, id, row }) => {
        const b = kind === 'step'
            ? el('button.lp-map-n', { type: 'button', title: `${row.no}차시 ${row.title}`, onclick: go(kind, id) }, row.no)
            : el('button.lp-map-n.ev', { type: 'button', draggable: true, title: `${evalName(row)} — 끌어서 자리 옮기기`, onclick: go(kind, id) }, row.name);
        b.dataset.key = `${kind}-${id}`;
        return drag(b, { kind, id });
    });
    const cells = k => order.map(({ kind, id, row }) => {
        if (kind === 'step') {
            const at = c.done[k]?.[id];
            const next = c.next[k] === id && !c.due[k];
            return el('i', { className: at ? 'done' : next ? 'next' : '', title: `${k} ${row.no}차시 ${at ? `${md(at)}에 함` : next ? '다음' : '아직'}`, onclick: go(kind, id) });
        }
        const x = row.cells[k];
        const text = !x.mine ? '–' : x.done ? '✓' : x.planned ? md(x.planned) : '';
        return el('i', { className: `ev${x.done ? ' seen' : ''}${c.due[k] === id ? ' next' : ''}`,
            title: `${k} ${row.name} ${!x.mine ? '공동 교사 몫' : x.done ? `${md(x.done)}에 봄` : x.planned ? `${md(x.planned)} 예정` : '날짜 없음'}`, onclick: go(kind, id) }, text);
    });
    const cols = order.map(r => (r.kind === 'step' ? 'minmax(22px, 1fr)' : 'minmax(52px, 1.2fr)')).join(' ');
    return el('div.lp-map', el('div.lp-map-g', { style: `grid-template-columns: max-content ${cols}` },
        title, units.map(u => el('span.lp-map-u', { style: `grid-column: span ${u.n}`, title: u.u }, u.u)),
        el('span.lp-map-k'), heads,
        c.classes.map(k => [el('button', { type: 'button', className: `lp-map-k${cls === k ? ' on' : ''}`, title: `${k} 고르기`, onclick: () => pick(k) }, k), cells(k)])));
}

const tableRow = (kind, id) => document.querySelector(`.lp-wrap tr[data-key="${kind}-${id}"]`);
export function showRow(kind, id) {
    const tr = tableRow(kind, id), wrap = tr?.closest('.lp-wrap');
    if (!wrap) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    wrap.scrollTo({ top: Math.max(0, tr.offsetTop - wrap.clientHeight / 2 + tr.offsetHeight / 2), behavior: calm ? 'auto' : 'smooth' });
    wrap.querySelectorAll('tr.lp-found').forEach(x => x.classList.remove('lp-found'));
    tr.classList.add('lp-found');
    setTimeout(() => tr.classList.remove('lp-found'), 1600);
}

// 진도표에서 지금 보이는 줄 = 지도 위 숫자 진하게. 표를 굴릴 때마다
export function followTable(body) {
    const wrap = body.querySelector('.lp-wrap'), map = body.querySelector('.lp-map-g');
    if (!wrap || !map) return;
    const heads = new Map([...map.querySelectorAll('.lp-map-n')].map(n => [n.dataset.key, n]));
    let wait = 0;
    const draw = () => {
        wait = 0;
        const top = wrap.scrollTop + (wrap.querySelector('thead')?.offsetHeight || 0), end = wrap.scrollTop + wrap.clientHeight;
        const seen = [];
        wrap.querySelectorAll('tbody tr').forEach(tr => {
            const mid = tr.offsetTop + tr.offsetHeight / 2;
            const on = mid > top && mid < end, h = heads.get(tr.dataset.key);
            h?.classList.toggle('in', on);
            if (on && h) seen.push(h);
        });
        // 차시가 많아 지도도 옆으로 구를 때: 보이는 줄이 지도에서도 보이게
        const box = map.parentElement;
        if (seen.length && box.scrollWidth > box.clientWidth) box.scrollLeft = seen[0].offsetLeft - (box.clientWidth - (seen.at(-1).offsetLeft + seen.at(-1).offsetWidth - seen[0].offsetLeft)) / 2;
    };
    wrap.addEventListener('scroll', () => { wait ||= requestAnimationFrame(draw); }, { passive: true });
    draw();
}
