// 📁 업무 폴더 고르기 작은 창 (0.6.181, 선생님 2026-12-07 안 B "추천 폴더에 한 번")
// - 쪽지 첨부 옆 [📁 ○○에 저장] 은 추천 폴더에 바로 저장하고, 옆 [▾] 를 누르면 이 창이 떠서 다른 폴더를 고릅니다.
// - 추천 · 최근 저장한 곳 · 이름으로 찾기 · 새 폴더 만들기 순서. 고르면 onPick({ dir }) 또는 onPick({ newName }) 을 부르고 닫힙니다.
// - dirChips: 추천 폴더를 작은 칩으로 (F2 12-08). 쪽지 첨부 저장·한글 편집기 '업무 폴더로'가 같이 씀 (모양은 desk.css .dirchip)
import { el, clear } from './ui.js';
import { icon } from './icons.js';
import { openPopover, closePopover } from './popover.js';

const label = d => (d ? d.replace(/\//g, ' › ') : '업무 폴더 맨 위');
const MAX_LIST = 8;

const YEAR_ONLY = /^\s*20\d\d\s*(학년도|년)?\s*$/;
const YEAR_HEAD = /^\s*(20\d\d)(?!\d)/;
// 학년도 (3월 시작) — files-preview.js schoolYear 와 같음
const schoolYear = (d = new Date()) => (d.getMonth() >= 2 ? d.getFullYear() : d.getFullYear() - 1);

// 칩 이름은 폴더 끝 이름. 끝이 '2026학년도' 처럼 해만 있으면 앞 폴더까지 (선생님 "너무 이질적인대" 뒤 칩으로, 잘리지 않게 짧게).
// 가상 교사 점검 바(선생님 12-09 "추천대로"): 올해가 아닌 학년도 폴더면 짧은 해를 앞에 ('23 교무부) — 같은 이름이 해마다 있어서
export function chipLabel(dir, thisYear = schoolYear()) {
    const parts = (dir || '').split('/').filter(Boolean);
    if (!parts.length) return '업무 폴더 맨 위';
    const leaf = parts[parts.length - 1];
    const name = YEAR_ONLY.test(leaf) && parts.length > 1 ? parts.slice(-2).join(' › ') : leaf;
    const m = parts.map(x => YEAR_HEAD.exec(x)).find(Boolean);
    const year = m ? Number(m[1]) : null;
    return year && year !== thisYear && !name.includes(String(year)) ? `'${String(year).slice(2)} ${name}` : name;
}

// 추천 폴더 칩 [폴더][폴더][폴더]: 누르면 onPick(dir, 추천). 마우스를 올리면 까닭·전체 경로 (verb: '저장'·'옮기기', now: 지금 있는 폴더)
// s.new = 업무 폴더에 아직 없는 폴더 (있는 폴더 추천이 하나도 없을 때만 옴): '+ 새 폴더' 로 다르게 보임
export function dirChips(suggest, onPick, { max = 3, verb = '저장', now = '' } = {}) {
    // 같은 폴더는 한 번만. 이름만 같고 다른 폴더(예: 두 곳의 '12월')는 위 폴더 이름을 붙여 구별 (선생님 12-11 "똑같은 추천이 두개")
    const seen = new Set();
    const list = (suggest || []).filter(s => !seen.has(s.dir) && seen.add(s.dir)).slice(0, max);
    const names = list.map(s => chipLabel(s.dir));
    const dup = names.map((n, i) => names.indexOf(n) !== i || names.lastIndexOf(n) !== i);
    return list.map((s, i) => {
        const parts = (s.dir || '').split('/').filter(Boolean);
        const lbl = dup[i] && parts.length > 1 ? `${parts[parts.length - 2]} › ${names[i]}` : names[i];
        return el(`button.dirchip${s.new ? '.new' : ''}`, {
            type: 'button',
            title: `${s.why}\n→ 📁 ${label(s.dir)} ${s.new ? '폴더를 새로 만들어' : '에 바로'} ${verb}${now ? ` (지금은 '${now}')` : ''}`,
            onclick: () => onPick(s.dir, s),   // s.new 면 받는 쪽이 make 로 (서버가 폴더를 만듦)
        }, s.new ? `+ 새 폴더 ${lbl}` : lbl);
    });
}

// anchor 옆에 폴더 고르기 창. info = { suggest: [{dir, why}], recent: [dir], dirs: [dir], here?: 지금 있는 폴더 }
// make: 새 폴더 만들기를 둘지 (참고할 폴더를 고를 때는 뺌 — refpick.js)
// head·foot = 창 위·아래에 더 넣을 것, keep = 골라도 창을 닫지 않음(받는 쪽이 닫음) — 편집기 '다른 폴더에 저장'(views/saveas.js)이 씀
export function pickFolder(anchor, info, onPick, { title = '어디에 저장할까요?', head = null, foot = null, keep = false, make: canMake = true } = {}) {
    const choose = choice => { if (!keep) closePopover(); onPick(typeof choice === 'string' ? { dir: choice } : choice); };
    // make: 아직 없는 추천 폴더(칩의 '+ 새 폴더')는 고르면 서버가 만들어 저장
    const row = (dir, why, make = false) => el('button.fp-row', { type: 'button',
        title: `📁 ${label(dir)}${make ? ' (새로 만들어요)' : ''}${why ? `\n${why}` : ''}`, onclick: () => choose(make ? { dir, make } : dir) },
        el('span.fp-name', icon(make ? 'plus' : 'folder'), el('b', label(dir)), make ? el('span.small.muted', ' 새 폴더') : null),
        why ? el('span.fp-why.small.muted', why) : null);

    const found = el('div.fp-list');
    const search = el('input.fp-find', { type: 'search', placeholder: '폴더 이름으로 찾기 (예: 교무)', 'aria-label': '폴더 이름으로 찾기' });
    const draw = () => {
        const q = search.value.trim().toLowerCase();
        const shown = new Set([...(q || info.here == null ? [] : [info.here]), ...(info.suggest || []).map(s => s.dir), ...(q ? [] : info.recent || [])]);
        const list = (info.dirs || []).filter(d => (q ? d.toLowerCase().includes(q) : !shown.has(d)));
        clear(found, list.length
            ? list.slice(0, MAX_LIST).map(d => row(d, ''))
            : el('p.small.muted.fp-none', q ? `그런 이름의 폴더가 없어요.${canMake ? ' 아래에서 새로 만들 수 있어요.' : ''}` : '업무 폴더에 하위 폴더가 아직 없어요.'));
    };
    search.addEventListener('input', draw);
    draw();

    const newName = el('input.fp-find', { type: 'text', placeholder: '새 폴더 이름 (예: 겨울방학)', 'aria-label': '새 폴더 이름' });
    const newBox = el('div.fp-new', { hidden: true }, newName,
        el('button.btn.small.primary', { type: 'button', onclick: () => {
            const n = newName.value.trim();
            if (n) choose({ newName: n });
        } }, '여기에 저장'));
    newName.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (newName.value.trim()) choose({ newName: newName.value.trim() }); } });

    const body = el('div.fp-body',
        ...(head || []),
        info.suggest?.length ? el('div.fp-sec.small.muted', '추천') : null,
        ...(info.suggest || []).map(s => row(s.dir, s.why, !!s.new)),
        info.recent?.length ? el('div.fp-sec.small.muted', '최근 저장한 곳') : null,
        ...(info.recent || []).filter(d => !(info.suggest || []).some(s => s.dir === d)).map(d => row(d, '')),
        info.here != null ? el('div.fp-sec.small.muted', '지금 있는 폴더 (이름만 바꿔 저장)') : null,
        info.here != null ? row(info.here, '') : null,
        canMake || info.suggest?.length || info.recent?.length ? el('div.fp-sec.small.muted', '다른 폴더') : null,
        search, found,
        canMake && el('button.fp-newbtn', { type: 'button', onclick: () => { newBox.hidden = false; newName.focus(); } }, icon('plus'), '새 폴더 만들어 저장'),
        canMake && newBox, foot);
    return openPopover(anchor, { title, body, width: 360 });
}
