// '바꿀 곳' 카드의 목록과 넣은 뒤 '남은 곳' (2026-12-24 점검 4·5·7번 — aidock-docput.js 에서 나눔).
// 곳이 많으면 제목별로 접어 두고, 먼저 볼 것(지우면 안 되는 줄이 없어짐·통째로 지움·긴 칸)만 맨 위에 펼침.
import { el, clear } from './ui.js';
import { leftovers } from './hwp/docparts.js';
import { mark, hasMath, readable } from './hwp/mathtext.js';
import { lostLines, restore, risky, nameOf, groupsOf } from './hwp/docguard.js';

export const KIND = { blank: '빈칸', sample: '예시 글', mark: '자리 표시', remove: '지울 글', edit: '고칠 글' };
export const CHECK = /\(확인 필요\)/;
const FOLD_FROM = 10;   // 이보다 많으면 묶어서 접음

const oneLine = t => (hasMath(mark(t)) ? readable(t) : t).replace(/\n/g, ' / ');   // 수식은 읽기 쉬운 한 줄로
export function fit(area) { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight + 2, 260)}px`; }

// 줄마다 살핀 것 붙이기: 없어지는 줄(lost)·통째로 지움(risk) → 위험한 지우기는 꺼 둠
export function inspect(dm, rows) {
    const picked = new Set(rows.map(x => x.id));
    for (const x of rows) {
        x.name = nameOf(dm, x.cell, picked);
        x.risk = risky(x.kind, x.text, x.cell.text);
        x.lost = x.risk ? { lines: [], codes: null } : lostLines(x.cell.text, x.text);
        if (x.risk) x.on = false;
    }
    return rows;
}
const urgent = x => x.why || x.past || x.long || x.risk || x.lost.lines.length || x.lost.codes;

function itemNode(helper, x, folded, changed) {
    const gone = x.kind === 'remove' && !x.text.trim();
    const chk = el('input', { type: 'checkbox', checked: x.on, onchange: () => { x.on = chk.checked; item.classList.toggle('off', !x.on); changed(); } });
    const warn = el('div');
    const area = gone ? null : el('textarea.dock-put-text', { rows: 1, value: x.text, 'aria-label': `${x.name} 에 넣을 글`, oninput: () => { x.text = area.value; fit(area); look(); changed(true); } });
    const look = () => {
        x.lost = x.risk ? x.lost : lostLines(x.cell.text, x.text);
        const { lines, codes } = x.lost;
        clear(warn,
            x.why ? el('div.dock-put-old.err', x.unasked ? x.why : `칸이 맞는지 보세요: ${x.why}`) : null,
            x.past ? el('div.dock-put-old.err', x.past) : null,
            x.risk ? el('div.dock-put-old.err', '예시 표시가 없는 글이라 지우지 않게 꺼 뒀어요. 지워도 되면 켜세요.') : null,
            lines.length ? el('div.dock-put-old.err', `양식에 있던 줄이 없어져요: ${lines.map(l => l.text.trim()).join(' / ')} `,
                el('button.btn.small', { type: 'button', onclick: () => { x.text = restore(x.cell.text, x.text, lines); area.value = x.text; fit(area); look(); changed(true); } }, '빠진 줄 되살리기')) : null,
            hasMath(mark(x.text)) ? el('div.dock-put-old', `수식으로 들어가요: ${oneLine(x.text)}`) : null,
            codes ? el('div.dock-put-old.err', `성취기준이 ${codes[0]}개에서 ${codes[1]}개로 줄어요. 빠진 것이 없는지 보세요.`) : null);
    };
    const old = x.cell.text.trim();
    const more = el('div.dock-put-more',
        x.under ? el('div.dock-put-old', x.under) : null,
        old ? el('div.dock-put-old', { title: x.cell.text }, gone ? '지울 글: ' : '지금: ', x.cell.text.replace(/\n/g, ' / ')) : null,
        x.long ? el('div.dock-put-old.err', '글이 길어 AI 가 뒤쪽을 못 봤어요. 켜면 칸 글이 통째로 바뀌니 확인하고 켜세요.') : null, warn, area);
    if (area || x.risk || x.why || x.past) look();
    const open = () => { peek?.remove(); more.hidden = false; if (area) { fit(area); area.focus(); } };
    const peek = folded ? el('button.dock-put-peek', { type: 'button', title: '눌러서 고치기', onclick: open }, gone ? '(지움)' : oneLine(x.text)) : null;
    more.hidden = folded;
    const item = el(`div.dock-put-item${x.on ? '' : '.off'}`,
        el('div.dock-put-head', el('label.check', chk, el('b', { title: x.name }, x.name)), el(`span.dock-put-kind.${x.kind}`, KIND[x.kind]),
            el('button.dock-copy', { type: 'button', title: '문서에서 이 칸 보기', onclick: () => helper.showCell(x.cell.key) }, '칸 보기')),
        peek, more);
    if (area && !folded) requestAnimationFrame(() => fit(area));
    return item;
}

function group(title, rows, open, make, tone = '') {
    const check = rows.filter(x => CHECK.test(x.text)).length;
    const body = el('div.dock-put-list');
    const fill = () => { if (!body.childElementCount) body.append(...rows.map(make)); };   // 열 때 만듦 (81곳도 가볍게)
    if (open) fill();
    return el(`details.dock-put-group${tone}`, { open, ontoggle: e => e.target.open && fill() },
        el('summary', el('b', { title }, title), el('span.small.muted', `${rows.length}곳${check ? ` · 확인 필요 ${check}` : ''}`)), body);
}

export function putList(helper, dm, rows, changed) {
    if (rows.length <= FOLD_FROM) return el('div.dock-put-list', rows.map(x => itemNode(helper, x, false, changed)));
    const first = rows.filter(urgent), rest = rows.filter(x => !urgent(x));
    for (const g of groupsOf(dm, first)) for (const x of g.rows) x.under = g.title;   // 여러 표에서 모인 것이라 어느 제목 아래인지도
    return el('div.dock-put-groups',
        first.length ? group('먼저 봐 주세요', first, true, x => itemNode(helper, x, false, changed), '.first') : null,
        groupsOf(dm, rest).map((g, i) => group(g.title, g.rows, !first.length && i === 0, x => itemNode(helper, x, true, changed))));
}

// 넣은 뒤 남은 곳: 예시·○○ 표시, '(확인 필요)', 같은 표에서 그대로 둔 글(kept). 칸을 누를 때마다 지금 문서로 다시 셈
export function leftNode(helper, kept, again) {
    const box = el('div');
    const draw = () => {
        const map = helper.docMap();
        const marks = leftovers(map, []), had = new Set(marks.map(e => e.id));
        const same = map.entries.filter(e => !had.has(e.id) && kept.some(k => k.key === e.key && k.text === e.text));
        const check = map.entries.filter(e => !had.has(e.id) && CHECK.test(e.text));
        const row = (label, list) => (list.length ? el('div.dock-put-refs', el('span.small.muted', `${label} ${list.length}곳`),
            list.slice(0, 12).map(e => el('button.dock-ref-chip', { type: 'button', title: e.text.slice(0, 200), onclick: () => { helper.showCell(e.key); draw(); } }, nameOf(map, e))),
            list.length > 12 ? el('span.small.muted', `외 ${list.length - 12}곳`) : null) : null);
        clear(box, row('예시·○○ 표시가 남은 곳', marks), row('예시인지 봐 주세요', same), row("'(확인 필요)'", check),
            marks.length + same.length ? el('button.btn.small', { type: 'button', title: '남은 곳만 AI 가 다시 채울 글을 골라요', onclick: () => again(new Set([...marks, ...same].map(e => e.key))) }, '🪄 남은 곳 마저 채우기') : null);
    };
    draw();
    return box;
}
