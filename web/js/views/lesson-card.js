// [수업] 오른쪽 수업 카드 (12-09 고른 안, 12-24) — 차시 하나: 반마다 언제 · 목표 · 수업 흐름 · 자료
// - 화면이 넓으면 진도표 옆 칸, 좁으면(노트북·옆에 다른 창) 차시 번호를 누를 때 오른쪽에서 밀려 나와 표 위에 겹침(✕·Esc)
// - 목표·흐름은 칸을 벗어나면 저장(desk/lessoncard.py). 진도 체크는 표와 같은 mark 를 씀(되돌리기 있음)
import { api } from '../api.js';
import { el, guarded, todayIso } from '../ui.js';
import { nextWhen } from '../lesson-order.js';
import { icon } from '../icons.js';

const md = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };

export function lessonCard(c, s, { cls, week, mark, pick, linkChip, addLink, slides, close }) {
    const save = field => guarded(async e => {
        const v = e.target.value.trim();
        if (v === s[field]) return;
        const old = s[field];
        s[field] = v;   // 먼저 바꿔 둠: 저장되는 동안 카드를 다시 그려도 쓴 글이 그대로
        try { await api.put(`/api/lessons/steps/${s.id}/card`, { [field]: v }); }
        catch (err) { s[field] = old; throw err; }   // 못 저장했으면 되돌려, 칸을 다시 벗어날 때 또 저장
    });
    const area = (field, name, rows, hint) => el('label.lc-f', el('span', name),
        el('textarea', { rows, value: s[field], placeholder: hint, onchange: save(field), 'data-autosave': '' }));
    const classChip = k => {
        const at = c.done[k]?.[s.id];
        const now = c.next[k] === s.id;
        const ev = now && c.evals.find(e => e.area_id === c.due[k]);
        const from = c.steps.find(x => x.id === c.next[k]);
        const say = at ? `✓ ${md(at)}` : ev ? `먼저 ${ev.name}` : now ? nextWhen(week, c.subj, k, Object.values(c.done[k] || {}), todayIso()) || '다음 수업' : from ? `${from.no}차시부터` : '';
        return el('button', { type: 'button', className: `lc-c${cls === k ? ' on' : ''}${at ? ' done' : now ? ' now' : ''}`, title: `${k} 고르기`, onclick: () => pick(k) }, el('b', k), ` ${say}`);
    };
    return el('aside.lp-card', { 'aria-label': `${s.no}차시 수업 카드` },
        el('header', el('div', s.unit ? el('span.muted', s.unit) : null, el('h2', `${s.no}차시${s.title ? ` · ${s.title}` : ''}`)),
            el('button.icon-btn.lc-x', { type: 'button', title: '닫기 (Esc)', 'aria-label': '수업 카드 닫기', onclick: close }, icon('x'))),
        el('div.lc-in',
            c.classes.length ? el('div.lc-cls', c.classes.map(classChip)) : null,
            area('goal', '목표·성취기준', 3, '이 차시에서 할 수 있게 될 것'),
            area('flow', '수업 흐름', 6, '도입 5분 …\n전개 35분 …\n정리 10분 …'),
            el('div.lc-f', el('span', '자료'), el('div.lp-links', s.links.map(linkChip),
                el('button.lp-plus.show', { type: 'button', onclick: e => addLink(e.currentTarget) }, '+ 자료'),
                el('button', { type: 'button', className: `lp-plus lp-slides dev-only show${s.slides ? ' has' : ''}`, title: '이 차시 슬라이드 보기·발표 (개발 중)', onclick: slides },
                    icon('slides'), s.slides ? `슬라이드 ${s.slides}` : '슬라이드')))),
        cls && !c.done[cls]?.[s.id] ? el('footer', el('button.btn', { type: 'button', onclick: () => mark(cls) }, icon('check'), `${cls} ${s.no}차시까지 했어요`)) : null);
}
