// [수업] 오른쪽 수업 카드 (12-09 고른 안, 12-24) — 차시 하나: 고른 반이 언제 하는지 · 목표 · 수업 흐름 · 자료
// - 화면이 넓으면 진도표 옆 칸, 좁으면(노트북·옆에 다른 창) 차시 번호를 누를 때 오른쪽에서 밀려 나와 표 위에 겹침(✕·Esc)
// - 목표·흐름은 칸을 벗어나면 저장(desk/lessoncard.py). 진도 체크는 위 줄 [했어요]와 표에서
import { api } from '../api.js';
import { el, guarded, todayIso, nowHm } from '../ui.js';
import { nextWhen } from '../lesson-order.js';
import { icon } from '../icons.js';

const md = iso => { const [, m, d] = iso.split('-'); return `${Number(m)}/${Number(d)}`; };

export function lessonCard(c, s, { cls, week, linkChip, addLink, slides, close }) {
    const save = field => guarded(async e => {
        const v = e.target.value.trim();
        if (v === s[field]) return;
        const old = s[field];
        s[field] = v;   // 먼저 바꿔 둠: 저장되는 동안 카드를 다시 그려도 쓴 글이 그대로
        try { await api.put(`/api/lessons/steps/${s.id}/card`, { [field]: v }); }
        catch (err) { s[field] = old; throw err; }   // 못 저장했으면 되돌려, 칸을 다시 벗어날 때 또 저장
    });
    const area = (field, name, rows, hint) => el('label.lc-f', el('span', name),
        el('textarea', { rows, value: s[field], placeholder: hint, onblur: save(field), 'data-autosave': '' }));
    // 고른 반이 이 차시를 언제 하는지 한 줄 (반 고르기는 위 칩에서, 12-25)
    const when = () => {
        const at = c.done[cls]?.[s.id];
        if (at) return `${cls} · ${md(at)}에 했어요`;
        if (c.next[cls] !== s.id) return '';
        const ev = c.evals.find(e => e.area_id === c.due[cls]);
        return `${cls} · ${ev ? `먼저 ${ev.name}` : nextWhen(week, c.subj, cls, Object.values(c.done[cls] || {}), todayIso(), nowHm()) || '다음 수업'}`;
    };
    return el('aside.lp-card', { 'aria-label': `${s.no}차시 수업 카드` },
        el('header', el('div', s.unit ? el('span.muted', s.unit) : null, el('h2', `${s.no}차시${s.title ? ` · ${s.title}` : ''}`), cls && when() ? el('span.muted', when()) : null),
            el('button.icon-btn.lc-x', { type: 'button', title: '닫기 (Esc)', 'aria-label': '수업 카드 닫기', onclick: close }, icon('x'))),
        el('div.lc-in',
            area('goal', '목표·성취기준', 3, '이 차시에서 할 수 있게 될 것'),
            area('flow', '수업 흐름', 6, '도입 5분 …\n전개 35분 …\n정리 10분 …'),
            el('div.lc-f', el('span', '자료'), el('div.lp-links', s.links.map(linkChip),
                el('button.lp-plus.show', { type: 'button', onclick: e => addLink(e.currentTarget) }, '+ 자료'),
                el('button', { type: 'button', className: `lp-plus lp-slides dev-only show${s.slides ? ' has' : ''}`, title: '이 차시 슬라이드 보기·발표 (개발 중)', onclick: slides },
                    icon('slides'), s.slides ? `슬라이드 ${s.slides}` : '슬라이드')))));
}
